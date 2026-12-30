#!/usr/bin/env python3
import json
import os
import sys

args = sys.argv[1:]
with open(os.environ["KAVO_LAUNCH_LOG"], "a") as log:
    print("agent", file=log)
if args == ["--version"]:
    print("1.1.0")
    sys.exit()
if "--mode" in args:
    name = "pi"
    assert args[:2] == ["--mode", "rpc"] and "--no-mcp" in args and "--no-extensions" in args
    assert "--no-approve" in args
    if "--no-session" in args:
        assert "read,grep,find,ls" in args
elif args == []:
    name = "glm"
elif args == ["acp"]:
    name = "kimi"
elif args == ["acp", "--disable-telemetry", "--include-default-customizations=false"]:
    name = "antigravity"
elif args in (["agent", "--no-leader", "stdio"],["agent","--no-leader","--model","local/basic","--reasoning-effort","high","stdio"]):
    name = "grok"
else:
    raise ValueError(args)

sid = "01234567-0000-4000-8000-123456789012"
resumed = "--session" in args
if resumed:
    assert args[args.index("--session") + 1] == sid
mode = "default"
model_selected = False
thinking = "off"
model = "local/basic"
models = dict(currentModelId=model, availableModels=[dict(modelId=model, name="Basic")])
if name == "grok":
    models["availableModels"][0]["_meta"] = dict(reasoningEffort="high",reasoningEfforts=[dict(value="high",default=True)])
pi_model = dict(id="basic", provider="local", name="Basic", reasoning=False, contextWindow=4096)

def send(**data):
    print(json.dumps(data), flush=True)

def update(event, **data):
    send(jsonrpc="2.0", method="session/update",
         params=dict(sessionId=sid, update=dict(sessionUpdate=event, **data)))

def config():
    available = [dict(value="local/basic", name="Basic")]
    if name == "kimi":
        available.append(dict(value="local/reason", name="Reason"))
    options = [
        dict(id="model", type="select", category="model", currentValue=model,
             options=available),
        dict(id="mode", type="select", category="mode", currentValue=mode,
             options=[dict(value=value) for value in ["default", "bypass_permissions"]])
    ]
    if model == "local/reason":
        options.append(dict(id="thinking", type="select", category="thought_level",
                            currentValue=thinking, options=[dict(value=v) for v in ("off", "on")]))
    return options

def pi(msg):
    method = msg["type"]
    def reply(**data):
        send(type="response", id=msg["id"], command=method, success=True, data=data)
    if method == "get_state":
        reply(sessionId=sid, model=pi_model, messageCount=2 if resumed else 0,
              isStreaming=False, isCompacting=False, pendingMessageCount=0)
    elif method == "get_available_models":
        assert "--no-session" in args
        reply(models=[pi_model])
    elif method == "set_model":
        assert msg["provider"] == "local" and msg["modelId"] == "basic"
        reply(**pi_model)
    elif method == "prompt":
        assert "--no-session" not in args
        if msg["message"] == "enabled":
            assert "--tools" not in args
        elif "--extension" in args:
            assert "read,grep,find,ls,bash,edit,write" in args
        else:
            assert "read,grep,find,ls" in args
        reply(disposition="started")
        if "--extension" in args:
            write = msg["message"] == "guard-write"
            tool = "write" if write else "bash"
            payload = dict(path="new-note.txt", content="test") if write else dict(command="printf demo")
            send(type="tool_execution_start", toolName=tool, toolCallId="cmd", args=payload)
            if msg["message"] == "guard-mismatch":
                payload = dict(command="printf other")
            data = dict(toolName=tool, toolCallId="cmd", input=payload, cwd=os.getcwd())
            send(type="extension_ui_request", id="ask", method="confirm", title="Kavo", message=json.dumps(data))
            answer = json.loads(next(sys.stdin))
            allowed = msg["message"] in ("guard-write", "guard-allow")
            assert answer == dict(type="extension_ui_response", id="ask", confirmed=allowed)
            send(type="tool_execution_end", toolName=tool, toolCallId="cmd", isError=not allowed, result=dict(content=[]))
            if msg["message"] == "guard-stop":
                assert json.loads(next(sys.stdin))["type"] == "abort"
                send(type="agent_settled", aborted=True)
                return
        send(type="agent_end", messages=[])
        if msg["message"] == "rejected":
            send(type="message_end", message=dict(role="assistant", stopReason="error", content=[],
                 errorMessage='402 {"error":{"message":"insufficient balance (1008)"},"request_id":"secret-detail"}'))
            send(type="agent_settled", aborted=False)
            return
        text = name + (" resumed " if resumed else " first ") + msg["message"]
        send(type="message_update", assistantMessageEvent=dict(type="text_delta", delta=name))
        send(type="message_end", message=dict(role="assistant", stopReason="stop",
             content=[dict(type="thinking", thinking="private"), dict(type="text", text=text)],
             usage=dict(input=80, output=20, totalTokens=100)))
        if msg["message"] != "cancel":
            send(type="agent_settled", aborted=False)
    elif method == "abort":
        reply()
        send(type="agent_settled", aborted=True)
    else:
        raise ValueError(method)

if "--extension" in args:
    send(type="extension_ui_request", method="setStatus", statusKey="kavo-gate", statusText="ready")

for line in sys.stdin:
    msg = json.loads(line)
    if name == "pi":
        pi(msg)
        continue
    method = msg["method"]
    params = msg["params"]
    result = {}
    if method == "initialize":
        result = dict(protocolVersion=1, agentInfo=dict(name=dict(glm="glm-acp-agent", kimi="Kimi Code CLI", antigravity="Antigravity ACP Server").get(name), version="1.21.1"),
                      agentCapabilities=dict(sessionCapabilities=dict(resume={}), promptCapabilities=dict(image=True)))
        if name == "grok":
            result["_meta"] = dict(modelState=models, agentVersion="1.0.104")
    elif method in ("session/new", "session/resume"):
        assert os.path.samefile(params["cwd"], os.getcwd()) and params["mcpServers"] == []
        resumed = method == "session/resume"
        if resumed:
            assert params["sessionId"] == sid
        result = dict(sessionId=sid)
        if name in ("glm", "kimi", "antigravity"):
            result["configOptions"] = config()
        else:
            result["models"] = models
    elif method == "session/set_config_option":
        assert params["sessionId"] == sid and name in ("kimi","antigravity")
        if params["configId"] == "model":
            model_selected = True
            model = params["value"]
        else:
            assert params["configId"] == "thinking" and model == "local/reason"
            thinking = params["value"]
        result = dict(configOptions=config())
    elif method == "session/set_model":
        assert params["sessionId"] == sid and params["modelId"] == model
    elif method == "session/prompt":
        assert params["sessionId"] == sid
        if name == "grok":
            assert "--reasoning-effort" in args
        text = params["prompt"][0]["text"]
        if name == "antigravity":
            assert model_selected
            if text == "question":
                send(jsonrpc="2.0", id=43, method="session/request_permission",
                     params=dict(sessionId=sid,toolCall=dict(toolCallId="interaction_123",title="Choose a label",status="pending",rawInput={}),
                                 options=[dict(kind="allow_once",name="A",optionId="x"),dict(kind="allow_once",name="B",optionId="y")]))
                assert json.loads(next(sys.stdin))["result"]["outcome"] == dict(outcome="selected",optionId="y")
            if text.startswith("command-"):
                update("tool_call", toolCallId="cmd", title="run_command", kind="execute", status="in_progress",
                       rawInput=dict(CommandLine="printf demo", Cwd=os.getcwd()))
                call = dict(toolCallId="cmd", title="Run command", kind="execute")
                if text == "command-mismatch":
                    call["rawInput"] = dict(command_line="printf changed", workingDir=os.getcwd())
                send(jsonrpc="2.0", id=43, method="session/request_permission",
                     params=dict(sessionId=sid, toolCall=call, options=[
                        dict(kind="allow_once",optionId="run-this-time"), dict(kind="allow_always",optionId="remember-this-command"),
                        dict(kind="reject_once",optionId="stop-this-command")]))
                answer = json.loads(next(sys.stdin))["result"]["outcome"]
                if text == "command-mismatch":
                    assert answer == dict(outcome="cancelled")
                    update("tool_call_update", toolCallId="cmd", status="failed")
                else:
                    assert answer == dict(outcome="selected", optionId="run-this-time")
                    update("tool_call_update", toolCallId="cmd", status="completed",
                           rawOutput=dict(commandLine="printf demo", workingDir=os.getcwd(), exitCode=0, combinedOutput="demo"))
        if text == "rejected":
            if name == "glm":
                message = "[error] No API key found. Set the Z_AI_API_KEY environment variable, or run `glm-acp-agent --setup` to store one."
                update("agent_message_chunk", content=dict(type="text", text=message))
                send(jsonrpc="2.0", id=msg["id"], error=dict(code=-32603, message="prompt failed"))
            else:
                message = "⚠ FAILED_PRECONDITION (code 400): User location is not supported for the API use."
                update("agent_message_chunk", messageId="step-1", content=dict(type="text", text=message))
                send(jsonrpc="2.0", id=msg["id"], result=dict(stopReason="end_turn"))
            continue
        if text.startswith("bash-") and name == "kimi":
            def block(value):
                return [dict(type="content", content=dict(type="text", text=value))]
            command = "printf demo"
            update("tool_call", toolCallId="bash", kind="execute", title="Bash", status="pending")
            update("tool_call_update", toolCallId="bash", status="in_progress",
                   content=block(json.dumps(dict(command=command))))
            detail = "printf other" if text == "bash-mismatch" else command
            call = dict(toolCallId="bash", title="Bash", content=block("Requesting approval to Running: " + detail))
            send(jsonrpc="2.0", id=42, method="session/request_permission",
                 params=dict(sessionId=sid, toolCall=call, options=[
                    dict(kind="allow_once", optionId="approve_once"), dict(kind="allow_always", optionId="approve_always"),
                    dict(kind="reject_once", optionId="reject")]))
            answer = json.loads(next(sys.stdin))["result"]["outcome"]
            if text == "bash-mismatch":
                assert answer == dict(outcome="cancelled")
                update("tool_call_update", toolCallId="bash", status="failed")
            else:
                assert answer == dict(outcome="selected", optionId="approve_once")
                update("tool_call_update", toolCallId="bash", kind="execute", rawInput=dict(command=command), status="completed")
        if text == "think" and name == "kimi":
            assert model == "local/reason" and thinking == "on"
        if text in ("approval", "blocked") and name == "glm":
            call = dict(toolCallId="cmd", title="Run", kind="execute", status="pending", locations=[],
                        rawInput=dict(command="printf demo"))
            update("tool_call", **call)
            send(jsonrpc="2.0", id=42, method="session/request_permission",
                 params=dict(sessionId=sid, toolCall=call, options=[
                    dict(kind="allow_once", optionId="allow"),dict(kind="reject_once", optionId="reject")]))
            answer = json.loads(next(sys.stdin))
            if text == "blocked":
                assert answer["result"]["outcome"] == dict(outcome="cancelled")
                update("tool_call_update", toolCallId="cmd", status="failed")
            else:
                assert answer["result"]["outcome"] == dict(outcome="selected", optionId="allow")
                update("tool_call_update", toolCallId="cmd", status="completed")
        update("agent_thought_chunk", content=dict(type="text", text="private"))
        update("agent_message_chunk", content=dict(type="text", text=name + (" resumed " if resumed else " first ") + text))
        if text == "cancel":
            assert json.loads(next(sys.stdin))["method"] == "session/cancel"
            result = dict(stopReason="cancelled")
        else:
            result = dict(stopReason="end_turn", usage=dict(inputTokens=80, outputTokens=20, totalTokens=100))
    else:
        raise ValueError(method)
    send(jsonrpc="2.0", id=msg["id"], result=result)
