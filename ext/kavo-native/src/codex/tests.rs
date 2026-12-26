use super::state_tests::request;
use super::*;

// A local stdio peer, never the user's CLI or account.
async fn peer(script: &str, confirm: bool) -> Result<Server> {
    let mut cmd = Command::new("/bin/sh");
    let init = r#"
        set -eu
        expect() {
            IFS= read -r line
            case "$line" in *"$1"*) ;; *) exit 10 ;; esac
        }
        expect '"method":"initialize"'
        echo '{"id":1,"result":{"userAgent":"test"}}'
        expect '"method":"initialized"'
        expect '"method":"thread/start"'
        case "$line" in *'"sandbox":"read-only"'*) ;; *) exit 11 ;; esac
    "#;
    cmd.arg("-c").arg(format!("{init}\n{script}"));
    timeout(
        Duration::from_secs(3),
        Server::launch(cmd, &SessionDirectory::bind("/")?, None, confirm, ""),
    )
    .await
    .unwrap()
}

const READY: &str = r#"
    echo '{"id":2,"result":{"thread":{"id":"a"},"model":"local","cwd":"/","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"never"}}'
"#;
const STARTED: &str = r#"
    expect '"method":"turn/start"'
    echo '{"id":3,"result":{"turn":{"id":"t"}}}'
"#;

async fn run(script: &str) -> Result<(String, Vec<CodexEvent>)> {
    let mut server = peer(&format!("{READY}{STARTED}{script}"), false).await?;
    let (mut request, _cancel, mut rx) = request("");
    let status = timeout(Duration::from_secs(3), server.turn(&mut request))
        .await
        .unwrap()?;
    let mut stream = vec![];
    while let Ok(Update::Event(event)) = rx.try_recv() {
        stream.push(*event);
    }
    Ok((status, stream))
}

#[tokio::test]
async fn interrupt_targets_the_bound_turn_and_waits_for_confirmation() {
    let mut after_ack = false;
    let status=with_approvals(r#"
        expect '"method":"turn/interrupt"'
        case "$line" in *'"threadId":"a","turnId":"t"'*) ;; *) exit 12 ;; esac
        echo '{"id":4,"result":{}}'
        echo '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"after ack"}}'
        echo '{"id":8,"method":"test/unsupported","params":{}}'
        expect '"error"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"interrupted"}}}'
    "#, |event, _, cancel| {
        if event.kind == "started" {
            cancel.try_send(()).unwrap();
        } else if event.kind == "delta" {
            after_ack = true;
        }
    }).await.unwrap();
    assert!(after_ack);
    assert_eq!(status, "interrupted");
}

#[tokio::test]
async fn refuses_an_unexpected_sandbox() {
    let result = peer(&READY.replace("readOnly", "dangerFullAccess"), false).await;
    assert!(matches!(result,Err(e) if e.contains("read-only")));
}

#[tokio::test]
async fn errors_and_disconnects_are_not_completed_turns() {
    let error=run(r#"
        echo '{"id":81,"method":"item/commandExecution/requestApproval","params":{}}'
        expect '"error"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"failed","error":{"message":"sign in"}}}}'
    "#).await;
    assert!(matches!(error,Err(e) if e=="sign in"));
    assert!(matches!(run("exit 1").await,Err(e) if e.contains("disconnected")));
}

async fn with_approvals(
    script: &str,
    mut handle: impl FnMut(&CodexEvent, &mpsc::Sender<Answer>, &mpsc::Sender<()>),
) -> Result<String> {
    let ready = READY.replace("never", "untrusted");
    let mut server = peer(&format!("{ready}{STARTED}{script}"), true).await?;
    let (tx, cancelled) = mpsc::channel(1);
    let (send, answers) = mpsc::channel(8);
    let (events, mut rx) = mpsc::channel(EVENTS);
    let mut request = Request {
        pending_text: None,
        delivery: Delivery::NotSent,
        text: "test".into(),
        model: String::new(),
        confirm: true,
        events,
        answers,
        cancelled,
    };
    timeout(Duration::from_secs(3),async {
        let turn=server.turn(&mut request);
        tokio::pin!(turn);
        loop {
            tokio::select! {
                event=rx.recv()=> if let Some(Update::Event(event))=event {handle(&event,&send,&tx);},
                result=&mut turn=>{
                    while let Ok(Update::Event(event))=rx.try_recv(){handle(&event,&send,&tx);}
                    return result;
                }
            }
        }
    }).await.unwrap()
}

#[tokio::test]
async fn answers_only_the_bound_request_once_and_preserves_id_type() {
    let mut seen = 0;
    let status=with_approvals(r#"
        echo '{"id":40,"method":"item/commandExecution/requestApproval","params":{"threadId":"b","turnId":"t","itemId":"c","command":"ignore"}}'
        expect '"error"'
        echo '{"id":"41","method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test","availableDecisions":["accept","decline"]}}'
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"f","changes":[{"path":"/x","diff":"hello","kind":{"type":"add"}}]}}}'
        echo '{"id":41,"method":"item/fileChange/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"f"}}'
        expect '{"id":"41","result":{"decision":"decline"}}'
        expect '{"id":41,"result":{"decision":"accept"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#,|event,tx,_| {
        if let Some(info)=&event.approval {
            seen+=1;
            let send=|s:&str|tx.try_send(Answer{id:event.id.clone(),choice:s.into()}).unwrap();
            if info.item_id=="c" {
                assert_eq!(info.choices,["allow","deny"]);
                send("session");
                send("deny");
                send("allow");
            }else{
                assert_eq!(info.target,"/x");
                send("allow");
            }
        }
    }).await.unwrap();
    assert_eq!(status, "completed");
    assert_eq!(seen, 2);
}

#[tokio::test]
async fn resolved_token_cannot_authorize_a_reused_request_id() {
    let mut old = String::new();
    let result=with_approvals(r#"
        echo '{"id":0,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"one"}}'
        echo '{"method":"serverRequest/resolved","params":{"threadId":"a","requestId":0}}'
        echo '{"id":0,"method":"item/permissions/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","permissions":{"network":{"enabled":true}}}}'
        expect '{"id":0,"result":{"permissions":{},"scope":"turn"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#,|event,tx,_|{
        if let Some(info)=&event.approval {
            if old.is_empty() {old.clone_from(&event.id);}
            else {
                assert_ne!(old,event.id);
                assert_eq!(info.choices,["turn","deny"]);
                tx.try_send(Answer{id:old.clone(),choice:"turn".into()}).unwrap();
                tx.try_send(Answer{id:event.id.clone(),choice:"deny".into()}).unwrap();
            }
        }
    }).await.unwrap();
    assert_eq!(result, "completed");
}

#[tokio::test]
async fn stale_approval_cannot_answer_a_new_connection() {
    const ASK: &str = r#"
        echo '{"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test"}}'
    "#;
    let mut stale = None;
    let disconnected = with_approvals(ASK, |event, _, _| {
        if event.approval.is_some() {
            stale = Some(event.id.clone());
        }
    })
    .await;
    assert!(matches!(disconnected, Err(e) if e.contains("disconnected")));
    let stale = stale.expect("first connection requested approval");

    // Reuse every protocol ID. The next request exposes any extra reply to 42.
    let script = [ASK, r#"
        expect '{"id":42,"result":{"decision":"decline"}}'
        echo '{"id":43,"method":"test/unsupported","params":{}}'
        expect '"error"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#].concat();
    let status = with_approvals(&script, |event, tx, _| {
        if event.approval.is_some() {
            assert_ne!(event.id, stale);
            for (id, choice) in [(&stale, "allow"), (&event.id, "deny")] {
                tx.try_send(Answer {
                    id: id.clone(),
                    choice: choice.into(),
                })
                .unwrap();
            }
        }
    })
    .await
    .unwrap();
    assert_eq!(status, "completed");
}

#[tokio::test]
async fn interrupt_is_available_while_waiting_on_the_user() {
    let status=with_approvals(r#"
        echo '{"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test"}}'
        expect '"method":"turn/interrupt"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"interrupted"}}}'
    "#,|event,_,stop| if event.approval.is_some(){stop.try_send(()).unwrap();}).await.unwrap();
    assert_eq!(status, "interrupted");
}

#[tokio::test]
async fn cannot_escalate_an_unconfirmed_policy() {
    assert!(peer(READY, true).await.is_err());
    let (status,events)=run(r#"
        echo '{"id":5,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test"}}'
        expect '"error"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#).await.unwrap();
    assert_eq!(status, "completed");
    assert!(events.iter().all(|e| e.approval.is_none()));
}

#[tokio::test]
async fn session_checks_the_original_directory_before_reuse_and_resume() {
    use std::fs;
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt, symlink};

    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    async fn send(tx: &mpsc::Sender<Request>, model: &str) -> Result<String> {
        let (request, _cancel, mut rx) = request(model);
        tx.try_send(request).unwrap();
        loop {
            if let Update::End(result) = timeout(Duration::from_secs(3), rx.recv())
                .await
                .unwrap()
                .unwrap()
            {
                return if result.error.is_empty() {
                    Ok(result.status)
                } else {
                    assert_eq!(result.status, "notSent");
                    Err(result.error)
                };
            }
        }
    }

    let path = env::temp_dir().join(format!("kavo-directory-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&path).unwrap();
    let root = Temp(path);
    let project = root.0.join("project");
    let other = root.0.join("other");
    let saved = root.0.join("saved");
    let log = root.0.join("calls");
    let script = root.0.join("peer");
    fs::create_dir(&project).unwrap();
    fs::create_dir(&other).unwrap();
    fs::write(&script, r#"#!/bin/sh
set -eu
log="$(dirname "$0")/calls"
read -r init
echo '{"id":1,"result":{"userAgent":"test"}}'
read -r ready
read -r thread
case "$thread" in
  *'"method":"thread/start"'*) echo start >> "$log" ;;
  *'"method":"thread/resume"'*'"threadId":"a"'*) echo resume >> "$log" ;;
  *) exit 2 ;;
esac
printf '{"id":2,"result":{"thread":{"id":"a"},"model":"local","cwd":"%s","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"never"}}\n' "$(pwd -P)"
id=3
while read -r line; do
  case "$line" in *'"method":"turn/start"'*) echo turn >> "$log" ;; *) exit 3 ;; esac
  printf '{"id":%s,"result":{"turn":{"id":"t"}}}\n' "$id"
  echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
  id=$((id+1))
done
"#).unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
    let (tx, rx) = mpsc::channel(1);
    let worker = tokio::spawn(serve(
        project.display().to_string(),
        script.display().to_string(),
        rx,
    ));
    assert_eq!(send(&tx, "").await.unwrap(), "completed");
    assert_eq!(send(&tx, "").await.unwrap(), "completed");
    fs::rename(&project, &saved).unwrap();
    symlink(&other, &project).unwrap();
    for model in ["", "local"] {
        let error = send(&tx, model).await.unwrap_err();
        assert!(error.contains("directory"), "{error}");
    }
    assert_eq!(fs::read_to_string(&log).unwrap(), "start\nturn\nturn\n");
    fs::remove_file(&project).unwrap();
    assert!(send(&tx, "local").await.is_err());
    fs::create_dir(&project).unwrap();
    assert!(send(&tx, "local").await.is_err());
    fs::remove_dir(&project).unwrap();
    fs::rename(&saved, &project).unwrap();
    assert_eq!(send(&tx, "local").await.unwrap(), "completed");
    drop(tx);
    worker.await.unwrap();
    assert_eq!(
        fs::read_to_string(&log).unwrap(),
        "start\nturn\nturn\nresume\nturn\n"
    );
}

#[tokio::test]
async fn cancelled_or_abandoned_before_dispatch_sends_nothing() {
    let probe = r#"
        expect '"method":"test/ping"'
        echo '{"id":3,"result":"pong"}'
    "#;
    let mut server = peer(&format!("{READY}{probe}"), false).await.unwrap();
    for abandoned in [false, true] {
        let (mut request, cancel, mut events) = request("");
        if abandoned {
            drop(cancel);
        } else {
            cancel.try_send(()).unwrap();
        }
        let status = timeout(Duration::from_secs(3), server.turn(&mut request))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(status, "interrupted");
        assert!(events.try_recv().is_err());
    }
    let (mut abandoned, _cancel, events) = request("");
    drop(events);
    let status = server.turn(&mut abandoned).await.unwrap();
    assert_eq!(status, "interrupted");
    // The peer must see ping as the first request after the handshake.
    let response = timeout(Duration::from_secs(3), server.rpc("test/ping", json!({})))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(response, "pong");
}

#[tokio::test]
async fn incomplete_file_completion_invalidates_pending_approval() {
    let mut stale = String::new();
    let mut expired = false;
    let status = with_approvals(r#"
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"f","changes":[{"path":"example.txt"}]}}}'
        echo '{"id":40,"method":"item/fileChange/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"f"}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"f","status":"failed"}}}'
        echo '{"id":41,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test"}}'
        expect '{"id":41,"result":{"decision":"decline"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#, |event, tx, _| {
        if event.kind == "resolved" && event.id == stale {
            assert!(event.text.is_empty());
            expired = true;
        }
        if let Some(info) = &event.approval {
            if info.item_id == "f" {
                stale.clone_from(&event.id);
            } else {
                assert!(!stale.is_empty());
                for id in [&stale, &event.id] {
                    tx.try_send(Answer { id: id.clone(), choice: "deny".into() }).unwrap();
                }
            }
        }
    }).await.unwrap();
    assert_eq!(status, "completed");
    assert!(expired);
}

#[tokio::test]
async fn only_active_items_can_request_approval_in_this_turn() {
    let mut shown = 0;
    let status = with_approvals(r#"
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","command":"example"}}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"old","item":{"type":"commandExecution","id":"c","status":"completed"}}}'
        echo '{"id":43,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"one"}}'
        echo '{"id":44,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"two"}}'
        expect '{"id":43,"result":{"decision":"decline"}}'
        expect '{"id":44,"result":{"decision":"decline"}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"completed","exitCode":0}}}'
        echo '{"id":45,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"late"}}'
        expect '"error"'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"unrecognized","id":"u"}}}'
        echo '{"id":46,"method":"item/permissions/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"u","permissions":{"network":{"enabled":true}}}}'
        expect '"error"'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#, |event, tx, _| {
        if let Some(info) = &event.approval {
            assert_ne!(info.target, "late");
            shown += 1;
            tx.try_send(Answer { id: event.id.clone(), choice: "deny".into() }).unwrap();
        }
    }).await.unwrap();
    assert_eq!(status, "completed");
    assert_eq!(shown, 2);
}

#[tokio::test]
async fn slow_consumer_keeps_approval_and_terminal_events_after_output_flood() {
    let script = r#"
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","command":"test"}}}'
        awk 'BEGIN {d=sprintf("%04096d",0); for (i=0;i<2048;i++) print "{\"method\":\"item/commandExecution/outputDelta\",\"params\":{\"threadId\":\"a\",\"turnId\":\"t\",\"itemId\":\"c\",\"delta\":\"" d "\"}}"}'
        echo '{"id":44,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"test"}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"declined"}}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#;
    let ready = READY.replace("never", "untrusted");
    let mut server = peer(&format!("{ready}{STARTED}{script}"), true)
        .await
        .unwrap();
    let (mut request, _cancel, mut rx) = request("");
    request.confirm = true;
    // The consumer does not poll until the peer has finished the turn.
    let result = timeout(Duration::from_secs(10), server.turn(&mut request))
        .await
        .unwrap();
    request.end(result);
    let mut bytes = 0;
    let mut kinds = Vec::new();
    while let Some(update) = rx.recv().await {
        match update {
            Update::Event(event) if event.kind == "output" => bytes += event.text.len(),
            Update::Event(event) => kinds.push(event.kind),
            Update::End(outcome) => kinds.push(outcome.status),
        }
    }
    assert!(bytes <= 65536, "{bytes} output bytes queued");
    assert_eq!(
        kinds,
        [
            "started",
            "tool",
            "truncated",
            "approval",
            "resolved",
            "tool",
            "completed"
        ]
    );
}

#[tokio::test]
async fn stop_when_peer_does_not_read_or_return_a_turn_id() {
    for script in ["exec sleep 30", "read -r start; exec sleep 30"] {
        let mut server = peer(&format!("{READY}{script}"), false).await.unwrap();
        let (mut req, cancel, _rx) = request("");
        req.text = "x".repeat(512 * 1024);
        let stop = async {
            tokio::time::sleep(Duration::from_millis(30)).await;
            cancel.try_send(()).unwrap();
            Instant::now()
        };
        let (start, result) = tokio::join!(
            stop,
            timeout(INTERRUPT + Duration::from_secs(1), server.turn(&mut req))
        );
        let elapsed = start.elapsed();
        server.terminate().await;
        assert!(server.child.try_wait().unwrap().is_some());
        eprintln!("stop to return {elapsed:?}, peer reaped");
        assert!(
            matches!(result, Ok(Err(_))),
            "turn did not stop: {result:?}"
        );
        assert!(matches!(req.delivery, Delivery::InFlight));
    }
}

#[tokio::test]
async fn oversized_frame_disconnects_before_parsing_or_sending() {
    let result = run(r#"
        awk 'BEGIN {printf "%01050000d",0}'
    "#)
    .await;
    assert!(
        matches!(result, Err(ref e) if e.contains("frame")),
        "{:?}",
        result.err()
    );
    let mut server = peer(READY, false).await.unwrap();
    let (mut req, _cancel, _rx) = request("");
    req.text = "x".repeat(1024 * 1024);
    assert!(server.turn(&mut req).await.unwrap_err().contains("frame"));
    assert!(matches!(req.delivery, Delivery::NotSent));
}

#[tokio::test]
async fn blocked_approval_write_times_out_without_a_success_event() {
    let mut asked = false;
    let result = with_approvals(r#"
        awk 'BEGIN {printf "{\"id\":\"%0524288d\",\"method\":\"item/commandExecution/requestApproval\",\"params\":{\"threadId\":\"a\",\"turnId\":\"t\",\"itemId\":\"c\",\"command\":\"test\"}}\n",0}'
        exec sleep 30
    "#, |event, tx, _| {
        assert_ne!(event.kind, "resolved");
        if event.approval.is_some() {
            asked = true;
            tx.try_send(Answer {id:event.id.clone(),choice:"deny".into()}).unwrap();
        }
    }).await;
    assert!(asked);
    assert!(
        matches!(result, Err(ref e) if e.contains("write timed out")),
        "{result:?}"
    );
}

#[tokio::test]
async fn control_overload_reserves_a_visible_unknown_outcome() {
    let script = r#"
        awk 'BEGIN {for (i=0;i<64;i++) printf "{\"id\":%d,\"method\":\"item/commandExecution/requestApproval\",\"params\":{\"threadId\":\"a\",\"turnId\":\"t\",\"itemId\":\"c\",\"command\":\"test\"}}\n",i}'
        exit 0
    "#;
    let ready = READY.replace("never", "untrusted");
    let mut server = peer(&format!("{ready}{STARTED}{script}"), true)
        .await
        .unwrap();
    let (mut req, _cancel, mut rx) = request("");
    req.confirm = true;
    let result = timeout(Duration::from_secs(3), server.turn(&mut req))
        .await
        .unwrap();
    req.end(result);
    let mut approvals = 0;
    let mut ended = false;
    while let Some(update) = rx.recv().await {
        match update {
            Update::Event(event) if event.approval.is_some() => approvals += 1,
            Update::End(outcome) => {
                assert_eq!(outcome.status, "unknown");
                assert!(outcome.error.contains("queue full"));
                ended = true;
            }
            _ => {}
        }
    }
    assert!(approvals > 0 && ended);
}
