use super::*;

// A local stdio peer, never the user's CLI or account.
async fn peer(script: &str) -> Result<Server> {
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
        Server::launch(cmd, Path::new("/"), None),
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
    let mut server = peer(&format!("{READY}\n{script}")).await?;
    let (tx, cancelled) = mpsc::channel(1);
    let (events, mut rx) = mpsc::unbounded_channel();
    let mut request = Request {
        text: "hello".into(),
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
        stream.push(event);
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
    let result = peer(&READY.replace("readOnly", "dangerFullAccess")).await;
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
