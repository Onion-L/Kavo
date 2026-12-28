use super::*;

pub(super) fn request(model: &str) -> (Request, mpsc::Sender<()>, mpsc::Receiver<Update>) {
    let (tx, cancelled) = mpsc::channel(1);
    let (events, rx) = mpsc::channel(EVENTS);
    let request = Request {
        dispatch: None,
        pending_text: None,
        effort: String::new(),
        delivery: Delivery::NotSent,
        text: "hello".into(),
        mode: crate::Mode::ReadOnly,
        model: model.into(),
        answers: mpsc::channel(8).1,
        interactions: tokio::sync::mpsc::channel(1).1,
        cancelled,
        events,
    };
    (request, tx, rx)
}

#[test]
fn request_and_terminal_are_bound_to_the_current_turn() {
    let (mut req, _cancel, mut events) = request("");
    req.mode = crate::Mode::Confirm;
    let mut state = Turn::new("a", "t", "/");
    let mut ask = json!({"id":42,"method":"item/commandExecution/requestApproval",
        "params":{"threadId":"a","turnId":"old","itemId":"c","command":"test"}});
    assert!(matches!(
        state.receive(&mut req, &ask, None),
        Ok(Step::Unsupported)
    ));
    ask["params"]["turnId"] = json!("t");
    assert!(matches!(
        state.receive(&mut req, &ask, Some(7)),
        Ok(Step::Unsupported)
    ));
    assert!(events.try_recv().is_err());
    state.receive(&mut req, &ask, None).unwrap();
    let Update::Event(approval) = events.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(approval.approval.unwrap().item_id, "c");
    let done = json!({"method":"item/completed","params":{"threadId":"a","turnId":"t",
        "item":{"id":"c","type":"unknown"}}});
    state.receive(&mut req, &done, None).unwrap();
    assert!(!state.approvals.waiting());
    let late = Answer {
        id: approval.id,
        choice: "allow".into(),
    };
    assert!(state.approvals.reply(&late).is_none());
    assert!(matches!(
        state.receive(&mut req, &ask, None),
        Ok(Step::Unsupported)
    ));
}

#[test]
fn interrupt_ack_requires_the_bound_terminal_event() {
    let (mut req, _cancel, _events) = request("");
    let mut state = Turn::new("a", "t", "/");
    let ack = json!({"id":7, "result":{}});
    assert!(matches!(
        state.receive(&mut req, &ack, Some(7)),
        Ok(Step::Ignore)
    ));
    let mut result = json!({"method":"turn/completed",
        "params":{"threadId":"a","turn":{"id":"old","status":"interrupted"}}});
    assert!(matches!(
        state.receive(&mut req, &result, Some(7)),
        Ok(Step::Ignore)
    ));
    result["params"]["turn"]["id"] = json!("t");
    assert!(matches!(
        state.receive(&mut req, &result, Some(7)),
        Ok(Step::End("interrupted"))
    ));
}

fn replay(messages: impl IntoIterator<Item = Value>) -> (&'static str, Vec<CodexEvent>) {
    let (mut req, _cancel, mut rx) = request("");
    let mut state = Turn::new("a", "t", "/");
    req.emit("started", "t", "").unwrap();
    for msg in messages {
        match state.receive(&mut req, &msg, None).unwrap() {
            Step::Unsupported => panic!("unexpected request"),
            Step::End(status) => {
                let mut stream = Vec::new();
                while let Ok(Update::Event(event)) = rx.try_recv() {
                    stream.push(*event);
                }
                return (status, stream);
            }
            _ => {}
        }
    }
    panic!("no terminal event");
}

#[test]
fn streams_only_the_bound_turn_and_waits_for_its_terminal_event() {
    let (status, events) = replay([
        json!({"method":"item/agentMessage/delta","params":{"threadId":"b","turnId":"t","itemId":"x","delta":"wrong"}}),
        json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"old","status":"failed"}}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"你"}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"好"}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"你好"}}}),
        json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}),
    ]);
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

#[test]
fn tools_keep_output_deltas_and_the_authoritative_result() {
    let (_, events) = replay([
        json!({"method":"item/started","params":{"threadId":"a","turnId":"old","item":{"type":"commandExecution","id":"other"}}}),
        json!({"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","command":"cat x","commandActions":[{"type":"read","path":"/x"}],"id":"c"}}}),
        json!({"method":"item/commandExecution/outputDelta","params":{"threadId":"a","turnId":"t","itemId":"c","delta":"oops"}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"failed","aggregatedOutput":"oops!","exitCode":2}}}),
        json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}),
    ]);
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

#[test]
fn completed_turn_does_not_confirm_ambiguous_writes() {
    let (status, events) = replay([
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"missing","changes":[{"path":"example.txt"}]}}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"new","status":"unknown-to-client","changes":[{"path":"example.txt"}]}}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"fileChange","id":"ok","status":"completed","changes":[{"path":"example.txt"}]}}}),
        json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}),
    ]);
    assert_eq!(status, "completed");
    let results = events
        .iter()
        .filter_map(|event| {
            let tool = event.tool.as_ref()?;
            assert_eq!(tool.action, "Patch");
            assert_eq!(tool.target, "example.txt");
            Some((event.id.as_str(), tool.state.as_str()))
        })
        .collect::<Vec<_>>();
    assert_eq!(
        results,
        [("missing", "unknown"), ("new", "unknown"), ("ok", "done")]
    );
}

#[test]
fn completed_items_reject_late_text_and_tool_events() {
    let (_, events) = replay([
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"final"}}}),
        json!({"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"tail"}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"agentMessage","id":"m","text":"duplicate"}}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"completed","exitCode":0}}}),
        json!({"method":"item/started","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c"}}}),
        json!({"method":"item/commandExecution/outputDelta","params":{"threadId":"a","turnId":"t","itemId":"c","delta":"late"}}),
        json!({"method":"item/completed","params":{"threadId":"a","turnId":"t","item":{"type":"commandExecution","id":"c","status":"failed"}}}),
        json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}),
    ]);
    assert_eq!(events.len(), 3);
    assert_eq!(events[1].text, "final");
    assert_eq!(events[2].tool.as_ref().unwrap().state, "done");
}

#[test]
fn slow_consumer_preserves_adjacent_text_without_crossing_item_boundaries() {
    let (status, events) = replay(std::iter::repeat_n(json!({"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"m","delta":"x"}}), 500).chain([
json!({"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t","itemId":"n","delta":"next"}}),
json!({"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t","status":"completed"}}}),
]));
    assert_eq!(status, "completed");
    let text = events
        .iter()
        .filter(|e| e.id == "m")
        .map(|e| e.text.as_str())
        .collect::<String>();
    assert_eq!(text, "x".repeat(500));
    assert_eq!(events.last().unwrap().text, "next");
}

#[test]
fn command_cancel_does_not_persist_a_suggested_policy() {
    let (mut req, _cancel, mut rx) = request("");
    req.mode = crate::Mode::Confirm;
    let mut state = Turn::new("a", "t", "/");
    let msg = json!({"id":0,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"c","command":"touch x","availableDecisions":["accept",{"acceptWithExecpolicyAmendment":{"execpolicy_amendment":["touch"]}},"cancel"]}});
    state.receive(&mut req, &msg, None).unwrap();
    let Update::Event(event) = rx.try_recv().unwrap() else {
        panic!()
    };
    let info = event.approval.unwrap();
    assert_eq!(info.choices, ["allow", "cancel"]);
    let answer = Answer {
        id: event.id,
        choice: "cancel".into(),
    };
    assert_eq!(
        state.approvals.reply(&answer),
        Some(json!({"id":0,"result":{"decision":"cancel"}}))
    );
    assert!(state.approvals.reply(&answer).is_none());
}

#[test]
fn only_requested_permissions_can_be_granted_for_one_turn() {
    let (mut req, _cancel, mut rx) = request("");
    req.mode = crate::Mode::Confirm;
    let mut state = Turn::new("a", "t", "/");
    let msg = json!({"id":"p","method":"item/permissions/requestApproval","params":{"threadId":"a","turnId":"t","itemId":"p","permissions":{"network":{"enabled":true}}}});
    state.receive(&mut req, &msg, None).unwrap();
    let Update::Event(event) = rx.try_recv().unwrap() else {
        panic!()
    };
    let info = event.approval.unwrap();
    assert!(info.target.contains("network"));
    let answer = Answer {
        id: event.id,
        choice: "turn".into(),
    };
    assert_eq!(
        state.approvals.reply(&answer),
        Some(
            json!({"id":"p","result":{"permissions":{"network":{"enabled":true}},"scope":"turn"}})
        )
    );
    assert!(state.approvals.reply(&answer).is_none());
}

#[test]
fn disconnect_is_only_uncertain_after_dispatch_without_confirmation() {
    for (delivery, status) in [
        (Delivery::NotSent, "notSent"),
        (Delivery::InFlight, "unknown"),
        (Delivery::Confirmed, "failed"),
    ] {
        let (mut req, _cancel, mut rx) = request("");
        req.delivery = delivery;
        req.end(Err("disconnected".into()));
        let Update::End(outcome) = rx.try_recv().unwrap() else {
            panic!()
        };
        assert_eq!(outcome.status, status);
        assert_eq!(outcome.error, "disconnected");
        assert!(rx.try_recv().is_err());
    }
}

#[test]
fn daily_grants_are_limited_to_single_actions_and_bound_to_the_original_request() {
    let (mut req, _cancel, mut events) = request("");
    req.mode = crate::Mode::Confirm;
    req.dispatch = Some(crate::projects::Dispatch {
        harness: crate::Harness::Codex,
        mode: crate::Mode::ReadOnly,
        session_id: "s".into(),
        binding_id: "b".into(),
        turn_key: "k".into(),
        identity: "3:1".into(),
        files: vec![],
        skills: vec![],
        attachments: vec![],
        thread_id: "a".into(),
    });
    let mut state = Turn::new("a", "t", "/");
    for (item, change) in [
        (
            "f",
            json!({"path":"x","kind":{"type":"update"},"diff":"@@ -1 +1,2 @@\n a\n+b"}),
        ),
        ("incomplete", json!({"path":"x","kind":{"type":"update"}})),
    ] {
        state
            .receive(
                &mut req,
                &json!({
                    "method":"item/started","params":{"threadId":"a","turnId":"t",
                        "item":{"type":"fileChange","id":item,"changes":[change]}}
                }),
                None,
            )
            .unwrap();
        assert!(matches!(events.try_recv(),Ok(Update::Event(e)) if e.tool.is_some()));
    }
    let patch = "item/fileChange/requestApproval";
    let command = "item/commandExecution/requestApproval";
    let incomplete =
        json!({"method":patch,"id":4,"params":{"threadId":"a","turnId":"t","itemId":"incomplete"}});
    assert!(matches!(
        state.receive(&mut req, &incomplete, None),
        Ok(Step::Unsupported)
    ));
    for (method, extra, expected) in [
        (
            command,
            json!({"availableDecisions":["accept","acceptForSession","cancel"]}),
            vec!["allow", "cancel"],
        ),
        (
            command,
            json!({"additionalPermissions":{"fileSystem":{"write":["/"]}}}),
            vec!["deny"],
        ),
        (command, json!({"kind":"writeStdin"}), vec!["deny"]),
        (
            command,
            json!({"networkApprovalContext":{"host":"example.invalid"},"availableDecisions":["accept","cancel"]}),
            vec!["cancel"],
        ),
        (
            "item/permissions/requestApproval",
            json!({"permissions":{"network":{"enabled":true}}}),
            vec!["deny"],
        ),
        (patch, json!({"grantRoot":"/"}), vec!["deny"]),
        (patch, json!({}), vec!["allow", "deny"]),
    ] {
        let mut params = json!({"threadId":"a","turnId":"t","itemId":if method==patch {"f"} else {"c"},"command":"echo test"});
        params
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let ask = json!({"id":4,"method":method,"params":params});
        state.receive(&mut req, &ask, None).unwrap();
        let Update::Event(event) = events.try_recv().unwrap() else {
            panic!()
        };
        assert_eq!(event.approval.unwrap().choices, expected);
        let answer = |choice: &str| Answer {
            id: event.id.clone(),
            choice: choice.into(),
        };
        for choice in ["session", "turn", "allow", "deny", "cancel"] {
            if !expected.contains(&choice) {
                assert!(state.approvals.reply(&answer(choice)).is_none());
            }
        }
        let first = answer(expected[0]);
        let reply = state.approvals.reply(&first).unwrap();
        assert_eq!(reply["id"], 4);
        if method == "item/permissions/requestApproval" {
            assert_eq!(reply["result"], json!({"permissions":{},"scope":"turn"}));
        } else {
            let wire = match expected[0] {
                "allow" => "accept",
                "deny" => "decline",
                _ => "cancel",
            };
            assert_eq!(reply["result"], json!({"decision":wire}));
        }
        assert!(state.approvals.reply(&first).is_none());
    }
}

#[test]
fn a_late_resolution_with_a_different_turn_cannot_clear_the_live_request() {
    let (mut req, _cancel, _events) = request("");
    req.mode = crate::Mode::Confirm;
    let mut state = Turn::new("a", "t", "/");
    let ask = json!({"id":42,"method":"item/commandExecution/requestApproval",
        "params":{"threadId":"a","turnId":"t","itemId":"c","command":"echo x"}});
    state.receive(&mut req, &ask, None).unwrap();
    let old = json!({"method":"serverRequest/resolved","params":{"threadId":"a","turnId":"old","requestId":42}});
    assert!(matches!(
        state.receive(&mut req, &old, None),
        Ok(Step::Ignore)
    ));
    assert!(state.approvals.waiting());
    // A second request with the same pending id is ambiguous even if its thread differs.
    let mut other = ask;
    other["params"]["threadId"] = json!("b");
    assert!(
        matches!(state.receive(&mut req,&other,None),Err(e) if e.contains("pending request id"))
    );
}

fn question_request() -> Value {
    json!({"id":"42","method":"item/tool/requestUserInput","params":{
        "threadId":"a","turnId":"t","itemId":"q",
        "questions":[
            {"id":"os","header":"Platform","question":"Which OS?","isSecret":false,
                "options":[{"label":"Linux","description":"x86"}]},
            {"id":"notes","header":"Notes","question":"Anything else?"}
        ]
    }})
}

#[test]
fn questions_are_separate_from_permissions_and_expire_with_the_request() {
    let (mut req, _cancel, mut rx) = request("");
    let mut state = Turn::new("a", "t", "/");
    let ask = question_request();
    for (pointer, invalid) in [
        ("/params/threadId", json!("b")),
        ("/params/turnId", json!("other")),
        ("/params/questions/1/id", json!("os")),
        ("/params/questions/0/isSecret", json!(true)),
        ("/params/questions/0/options/0/label", json!(" ")),
    ] {
        let mut invalid_ask = ask.clone();
        *invalid_ask.pointer_mut(pointer).unwrap() = invalid;
        assert!(matches!(
            state.receive(&mut req, &invalid_ask, None),
            Ok(Step::Unsupported)
        ));
    }
    assert!(matches!(
        state.receive(&mut req, &ask, Some(2)),
        Ok(Step::Unsupported)
    ));
    assert!(rx.try_recv().is_err());
    assert!(matches!(
        state.receive(&mut req, &ask, None),
        Ok(Step::Ignore)
    ));
    let Update::Event(event) = rx.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(event.kind, "question");
    assert!(event.approval.is_none());
    assert!(
        state
            .approvals
            .reply(&Answer {
                id: event.id.clone(),
                choice: "allow".into()
            })
            .is_none()
    );
    assert!(state.receive(&mut req, &ask, None).is_err());
    let mut resolved =
        json!({"method":"serverRequest/resolved","params":{"threadId":"a","requestId":42}});
    state.receive(&mut req, &resolved, None).unwrap();
    assert!(state.approvals.waiting());
    resolved["params"]["requestId"] = json!("42");
    state.receive(&mut req, &resolved, None).unwrap();
    let Update::Event(done) = rx.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(done.id, event.id);
    assert_eq!(done.kind, "resolved");
    assert!(!state.approvals.waiting());
}

#[test]
fn only_a_complete_valid_response_can_answer_a_question_once() {
    let (mut req, _cancel, mut rx) = request("");
    let mut state = Turn::new("a", "t", "/");
    let mut ask = question_request();
    let answers = [vec!["Linux".into()], vec!["自填".into()]];
    state.receive(&mut req, &ask, None).unwrap();
    let Update::Event(event) = rx.try_recv().unwrap() else {
        panic!()
    };
    let pending = &mut state.approvals;
    assert!(pending.reply_questions(&event.id, &answers[..1]).is_none());
    assert!(
        pending
            .reply_questions(&event.id, &[vec!["allow".into()], vec!["text".into()]])
            .is_none()
    );
    assert_eq!(
        pending.reply_questions(&event.id, &answers),
        Some(json!({
            "id":"42", "result":{"answers":{"os":{"answers":["Linux"]},"notes":{"answers":["自填"]}}}
        }))
    );
    ask["params"]["questions"][0]["isOther"] = json!(true);
    ask["params"]["isBlocking"] = json!(false);
    state.receive(&mut req, &ask, None).unwrap();
    assert!(state.approvals.waiting());
    assert!(!state.approvals.blocking());
    let Update::Event(next) = rx.try_recv().unwrap() else {
        panic!()
    };
    assert_ne!(next.id, event.id);
    assert!(
        state
            .approvals
            .reply_questions(&event.id, &answers)
            .is_none()
    );
    assert!(
        state
            .approvals
            .reply_questions(&next.id, &[vec!["other".into()], vec!["notes".into()]])
            .is_some()
    );
}

#[test]
fn codex_questions_only_allow_declared_multiple_choices_and_one_custom_answer() {
    let mut form = json!([{"id":"a","question":"Which?", "options":[{"label":"A"},{"label":"B"}]}]);
    let parse = |raw: &Value| super::interaction::parse_questions(raw).unwrap();
    let selected = vec!["A".to_owned(), "B".to_owned()];
    assert!(!super::interaction::valid_answers(
        &parse(&form),
        std::slice::from_ref(&selected)
    ));
    form[0]["multiSelect"] = json!(true);
    assert!(super::interaction::valid_answers(
        &parse(&form),
        &[selected]
    ));
    for invalid in [["A", "A"], ["A", "unknown"]] {
        assert!(!super::interaction::valid_answers(
            &parse(&form),
            &[invalid.map(str::to_owned).to_vec()]
        ));
    }
    form[0]["isOther"] = json!(true);
    assert!(!super::interaction::valid_answers(
        &parse(&form),
        &[vec!["X".into(), "Y".into()]]
    ));
    assert!(super::interaction::valid_answers(
        &parse(&form),
        &[vec!["B".into(), "X".into()]]
    ));
}
