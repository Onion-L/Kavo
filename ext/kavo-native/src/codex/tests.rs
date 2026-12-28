use super::state_tests::request;
use super::*;

#[test]
fn explicit_cli_does_not_fall_back_to_a_different_installation() {
    let installed = PathBuf::from(catalog_peer().1);
    assert_eq!(executable(installed.to_str().unwrap()).unwrap(), installed);
    let missing = installed.join("missing-codex");
    assert!(executable(missing.to_str().unwrap()).is_err());
    assert!(executable("./codex").is_err());
}

// A local stdio peer, never the user's CLI or account.
async fn peer(script: &str, mode: Mode) -> Result<Server> {
    open_peer(script, mode, OpenThread::Start).await
}

async fn open_peer(script: &str, mode: Mode, open: OpenThread<'_>) -> Result<Server> {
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
        expect '"method":"thread/'"$METHOD"'"'
        case "$line" in *'"sandbox":"'"$SANDBOX"'"'*) ;; *) exit 11 ;; esac
    "#;
    cmd.env("SANDBOX", sandbox(mode))
        .env(
            "METHOD",
            if matches!(open, OpenThread::Fork(_)) {
                "fork"
            } else {
                "start"
            },
        )
        .arg("-c")
        .arg(format!("{init}\n{script}"));
    timeout(
        Duration::from_secs(3),
        Server::launch(cmd, &SessionDirectory::bind("/")?, open, mode, ""),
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

#[tokio::test]
async fn fork_rejects_the_parent_and_an_incorrect_tip_before_sending() {
    let point = ForkPoint {
        thread: "a".into(),
        turn: "first".into(),
    };
    let open = OpenThread::Fork(&point);
    let parent = open_peer(READY, Mode::ReadOnly, open).await;
    assert!(matches!(parent, Err(e) if e.contains("独立的分叉线程")));
    let child = READY.replace(r#""id":"a""#, r#""id":"child","forkedFromId":"a""#);
    let later = r#"
        expect '"method":"thread/turns/list"'
        echo '{"id":3,"result":{"data":[{"id":"later","status":"completed"}]}}'
    "#;
    let result = open_peer(&(child + later), Mode::ReadOnly, open).await;
    assert!(matches!(result, Err(e) if e.contains("分叉位置")));
}

async fn run(script: &str) -> Result<(String, Vec<CodexEvent>)> {
    let mut server = peer(&format!("{READY}{STARTED}{script}"), Mode::ReadOnly).await?;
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
async fn context_usage_and_compaction_are_bound_to_one_turn() {
    let (_, events) = run(r#"
        echo '{"method":"thread/tokenUsage/updated","params":{"threadId":"wrong","turnId":"t","tokenUsage":{"last":{"totalTokens":11},"modelContextWindow":100}}}'
        echo '{"method":"thread/tokenUsage/updated","params":{"threadId":"a","turnId":"t","tokenUsage":{"last":{"totalTokens":10},"modelContextWindow":null}}}'
        echo '{"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"contextCompaction","id":"c"}}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"contextCompaction","id":"c"}}}'
        echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"contextCompaction","id":"c"}}}'
        echo '{"method":"thread/tokenUsage/updated","params":{"threadId":"a","turnId":"t","tokenUsage":{"last":{"totalTokens":12},"total":{"totalTokens":220},"modelContextWindow":100}}}'
        echo '{"method":"account/rateLimits/updated","params":{"rateLimits":{"planType":"pro","primary":{"usedPercent":12,"windowDurationMins":300,"resetsAt":1800000000},"secondary":{"usedPercent":8,"windowDurationMins":10080,"resetsAt":1800500000}}}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#).await.unwrap();
    let kinds: Vec<_> = events.iter().map(|e| e.kind.as_str()).collect();
    assert_eq!(kinds, ["started", "compacting", "compacted", "context", "quota"]);
    assert_eq!(events[3].id, "12");
    assert_eq!(events[3].text, "100");
    let quota: Value = serde_json::from_str(&events[4].text).unwrap();
    assert_eq!(quota["plan"], "Pro");
    assert_eq!(quota["replace"], true);
    assert_eq!(quota["buckets"][0]["label"], "5-hour limit");
    assert_eq!(quota["buckets"][0]["percent"], 12.0);
    assert_eq!(quota["buckets"][1]["label"], "Weekly limit");
    assert_eq!(quota["buckets"][1]["percent"], 8.0);
}

#[test]
fn plan_burst_keeps_control_slots_available() {
    let (req, _cancel, _rx) = request("");
    let snapshot = json!({"plan": [{"step":"check", "status":"pending"}]});
    for _ in 0..EVENTS * 2 {
        emit_plan(&req, &snapshot).unwrap();
    }
    assert!(req.events.capacity() >= CONTROL_SLOTS);
    req.emit("status", "turn", "done").unwrap();
}

#[tokio::test]
async fn plan_updates_replace_the_current_todo_snapshot() {
    let (_, events) = run(r#"
        echo '{"method":"turn/plan/updated","params":{"threadId":"a","turnId":"t","plan":[{"step":"one","status":"inProgress"},{"step":"two","status":"pending"}]}}'
        echo '{"method":"turn/plan/updated","params":{"threadId":"other","turnId":"t","plan":[{"step":"ignored","status":"completed"}]}}'
        echo '{"method":"turn/plan/updated","params":{"threadId":"a","turnId":"t","plan":[{"step":"one","status":"completed"},{"step":"two","status":"completed"}]}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
    "#).await.unwrap();
    let plans: Vec<_> = events.iter().filter(|e| e.kind == "plan").collect();
    assert_eq!(plans.len(), 2);
    let first: Value = serde_json::from_str(&plans[0].text).unwrap();
    let last: Value = serde_json::from_str(&plans[1].text).unwrap();
    assert_eq!(first["todos"][0]["status"], "in_progress");
    assert_eq!(last["todos"][1]["title"], "two");
    assert_eq!(last["todos"][1]["status"], "done");
}

#[tokio::test]
async fn compact_ack_is_not_completion_and_notifications_can_arrive_first() {
    for (item, ok) in [("contextCompaction", true), ("unknown", false)] {
        let script = format!(
            r#"{READY}
            expect '"method":"thread/compact/start"'
            echo '{{"method":"turn/started","params":{{"threadId":"a","turn":{{"id":"cp"}}}}}}'
            echo '{{"method":"item/completed","params":{{"threadId":"a","turnId":"cp","item":{{"type":"{item}","id":"c"}}}}}}'
            echo '{{"id":3,"result":{{}}}}'
            echo '{{"method":"turn/completed","params":{{"threadId":"a","turn":{{"id":"cp","status":"completed"}}}}}}'
        "#
        );
        let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
        let (mut req, _cancel, _events) = request("");
        req.text = "/compact".into();
        let result = server.turn(&mut req).await;
        assert_eq!(result.is_ok(), ok, "{result:?}");
        if !ok {
            assert!(matches!(req.delivery, Delivery::InFlight));
        }
    }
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

fn goal(status: &str, tokens: u64) -> Value {
    json!({"threadId":"a","objective":"ship it","status":status,"createdAt":1,"updatedAt":2,
        "tokensUsed":tokens,"tokenBudget":null,"timeUsedSeconds":77})
}
/// Peer lines that send a reply or a notification, or wait for one that contains `needle`.
fn reply(id: i64, result: Value) -> String {
    format!("echo '{}'\n", json!({"id":id,"result":result}))
}
fn notify(method: &str, params: Value) -> String {
    format!("echo '{}'\n", json!({"method":method,"params":params}))
}
fn expects(needle: &str) -> String {
    format!("expect '{needle}'\n")
}
const UNEXPECTED: &str = "read -r unexpected; exit 9\n";

#[tokio::test]
async fn goal_control_words_change_the_goal_and_never_start_a_model_turn() {
    let active = reply(3, json!({"goal":goal("active", 1200)}));
    for (text, actions, events) in [
        ("/goal", vec![], vec![("goal", "active 1200"), ("message", "目标（进行中）：ship it")]),
        ("/goal pause", vec![("thread/goal/set", r#""status":"paused""#)], vec![("goal", "paused 1200")]),
        ("/goal clear", vec![("thread/goal/clear", "")], vec![("goal", "")]),
    ] {
        let mut script = format!("{READY}{}", expects(r#""method":"thread/goal/get""#));
        script.push_str(&active);
        for (index, (method, needle)) in actions.iter().enumerate() {
            script.push_str(&expects(&format!(r#""method":"{method}""#)));
            if !needle.is_empty() {
                script.push_str(&format!("case \"$line\" in *'{needle}'*) ;; *) exit 31 ;; esac\n"));
            }
            script.push_str(&if method.ends_with("set") {
                reply(4 + index as i64, json!({"goal":goal("paused", 1200)}))
            } else {
                reply(4 + index as i64, json!({"cleared":true}))
            });
        }
        script.push_str(UNEXPECTED);
        let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
        let (mut req, _cancel, mut rx) = request("");
        req.text = text.into();
        assert_eq!(server.turn(&mut req).await.unwrap(), "completed", "{text}");
        let mut seen = vec![];
        while let Ok(Update::Event(event)) = rx.try_recv() {
            seen.push(match event.kind.as_str() {
                "goal" if event.text.is_empty() => (String::from("goal"), String::new()),
                "goal" => {
                    let parsed: Value = serde_json::from_str(&event.text).unwrap_or(Value::Null);
                    (String::from("goal"), format!("{} {}", parsed["status"].as_str().unwrap_or(""), parsed["tokensUsed"]))
                }
                kind => (kind.to_owned(), event.text.clone()),
            });
        }
        let expected: Vec<_> = events.iter().map(|(kind, text)| (kind.to_string(), text.to_string())).collect();
        assert_eq!(seen, expected, "{text}");
        // The control went to Codex like a turn; none of it reached the model.
        assert!(matches!(req.delivery, Delivery::InFlight));
    }
    for (answer, expected) in [
        (json!({"id":3,"result":{"goal":null}}).to_string(), Ok("没有设置目标。")),
        (
            r#"{"id":3,"error":{"code":-32601,"message":"Method not found"}}"#.to_owned(),
            Err("当前 Codex 不支持目标。"),
        ),
    ] {
        let script = format!("{READY}{}echo '{answer}'\n{UNEXPECTED}", expects(r#""method":"thread/goal/get""#));
        let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
        let (mut req, _cancel, mut rx) = request("");
        req.text = "/goal pause".into();
        let result = server.turn(&mut req).await;
        match expected {
            Ok(text) => {
                assert_eq!(result.unwrap(), "completed");
                let Update::Event(cleared) = rx.try_recv().unwrap() else { panic!() };
                assert_eq!((cleared.kind.as_str(), cleared.text.as_str()), ("goal", ""));
                let Update::Event(event) = rx.try_recv().unwrap() else { panic!() };
                assert_eq!((event.kind.as_str(), event.text.as_str()), ("message", text));
            }
            Err(error) => assert_eq!(result.unwrap_err(), error),
        }
    }
}

#[tokio::test]
async fn a_pause_must_not_report_success_while_the_goal_is_active() {
    let script = format!(
        "{READY}{}{}{}{}{UNEXPECTED}",
        expects(r#""method":"thread/goal/get""#),
        reply(3, json!({"goal":goal("active", 1200)})),
        expects(r#""method":"thread/goal/set""#),
        reply(4, json!({"goal":goal("active", 1200)})),
    );
    let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
    let (mut req, _cancel, _rx) = request("");
    req.text = "/goal pause".into();
    assert!(server.turn(&mut req).await.unwrap_err().contains("未确认目标已暂停"));
}

#[tokio::test]
async fn failed_goal_activation_preserves_the_started_turn_and_reports_the_error() {
    let mut script = format!("{READY}{}", expects(r#""method":"thread/goal/get""#));
    script.push_str(&reply(3, json!({"goal":null})));
    script.push_str(&expects(r#""method":"thread/goal/set""#));
    script.push_str(&reply(4, json!({"goal":goal("paused", 0)})));
    script.push_str(&expects(r#""method":"turn/start""#));
    script.push_str(&reply(5, json!({"turn":{"id":"t"}})));
    script.push_str(&expects(r#""method":"thread/goal/set""#));
    script.push_str(&notify(
        "item/completed",
        json!({"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"first"}}),
    ));
    script.push_str("echo '{\"id\":6,\"error\":{\"code\":-32000,\"message\":\"activation refused\"}}'\n");
    script.push_str(&notify("turn/completed", json!({"threadId":"a","turn":{"id":"t","status":"completed"}})));
    script.push_str(UNEXPECTED);
    let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
    let (mut req, _cancel, mut rx) = request("");
    req.text = "/goal ship it".into();
    let error = server.turn(&mut req).await.unwrap_err();
    assert!(error.contains("activation refused"), "{error}");
    assert!(matches!(req.delivery, Delivery::Confirmed));
    let mut received = false;
    while let Ok(Update::Event(event)) = rx.try_recv() {
        received |= event.text == "first";
    }
    assert!(received);
}

#[tokio::test]
async fn a_goal_turn_is_held_until_it_starts_then_follows_codex_until_the_goal_ends() {
    let mut script = format!("{READY}{}", expects(r#""method":"thread/goal/get""#));
    script.push_str(&reply(3, json!({"goal":null})));
    script.push_str(&expects(r#""method":"thread/goal/set""#));
    script.push_str("case \"$line\" in *'\"objective\":\"ship it\",\"status\":\"paused\"'*) ;; *) exit 21 ;; esac\n");
    script.push_str(&reply(4, json!({"goal":goal("paused", 0)})));
    // Codex has the objective: the turn opens with T3 Code's sentence, not the command.
    script.push_str(&expects(r#""method":"turn/start""#));
    script.push_str("case \"$line\" in *\"This thread's goal is already set. Do not call create_goal. Start working on it now: ship it\"*) ;; *) exit 22 ;; esac\n");
    script.push_str("case \"$line\" in *'/goal'*) exit 23 ;; esac\n");
    script.push_str(&reply(5, json!({"turn":{"id":"t"}})));
    script.push_str(&expects(r#""method":"thread/goal/set""#));
    script.push_str("case \"$line\" in *'\"status\":\"active\"'*) ;; *) exit 24 ;; esac\n");
    script.push_str(&reply(6, json!({"goal":goal("active", 0)})));
    script.push_str(&notify("thread/goal/updated", json!({"threadId":"a","goal":goal("active", 2400)})));
    script.push_str(&notify(
        "item/completed",
        json!({"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"first"}}),
    ));
    script.push_str(&notify("turn/completed", json!({"threadId":"a","turn":{"id":"t","status":"completed"}})));
    // Codex starts the next goal turn itself: it runs under the same Kavo turn.
    script.push_str(&notify("turn/started", json!({"threadId":"a","turn":{"id":"t2"}})));
    script.push_str(&notify(
        "item/completed",
        json!({"threadId":"a","turnId":"t2","item":{"type":"agentMessage","id":"m2","text":"second"}}),
    ));
    script.push_str(&notify(
        "thread/goal/updated",
        json!({"threadId":"a","goal":goal("complete", 2500)}),
    ));
    script.push_str(&notify(
        "turn/completed",
        json!({"threadId":"a","turn":{"id":"t2","status":"completed"}}),
    ));
    script.push_str(UNEXPECTED);
    let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
    let (mut req, _cancel, mut rx) = request("");
    req.text = "/goal ship it".into();
    assert_eq!(server.turn(&mut req).await.unwrap(), "completed");
    let mut seen = vec![];
    while let Ok(Update::Event(event)) = rx.try_recv() {
        seen.push(match event.kind.as_str() {
            "goal" => {
                let parsed: Value = serde_json::from_str(&event.text).unwrap();
                (String::from("goal"), format!("{} {}", parsed["status"].as_str().unwrap_or(""), parsed["tokensUsed"]))
            }
            "goalTurn" => (event.kind.clone(), event.id.clone()),
            kind => (kind.to_owned(), event.text.clone()),
        });
    }
    // Held paused until the turn has begun, then reported as Codex goes.
    let expected: [(&str, &str); 9] = [
        ("goal", "paused 0"),
        ("started", ""),
        ("goal", "active 0"),
        ("goal", "active 2400"),
        ("message", "first"),
        ("goalTurn", ""),
        ("goalTurn", "t2"),
        ("message", "second"),
        ("goal", "complete 2500"),
    ];
    let expected: Vec<_> = expected.iter().map(|(kind, text)| (kind.to_string(), text.to_string())).collect();
    assert_eq!(seen, expected);
}

#[tokio::test]
async fn an_active_goal_is_held_paused_between_kavo_turns() {
    let mut script = format!("{READY}{STARTED}");
    script.push_str(&notify(
        "thread/goal/updated",
        json!({"threadId":"a","goal":goal("active", 900)}),
    ));
    script.push_str(&notify(
        "turn/completed",
        json!({"threadId":"a","turn":{"id":"t","status":"completed"}}),
    ));
    script.push_str(&expects(r#""method":"thread/goal/set""#));
    script.push_str("case \"$line\" in *'\"status\":\"paused\"'*) ;; *) exit 26 ;; esac\n");
    script.push_str(&reply(4, json!({"goal":goal("paused", 900)})));
    script.push_str(UNEXPECTED);
    let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
    server.goal_grace = Duration::from_millis(200);
    let (mut req, _cancel, mut rx) = request("");
    assert_eq!(server.turn(&mut req).await.unwrap(), "completed");
    let mut goals = vec![];
    while let Ok(Update::Event(event)) = rx.try_recv() {
        if event.kind == "goal" {
            let parsed: Value = serde_json::from_str(&event.text).unwrap();
            goals.push(parsed["status"].as_str().unwrap().to_owned());
        }
    }
    assert_eq!(goals, ["active", "paused"]);
    assert_eq!(server.goal.as_ref().map(|goal| goal.status), Some("paused"));
}



#[tokio::test]
async fn writable_modes_verify_handshake_and_send_the_same_turn_policy() {
    for (mode, name, approval, settings) in [
        (
            Mode::AutoEdit,
            "workspace-write",
            "on-request",
            json!({"type":"workspaceWrite","writableRoots":["/"],"networkAccess":false,
                "excludeTmpdirEnvVar":true,"excludeSlashTmp":true}),
        ),
        (
            Mode::FullAccess,
            "danger-full-access",
            "never",
            json!({"type":"dangerFullAccess"}),
        ),
    ] {
        assert_eq!(sandbox(mode), name);
        let ready = json!({"id":2,"result":{"thread":{"id":"a"},"model":"local","cwd":"/",
            "sandbox":settings,"approvalPolicy":approval}});
        let script = format!(
            r#"
            case "$line" in *'"approvalPolicy":"{approval}"'*) ;; *) exit 12 ;; esac
            echo '{ready}'
            {STARTED}
            case "$line" in *'"sandboxPolicy":{settings}'*) ;; *) exit 13 ;; esac
            case "$line" in *'"approvalPolicy":"{approval}"'*) ;; *) exit 14 ;; esac
            echo '{{"method":"turn/completed","params":{{"threadId":"a","turn":{{"id":"t","status":"completed"}}}}}}'
        "#
        );
        let mut server = peer(&script, mode).await.unwrap();
        let (mut req, _cancel, _events) = request("");
        req.mode = mode;
        assert_eq!(server.turn(&mut req).await.unwrap(), "completed");
        assert!(peer(READY, mode).await.is_err());
    }
    let mut reply = json!({"approvalPolicy":"on-request",
        "sandbox":sandbox_policy(Mode::AutoEdit, "/work")});
    reply["approvalsReviewer"] = json!("auto_review");
    assert!(!matches_policy(&reply, Mode::AutoEdit, Path::new("/work")));
    reply["approvalsReviewer"] = json!("user");
    assert!(matches_policy(&reply, Mode::AutoEdit, Path::new("/work")));
    for (key, value) in [
        ("writableRoots", json!(["/work", "/other"])),
        ("networkAccess", json!(true)),
        ("excludeTmpdirEnvVar", json!(false)),
        ("excludeSlashTmp", json!(false)),
    ] {
        reply["sandbox"] = sandbox_policy(Mode::AutoEdit, "/work");
        reply["sandbox"][key] = value;
        assert!(!matches_policy(&reply, Mode::AutoEdit, Path::new("/work")));
    }
}

#[tokio::test]
async fn refuses_an_unexpected_sandbox() {
    let result = peer(
        &READY.replace("readOnly", "dangerFullAccess"),
        Mode::ReadOnly,
    )
    .await;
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
    let mut server = peer(&format!("{ready}{STARTED}{script}"), Mode::Confirm).await?;
    let (tx, cancelled) = mpsc::channel(1);
    let (send, answers) = mpsc::channel(8);
    let (events, mut rx) = mpsc::channel(EVENTS);
    let mut request = Request {
        dispatch: None,
        pending_text: None,
        effort: String::new(),
        delivery: Delivery::NotSent,
        text: "test".into(),
        model: String::new(),
        mode: crate::Mode::Confirm,
        events,
        answers,
        interactions: tokio::sync::mpsc::channel(1).1,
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
    assert!(peer(READY, Mode::Confirm).await.is_err());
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
case "$thread" in
  *'"method":"thread/resume"'*)
    IFS= read -r goal
    case "$goal" in *'"method":"thread/goal/get"'*'"threadId":"a"'*) ;; *) exit 4 ;; esac
    printf '{"id":3,"result":{"goal":null}}\n'
    id=4 ;;
esac
while read -r line; do
  case "$line" in *'"method":"turn/start"'*) echo turn >> "$log" ;; *) exit 3 ;; esac
  printf '{"id":%s,"result":{"turn":{"id":"t"}}}\n' "$id"
  echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}'
  id=$((id+1))
done
"#).unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
    crate::isolation::register_peer(&script);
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

fn daily_dispatch(cwd: &str, thread: &str) -> crate::projects::Dispatch {
    use std::os::unix::fs::MetadataExt;
    let directory = std::fs::metadata(cwd).unwrap();
    crate::projects::Dispatch {
        harness: crate::Harness::Codex,
        mode: crate::Mode::ReadOnly,
        session_id: "s".into(),
        binding_id: "b".into(),
        turn_key: "k".into(),
        identity: format!("{}:{}", directory.dev(), directory.ino()),
        files: Vec::new(),
        skills: Vec::new(),
        attachments: Vec::new(),
        thread_id: thread.into(),
    }
}

#[tokio::test]
async fn cancelling_a_daily_request_before_launch_reports_not_sent() {
    let (tx, requests) = mpsc::channel(1);
    let (mut req, cancel, mut events) = request("");
    req.dispatch = Some(daily_dispatch("/", ""));
    cancel.try_send(()).unwrap();
    tx.try_send(req).unwrap();
    drop(tx);
    serve("/".into(), "/missing-test-peer".into(), requests).await;
    let Some(Update::End(result)) = events.recv().await else {
        panic!()
    };
    assert_eq!(result.status, "notSent");
    assert!(result.error.contains("已取消"));
}

#[tokio::test]
async fn cancelled_or_abandoned_before_dispatch_sends_nothing() {
    let probe = r#"
        expect '"method":"test/ping"'
        echo '{"id":3,"result":"pong"}'
    "#;
    let mut server = peer(&format!("{READY}{probe}"), Mode::ReadOnly)
        .await
        .unwrap();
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
    for abandoned in [false, true] {
        let (mut req, cancel, mut events) = request("");
        req.dispatch = Some(daily_dispatch("/", "a"));
        if abandoned {
            drop(cancel);
        } else {
            cancel.try_send(()).unwrap();
        }
        let status = server.turn(&mut req).await;
        assert!(matches!(req.delivery, Delivery::NotSent));
        req.end(status);
        let Some(Update::End(result)) = events.recv().await else {
            panic!()
        };
        assert_eq!(result.status, "notSent");
        assert!(result.error.contains("已取消"));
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
    let mut server = peer(&format!("{ready}{STARTED}{script}"), Mode::Confirm)
        .await
        .unwrap();
    let (mut request, _cancel, mut rx) = request("");
    request.mode = crate::Mode::Confirm;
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
        let mut server = peer(&format!("{READY}{script}"), Mode::ReadOnly)
            .await
            .unwrap();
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
    let mut server = peer(READY, Mode::ReadOnly).await.unwrap();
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
    let mut server = peer(&format!("{ready}{STARTED}{script}"), Mode::Confirm)
        .await
        .unwrap();
    let (mut req, _cancel, mut rx) = request("");
    req.mode = crate::Mode::Confirm;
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

fn catalog_peer() -> (String, String) {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests")
        .canonicalize()
        .unwrap();
    let executable = folder.join("app-server.sh");
    (
        folder.display().to_string(),
        executable.display().to_string(),
    )
}

#[tokio::test]
async fn catalog_paginates_preserves_descriptions_and_excludes_hidden_models() {
    let (folder, command) = catalog_peer();
    let (options, version) = list_models(&folder, &command).await.unwrap();
    assert_eq!(version.as_deref(), Some("0.180.0"));
    assert_eq!(
        options,
        [
            json!({"id":"only-here","name":"only-here","isDefault":true,"images":true,
            "efforts":[{"id":"low","description":"Quick"},{"id":"high","description":"Thorough"}],"defaultEffort":"low"}),
            json!({"id":"no-effort","name":"No effort","isDefault":false,"images":false,"efforts":[],"defaultEffort":""})
        ]
    );
    assert!(models::validate_effort(&options, "hidden-model", "high").is_err());
    assert!(models::validate_effort(&options, "no-effort", "low").is_err());
    assert!(models::validate_effort(&options, "no-effort", "").is_ok());
}

#[tokio::test]
async fn catalog_distinguishes_empty_login_and_malformed_or_repeated_pages() {
    use std::fs;
    use std::os::unix::fs::DirBuilderExt;
    let (_, command) = catalog_peer();
    let base = env::temp_dir().join(format!("kavo-models-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&base).unwrap();
    for folder in ["no-login", "no-models"] {
        let cwd = base.join(folder);
        fs::create_dir(&cwd).unwrap();
        let result = list_models(cwd.to_str().unwrap(), &command).await;
        fs::remove_dir(&cwd).unwrap();
        if folder == "no-login" {
            assert_eq!(result.unwrap_err(), "model/list: authentication required");
        } else {
            assert!(result.unwrap().0.is_empty());
        }
    }
    fs::remove_dir(base).unwrap();
    for result in [
        r#"{"data":["bad"]}"#,
        r#"{"data":[{"model":"a"},{"model":"a"}]}"#,
        r#"{"data":[{"model":"a","supportedReasoningEfforts":[{"reasoningEffort":1}]}]}"#,
        r#"{"data":[],"nextCursor":"loop"}"#,
    ] {
        let script = format!(
            r#"
            read -r init
            echo '{{"id":1,"result":{{"userAgent":"test"}}}}'
            read -r ready
            for id in 2 3; do
                read -r request || exit 0
                printf '{{"id":%d,"result":{result}}}\n' "$id"
            done
        "#
        );
        let mut command = Command::new("/bin/sh");
        command.arg("-c").arg(script);
        let mut server = Server::initialize(command, Path::new("/")).await.unwrap();
        assert_eq!(
            server.check_effort("high").await.unwrap_err(),
            "model/list: invalid model catalog"
        );
    }
}

#[tokio::test]
async fn selected_model_and_effort_are_checked_before_each_dispatch() {
    let (folder, command) = catalog_peer();
    let (tx, rx) = mpsc::channel(1);
    let worker = tokio::spawn(serve(folder, command, rx));
    for (model, effort, text, expected) in [
        ("only-here", "high", "expect-high", "completed"),
        ("only-here", "low", "expect-low", "completed"),
        ("only-here", "unsupported", "do not send", "notSent"),
        ("no-effort", "", "expect-default", "completed"),
        ("no-effort", "low", "do not send", "notSent"),
        ("hidden-model", "", "do not send", "notSent"),
    ] {
        let (mut req, _cancel, mut events) = request(model);
        req.effort = effort.into();
        req.text = text.into();
        tx.try_send(req).unwrap();
        let mut started = false;
        loop {
            match timeout(Duration::from_secs(3), events.recv())
                .await
                .unwrap()
                .unwrap()
            {
                Update::Event(e) if e.kind == "connected" => assert_eq!(e.text, model),
                Update::Event(e) if e.kind == "started" => started = true,
                Update::Event(_) => {}
                Update::End(result) => {
                    assert_eq!(result.status, expected, "{model} {effort} {}", result.error);
                    assert_eq!(started, expected == "completed");
                    break;
                }
            }
        }
    }
    drop(tx);
    worker.await.unwrap();
}

#[tokio::test]
async fn stopping_at_approval_without_a_terminal_event_keeps_the_outcome_unknown() {
    let ready = READY.replace("never", "untrusted");
    let script = r#"
        echo '{"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"example"}}'
        expect '"method":"turn/interrupt"'
        echo '{"id":4,"result":{}}'
        echo '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"old","status":"completed"}}}'
        # A duplicate stop or stale answer would make this read complete early.
        read -r unexpected
    "#;
    let mut server = peer(&format!("{ready}{STARTED}{script}"), Mode::Confirm)
        .await
        .unwrap();
    let (mut req, cancel, mut rx) = request("");
    let (tx, answers) = mpsc::channel(2);
    req.answers = answers;
    req.mode = crate::Mode::Confirm;
    let stop = async {
        while let Some(Update::Event(event)) = rx.recv().await {
            if event.approval.is_some() {
                cancel.try_send(()).unwrap();
                tx.try_send(Answer {
                    id: event.id.clone(),
                    choice: "allow".into(),
                })
                .unwrap();
                return;
            }
        }
        panic!("No approval");
    };
    let ((), result) = timeout(INTERRUPT + Duration::from_secs(2), async {
        tokio::join!(stop, server.turn(&mut req))
    })
    .await
    .unwrap();
    assert!(matches!(&result,Err(e) if e.contains("did not confirm cancellation")));
    req.end(result);
    let Some(Update::End(outcome)) = rx.recv().await else {
        panic!()
    };
    assert_eq!(outcome.status, "unknown");
    server.terminate().await;
}

#[tokio::test]
async fn recovery_requires_the_original_thread_and_ignores_replayed_items() {
    use std::fs;
    use std::os::unix::fs::DirBuilderExt;

    let root = env::temp_dir().join(format!("kavo-resume-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&root).unwrap();
    let project = root.join("resume-case");
    fs::create_dir(&project).unwrap();
    let directory = SessionDirectory::bind(project.to_str().unwrap()).unwrap();
    let (_, script) = catalog_peer();
    let peer = |mode: &str| {
        let mut command = Command::new(&script);
        command
            .env("KAVO_DATA_DIR", root.join("data"))
            .env("KAVO_RESUME_CASE", mode);
        command
    };
    let model = "other-folder";
    let mut first = Server::launch(
        peer("normal"),
        &directory,
        OpenThread::Start,
        Mode::ReadOnly,
        model,
    )
    .await
    .unwrap();
    let original = first.thread.clone();
    assert_eq!(original, "orig");
    let (mut req, _cancel, mut events) = request(model);
    assert_eq!(first.turn(&mut req).await.unwrap(), "completed");
    let Some(Update::Event(started)) = events.recv().await else {
        panic!()
    };
    assert_eq!(started.kind, "started");
    let Some(Update::Event(reply)) = events.recv().await else {
        panic!()
    };
    assert_eq!(reply.kind, "message");
    let prior = PriorTurns::from([(started.id, Some([(reply.id, reply.text)].into()))]);
    let known = prior.keys().cloned().collect();
    let resume = OpenThread::Resume(original.as_str(), &prior);
    first.terminate().await;
    for (mode, expected) in [
        ("missing", "not found"),
        ("expired", "sign in"),
        ("active-writer", "请关闭占用该线程的客户端后手动重试"),
        ("wrong-id", "different thread"),
        ("wrong-model", "instead of"),
        ("wrong-policy", "approval policy"),
        ("conflict-id", "本地记录不一致"),
        ("conflict-text", "本地记录不一致"),
        ("paged-conflict", "本地记录不一致"),
        ("paged-loop", "游标无效"),
    ] {
        let result = Server::launch(peer(mode), &directory, resume, Mode::ReadOnly, model).await;
        assert!(matches!(result,Err(e) if e.contains(expected)), "{mode}");
    }
    for mode in ["duplicate", "paged", "reuse-turn"] {
        let mut server = Server::launch(peer(mode), &directory, resume, Mode::ReadOnly, model)
            .await
            .unwrap();
        let (mut req, _cancel, mut events) = request(model);
        let result = server.turn_with_source(&mut req, &script, &known).await;
        req.end(result);
        let mut seen = Vec::new();
        while let Some(event) = events.recv().await {
            match event {
                Update::Event(e) => seen.push((e.kind, e.id, e.text)),
                Update::End(outcome) => assert_eq!(
                    outcome.status,
                    if mode != "reuse-turn" {
                        "completed"
                    } else {
                        "unknown"
                    }
                ),
            }
        }
        if mode != "reuse-turn" {
            assert_eq!(
                seen,
                [
                    (
                        "started".into(),
                        if mode == "paged" { "turn3" } else { "turn2" }.into(),
                        "".into()
                    ),
                    ("message".into(), "m".into(), "resumed-reply".into()),
                ]
            );
        } else {
            assert!(seen.is_empty());
        }
        server.terminate().await;
    }
    let calls = fs::read_to_string(root.join("data/resume-probe/calls")).unwrap();
    assert_eq!(
        calls,
        "thread/start\nturn/start\n".to_owned()
            + &"thread/resume\n".repeat(10)
            + &"thread/resume\nturn/start\n".repeat(3)
    );
    assert_eq!(fs::read_dir(project).unwrap().count(), 0);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn replay_checks_only_comparable_completed_replies_in_the_same_turn() {
    let history = PriorTurns::from([
        (
            "known".into(),
            Some([("m".into(), "answer".into()), ("n".into(), "more".into())].into()),
        ),
        ("interrupted".into(), None),
    ]);
    let message = |id: &str, text: &str| json!({"type":"agentMessage","id":id,"text":text});
    let changed = message("m", "different");
    let a = message("m", "answer");
    let b = message("n", "more");
    for turns in [
        Value::Null,
        json!([]),
        json!([{"id":"unknown","status":"completed","items":[changed]}]),
        json!([{"id":"interrupted","status":"completed","items":[changed]}]),
        json!([{"id":"known","status":"interrupted","items":[changed]}]),
        json!([{"id":"known","status":"completed","itemsView":"summary","items":[changed]}]),
        json!([{"id":"known","status":"completed","itemsView":"notLoaded","items":[]}]),
        json!([{"id":"known","status":"completed","items":[]}]),
        json!([{"id":"known","status":"completed","items":[{"type":"agentMessage","text":"without stable id"}]}]),
        json!([{"id":"known","status":"completed","items":[b,a,b]}]),
    ] {
        verify_replay(&turns, &history).unwrap();
    }
    for items in [
        json!([a]),
        json!([a, b, changed]),
        json!([message("wrong-id", "answer"), b]),
    ] {
        let replay = json!([{"id":"known","status":"completed","itemsView":"full","items":items}]);
        let error = verify_replay(&replay, &history).unwrap_err();
        assert!(error.contains("本地记录不一致"));
        assert!(!error.contains("answer") && !error.contains("different"));
    }
}

#[cfg(unix)]
#[tokio::test]
async fn restored_model_catalog_refuses_a_redirected_cli_before_launch() {
    let (folder, peer) = catalog_peer();
    let dir = env::temp_dir().join(format!("kavo-pinned-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let alias = dir.canonicalize().unwrap().join("codex");
    std::os::unix::fs::symlink(peer, &alias).unwrap();
    let result = crate::CodexModels::list(
        folder,
        alias.display().to_string(),
        String::new(),
        true,
        false,
    )
    .await;
    std::fs::remove_file(alias).unwrap();
    std::fs::remove_dir(dir).unwrap();
    assert_eq!(result.unwrap_err(), "原 Codex 路径不可用或已变更。");
}

#[tokio::test]
async fn steer_needs_a_matching_user_item_not_only_an_rpc_ack() {
    for (receipt, expected) in [
        (
            r#"echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"id":"r","type":"userMessage","clientId":"'"$client"'"}}}'"#,
            true,
        ),
        ("", false),
    ] {
        let script = format!(
            r#"{READY}{STARTED}
            expect '"method":"turn/steer"'
            case "$line" in *'"expectedTurnId":"t"'*'"text":"more"'*'"threadId":"a"'*) ;; *) exit 19 ;; esac
            client=$(printf '%s' "$line" | sed 's/.*"clientUserMessageId":"\([^"]*\)".*/\1/')
            test -n "$client"
            echo '{{"id":4,"result":{{"turnId":"t"}}}}'
            echo '{{"method":"item/started","params":{{"threadId":"a","turnId":"t","item":{{"id":"x","type":"userMessage","clientId":"another"}}}}}}'
            echo '{{"method":"item/started","params":{{"threadId":"a","turnId":"other","item":{{"id":"z","type":"userMessage","clientId":"'"$client"'"}}}}}}'
            {receipt}
            echo '{{"method":"turn/completed","params":{{"threadId":"a","turn":{{"id":"t","status":"completed"}}}}}}'
        "#
        );
        let mut server = peer(&script, Mode::ReadOnly).await.unwrap();
        let (mut req, _cancel, mut rx) = request("");
        let (tx, interactions) = mpsc::channel(2);
        req.interactions = interactions;
        for turn in ["wrong", "t"] {
            tx.try_send(Interaction::Steer {
                turn: turn.into(),
                text: "more".into(),
            })
            .unwrap();
        }
        let result = timeout(Duration::from_secs(3), server.turn(&mut req))
            .await
            .unwrap();
        assert_eq!(result.unwrap(), "completed");
        let mut confirmed = 0;
        while let Ok(Update::Event(event)) = rx.try_recv() {
            if event.kind == "steered" {
                confirmed += 1;
            }
        }
        assert_eq!(confirmed, usize::from(expected));
    }
}
