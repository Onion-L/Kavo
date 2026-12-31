#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

args = sys.argv[1:]
def option(name):
    return args[args.index(name) + 1]

def emit(**fields):
    print(json.dumps(fields), flush=True)

assert all(flag in args for flag in ["-p", "--verbose", "--safe-mode", "--restricted", "--strict-mcp-config", "--disable-slash-commands"])
mode = option("--permission-mode")
if mode == "default":
    assert option("--tools") == "Read,Glob,Grep,Edit,Write,Bash,TodoWrite,AskUserQuestion"
    assert option("--permission-prompts") == "host" and option("--permission-prompt-tool") == "stdio"
    assert json.loads(option("--settings")) == {"permissions":{"ask":["Edit","Write","Bash","AskUserQuestion"]}}
else:
    assert option("--tools") == "Read,Glob,Grep,TodoWrite,AskUserQuestion"
    assert mode == "dontAsk" and option("--permission-prompts") == "host"
    assert option("--permission-prompt-tool") == "stdio"
    assert json.loads(option("--settings")) == {"permissions":{"ask":["AskUserQuestion"]}}
assert option("--input-format") == option("--output-format") == "stream-json"
if Path.cwd().name == "skills-claude" and "KAVO_LAUNCH_LOG" in os.environ:
    assert os.getenv("ANTHROPIC_BASE_URL") == "https://fixture.invalid"
    assert os.getenv("ANTHROPIC_AUTH_TOKEN") == "test-only"
    assert os.getenv("ANTHROPIC_MODEL") == "local/basic"
    assert os.getenv("ANTHROPIC_DEFAULT_SONNET_MODEL") == "claude-sonnet-5-6"
    assert "KAVO_UNRELATED" not in os.environ and "test-only" not in args
if "KAVO_LAUNCH_LOG" in os.environ:
    with open(os.environ["KAVO_LAUNCH_LOG"], "a") as log:
        print("claude", file=log)

probe = "--no-session-persistence" in args
resume = "--resume" in args
hello = json.loads(input())
assert hello["request"]["subtype"] == "initialize"
if not probe:
    session = option("--resume" if resume else "--session-id")
    assert ("--session-id" in args) != resume
    model = option("--model")
    assert model in ("local/basic", "claude-sonnet-5-6")
    if resume:
        assert len(session) == 36
    emit(type="system", subtype="ui_invalidate", session_id=session)
emit(type="control_response", response=dict(request_id=hello["request_id"],subtype="success",pending_permission_requests=[],
    response=dict(current_permission_mode=mode, session_state="idle", claude_code_version="2.1.358",
                  models=[dict(value="default", resolvedModel="local/basic", supportedEffortLevels=["low","high"]),
                          dict(value="sonnet", resolvedModel="claude-sonnet-5-6")])))
if probe:
    assert not sys.stdin.read()
    sys.exit()

user = json.loads(input())
assert user["type"] == "user"
text = user["message"]["content"]
if isinstance(text, str) and text.startswith("$inline-check verify"):
    assert text.count("fixture-body-only") == 1 and "description:" not in text
if isinstance(text, str) and text.startswith("literal $inline-check"):
    assert text == "literal $inline-check"
if isinstance(text, list) or text == "image-check":
    assert not resume
    prompt, image = text
    assert prompt == {"type":"text","text":"image-check"}
    assert image["type"] == "image" and image["source"]["type"] == "base64"
    assert image["source"]["media_type"] == "image/png" and image["source"]["data"].startswith("iVBOR")
    text = prompt["text"]
uid = user["uuid"]
if text.endswith("queue-with-context"):
    assert not resume and "final4" in text and "before provider switch" in text
    assert "Current user request:" in text and "independent" not in text
if text.endswith("queue-without-context"):
    assert text == "queue-without-context"
if text.endswith("claude-ask"):
    assert "only for Codex" not in text
    assert ("final3" if resume else "echo:你好") in text
    assert "Current user request:" in text
if text.endswith("edited prompt"):
    assert not resume and "first prompt" in text and "Claude first" in text
    assert "removed prompt" not in text and "Claude resumed" not in text
if text == "follow-up":
    assert resume
def frame(kind, **kw):
    emit(type=kind, session_id=session, **kw)
frame("system", subtype="init", cwd=str(Path.cwd()), model="other" if text=="mismatch" else model, permissionMode=mode,
      tools=option("--tools").split(","), mcp_servers=[], user_message_uuids=[uid])
if text == "ui-invalidate":
    frame("system", subtype="ui_invalidate")
    frame("command_lifecycle", subtype="started")
def finished():
    frame("system", subtype="task_notification", task_id="review-job", status="completed", summary="all done")
if text in ("early-end", "late-end", "updated-end", "unconfirmed-end"):
    tool = "Bash"
    payload = dict(command="printf ok",run_in_background=True,description="Only a fixture")
    frame("assistant", message=dict(model=model,id=tool,content=[dict(type="tool_use",name=tool,id=tool,input=payload)]))
    emit(type="control_request",request_id="rpc-"+tool,request=dict(subtype="can_use_tool",tool_name=tool,tool_use_id=tool,input=payload))
    msg = json.loads(input())
    assert msg["response"]["response"]["behavior"] == "allow"
    emit(**msg)
    frame("user",message=dict(content=[dict(type="tool_result",tool_use_id=tool,is_error=False,content="Command running in background with ID: review-job.")]))
    if text == "early-end":
        finished()
    if text == "updated-end":
        frame("system", subtype="task_updated", task_id="review-job", patch=dict(status="completed"))
if text == "approval-check":
    assert mode == "default"
    for tool, payload in [("Write", dict(file_path=str(Path.cwd() / "note.txt"), content="example")),
                          ("Bash", dict(command="printf ok"))]:
        frame("assistant", message=dict(model=model, id=tool, content=[dict(type="tool_use", name=tool, id=tool, input=payload)]))
        emit(type="control_request", request_id="rpc-"+tool, request=dict(subtype="can_use_tool", tool_name=tool,
             tool_use_id=tool, input=payload))
    for tool, verdict in [("Write","deny"),("Bash","allow")]:
        msg = json.loads(input())
        assert msg["type"] == "control_response"
        response = msg["response"]
        assert response["request_id"] == "rpc-"+tool and response["subtype"] == "success"
        decision = response["response"]
        assert decision["behavior"] == verdict and "updatedPermissions" not in decision
        if verdict == "allow":
            assert decision["updatedInput"] == dict(command="printf ok")
        emit(**msg)
        frame("user",message=dict(content=[dict(type="tool_result",tool_use_id=tool,is_error=verdict=="deny",content=verdict)]))
if text.endswith("missing-result"):
    sys.exit()
if text.endswith("wrong-turn"):
    uid = "wrong"
if text == "stop-at-approval":
    assert mode == "default"
    payload = dict(command="pwd")
    frame("assistant", message=dict(model=model, id="m1", content=[dict(type="tool_use", name="Bash", id="item", input=payload)]))
    emit(type="control_request", request_id="rpc", request=dict(subtype="can_use_tool", tool_name="Bash",
         tool_use_id="item", input=payload))
    stop = json.loads(input())
    assert stop["request"]["subtype"] == "interrupt"
    emit(type="control_cancel_request", request_id="rpc")
    emit(type="control_response", response=dict(request_id=stop["request_id"],subtype="success"))
    frame("user",message=dict(content=[dict(type="tool_result",tool_use_id="item",is_error=True,content="cancelled")]))
    frame("result",user_message_uuid=uid,subtype="error_during_execution",is_error=True,terminal_reason="aborted_tools")
elif text=="auth":
    frame("assistant", error="authentication_failed", message=dict(model="<synthetic>"))
    frame("result",user_message_uuid=uid,subtype="success",is_error=True,terminal_reason="api_error")
elif text=="empty-balance":
    error = "API Error: 403 Insufficient account balance"
    frame("assistant", error="authentication_failed", message=dict(model="<synthetic>", content=[dict(type="text", text=error)]))
    frame("result", user_message_uuid=uid, subtype="success", is_error=True, terminal_reason="api_error", result=error)
elif text.endswith("interrupt"):
    if text == "kavo-perf-interrupt":
        frame("stream_event", api_message_id="m", event=dict(type="content_block_delta", index=0,
              delta=dict(type="text_delta", text="partial")))
    stop = json.loads(input())
    assert stop["request"]["subtype"] == "interrupt"
    emit(type="control_response",response=dict(request_id=stop["request_id"],subtype="success",response=dict(still_queued=[])))
    frame("result", user_message_uuid=uid, user_message_uuids=[uid], subtype="error_during_execution",is_error=True,terminal_reason="aborted_streaming")
else:
    answer = "Claude resumed" if resume else "Claude first"
    if "--effort" in args:
        answer += " " + option("--effort")
    if text in ("ask-colors", "skip-colors"):
        tool = "AskUserQuestion"
        payload = dict(questions=[dict(header="Colors", question="Which colors?", multiSelect=True,
                                      options=[dict(label=name, description="") for name in ("Red", "Blue")])])
        frame("assistant", message=dict(model=model, id=tool, content=[dict(type="tool_use", name=tool, id=tool, input=payload)]))
        emit(type="control_request", request_id="colors", request=dict(subtype="can_use_tool", tool_name=tool,
             tool_use_id=tool, input=payload))
        response = json.loads(input())["response"]
        assert response["request_id"] == "colors" and response["subtype"] == "success"
        if text == "ask-colors":
            assert response["response"] == dict(behavior="allow", updatedInput=dict(payload, answers={"Which colors?": "Red, Blue"}))
        else:
            assert response["response"]["behavior"] == "deny"
        frame("user", message=dict(content=[dict(type="tool_result", tool_use_id=tool, is_error=text=="skip-colors", content="answered")]))
    if text == "reuse-id":
        for path in ["a","b"]:
            frame("assistant",message=dict(model=model,id=path,content=[dict(type="tool_use",name="Read",id="item",input=dict(file_path=path))]))
            frame("user",message=dict(content=[dict(type="tool_result",tool_use_id="item",content=path)]))
    if text.endswith("read"):
        frame("assistant",message=dict(model="local/basic",id="read",content=[dict(type="tool_use",name="Read",id="item",input=dict(file_path="a.txt"))]))
        frame("user",message=dict(content=[dict(type="tool_result", tool_use_id="item", content="apple")]))
    for part in answer.split():
        frame("stream_event",api_message_id="m",event=dict(type="content_block_delta",index=0,delta=dict(type="text_delta",text=part+" ")))
    frame("assistant",message=dict(model=model,id="m",content=[dict(type="text",text=answer)]))
    frame("result", user_message_uuid=uid, user_message_uuids=[uid], subtype="success",is_error=False,
          terminal_reason="completed",stop_reason="end_turn",result=answer)
assert not sys.stdin.read()
if text in ("late-end", "updated-end"):
    finished()
if text == "unconfirmed-end":
    emit(type="system", session_id="different", subtype="task_notification", task_id="review-job", status="completed")
    frame("system", subtype="task_notification", user_message_uuid="other", task_id="review-job", status="completed")
