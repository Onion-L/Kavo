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
        Server::launch(cmd, Path::new("/"), None, confirm, ""),
    )
    .await
    .unwrap()
}

const READY: &str = r#"
    echo '{"id":2,"result":{"thread":{"id":"a"},"model":"local","cwd":"/","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"never"}}'
    expect '"method":"turn/start"'
    echo '{"id":3,"result":{"turn":{"id":"t"}}}'
"#;

async fn run(script: &str, cancel: bool) -> Result<(String, Vec<CodexEvent>)> {
    let mut server = peer(&format!("{READY}\n{script}"), false).await?;
    let (tx, cancelled) = mpsc::channel(1);
    let (events, mut rx) = mpsc::unbounded_channel();
    let mut request = Request {
        text: "hello".into(),
        confirm: false,
        model: String::new(),
        answers: mpsc::unbounded_channel().1,
        cancelled,
        events,
    };
    if cancel {
        tx.try_send(()).unwrap();
    }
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
async fn streams_only_the_bound_turn_and_waits_for_its_terminal_event() {
    let (status,events)=run(r#"
        echo '{"method":"item/agentMessage/delta","params":{"threadId":"b","turnId":"t","itemId":"x","delta":"wrong"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"old","status":"failed"}}}'
        echo '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"你"}}'
        echo '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"好"}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"你好"}}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#,false).await.unwrap();
    assert_eq!(status, "completed");
    assert_eq!(
        events
            .iter()
            .map(|e| (e.kind.as_str(), e.id.as_str(), e.text.as_str()))
            .collect::<Vec<_>>(),
        [
            ("started", "t", ""),
            ("delta", "m", "你"),
            ("delta", "m", "好"),
            ("message", "m", "你好")
        ]
    );
}

#[tokio::test]
async fn interrupt_targets_the_bound_turn_and_waits_for_confirmation() {
    let (status,_)=run(r#"
        expect '"method":"turn/interrupt"'
        case "$line" in *'"threadId":"a","turnId":"t"'*) ;; *) exit 12 ;; esac
        echo '{"id":4,"result":{}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"interrupted"}}}'
    "#,true).await.unwrap();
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
    "#,false).await;
    assert!(matches!(error,Err(e) if e=="sign in"));
    assert!(matches!(run("exit 1",false).await,Err(e) if e.contains("disconnected")));
}

async fn with_approvals(
    script: &str,
    mut handle: impl FnMut(&CodexEvent, &mpsc::UnboundedSender<Answer>, &mpsc::Sender<()>),
) -> Result<String> {
    let ready = READY.replace("never", "untrusted");
    let mut server = peer(&format!("{ready}\n{script}"), true).await?;
    let (tx, cancelled) = mpsc::channel(1);
    let (send, answers) = mpsc::unbounded_channel();
    let (events, mut rx) = mpsc::unbounded_channel();
    let mut request = Request {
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
async fn tools_keep_output_deltas_and_the_authoritative_result() {
    let (_,events)=run(r#"
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"old","item":{"type":"commandExecution","id":"other"}}}'
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","command":"cat x","commandActions":[{"type":"read","path":"/x"}],"id":"c"}}}'
        echo '{"method":"item/commandExecution/outputDelta","params":{"threadId":"a","turnId":"t","itemId":"c","delta":"oops"}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"failed","aggregatedOutput":"oops!","exitCode":2}}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#,false).await.unwrap();
    assert_eq!(events.len(), 4);
    let start = events[1].tool.as_ref().unwrap();
    assert_eq!(start.action, "Read");
    assert_eq!(start.target, "/x");
    assert_eq!(events[2].text, "oops");
    let end = events[3].tool.as_ref().unwrap();
    assert_eq!(end.output, "oops!");
    assert_eq!(end.exit_code, Some(2));
    assert_eq!(end.state, "failed");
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
            let send=|s:&str|tx.send(Answer{id:event.id.clone(),choice:s.into()}).unwrap();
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
                tx.send(Answer{id:old.clone(),choice:"turn".into()}).unwrap();
                tx.send(Answer{id:event.id.clone(),choice:"deny".into()}).unwrap();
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
                tx.send(Answer {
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
    "#,false).await.unwrap();
    assert_eq!(status, "completed");
    assert!(events.iter().all(|e| e.approval.is_none()));
}

#[tokio::test]
async fn command_cancel_does_not_persist_a_suggested_policy() {
    let status=with_approvals(r#"
        echo '{"id":0,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"touch x","availableDecisions":["accept",{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["touch"]}},"cancel"]}}'
        expect '{"id":0,"result":{"decision":"cancel"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"interrupted"}}}'
    "#,|event,tx,_| {
        if let Some(info)=&event.approval {
            assert_eq!(info.choices,["allow","cancel"]);
            tx.send(Answer{id:event.id.clone(),choice:"cancel".into()}).unwrap();
        }
    }).await.unwrap();
    assert_eq!(status, "interrupted");
}

#[tokio::test]
async fn only_requested_permissions_can_be_granted_for_one_turn() {
    let status=with_approvals(r#"
        echo '{"id":"p","method":"item/permissions/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"p","permissions":{"network":{"enabled":true}}}}'
        expect '{"id":"p","result":{"permissions":{"network":{"enabled":true}},"scope":"turn"}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#,|event,tx,_| {
        if let Some(info)=&event.approval {
            assert!(info.target.contains("network"));
            tx.send(Answer{id:event.id.clone(),choice:"turn".into()}).unwrap();
        }
    }).await.unwrap();
    assert_eq!(status, "completed");
}
