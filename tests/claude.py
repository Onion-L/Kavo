#!/usr/bin/env python3
"""Offline Claude Code print-mode peer. Never reads a real Claude configuration."""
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
assert option("--tools") == "Read,Glob,Grep"
assert option("--permission-mode") == "dontAsk" and option("--permission-prompts") == "none"
assert option("--input-format") == option("--output-format") == "stream-json"
if Path.cwd().name == "skills-claude" and "KAVO_LAUNCH_LOG" in os.environ:
    # Check both discovery and real turns, including --resume.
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
    response=dict(current_permission_mode="dontAsk", session_state="idle", claude_code_version="2.1.358",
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
if model == "claude-sonnet-5-6" and not resume:
    prompt, image = text
    assert prompt == {"type":"text","text":"image-check"}
    assert image["type"] == "image" and image["source"]["type"] == "base64"
    assert image["source"]["media_type"] == "image/png" and image["source"]["data"].startswith("iVBOR")
    text = prompt["text"]
uid = user["uuid"]
if text.endswith("claude-ask"):
    assert "only for Codex" not in text
    assert ("final3" if resume else "echo:你好") in text
    assert "Current user request:" in text
if text == "follow-up":
    assert resume
def frame(kind, **kw):
    emit(type=kind, session_id=session, **kw)
frame("system", subtype="init", cwd=str(Path.cwd()), model="other" if text=="mismatch" else model, permissionMode="dontAsk",
      tools=["Read","Grep","Glob"], mcp_servers=[], user_message_uuids=[uid])
if text.endswith("missing-result"):
    sys.exit()
if text.endswith("wrong-turn"):
    uid = "wrong"
if text=="auth":
    frame("assistant", error="authentication_failed", message=dict(model="<synthetic>"))
    frame("result",user_message_uuid=uid,subtype="success",is_error=True,terminal_reason="api_error")
elif text.endswith("interrupt"):
    stop = json.loads(input())
    assert stop["request"]["subtype"] == "interrupt"
    emit(type="control_response",response=dict(request_id=stop["request_id"],subtype="success",response=dict(still_queued=[])))
    frame("result", user_message_uuid=uid, user_message_uuids=[uid], subtype="error_during_execution",is_error=True,terminal_reason="aborted_streaming")
else:
    answer = "Claude resumed" if resume else "Claude first"
    if "--effort" in args:
        answer += " " + option("--effort")
    if text.endswith("read"):
        frame("assistant",message=dict(model="local/basic",id="read",content=[dict(type="tool_use",name="Read",id="item",input=dict(file_path="a.txt"))]))
        frame("user",message=dict(content=[dict(type="tool_result", tool_use_id="item", content="apple")]))
    for part in answer.split():
        frame("stream_event",api_message_id="m",event=dict(type="content_block_delta",index=0,delta=dict(type="text_delta",text=part+" ")))
    frame("assistant",message=dict(model=model,id="m",content=[dict(type="text",text=answer)]))
    frame("result", user_message_uuid=uid, user_message_uuids=[uid], subtype="success",is_error=False,
          terminal_reason="completed",stop_reason="end_turn",result=answer)
assert not sys.stdin.read()
