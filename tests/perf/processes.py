import base64
import ctypes
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import select
import shutil
import signal
import subprocess as sp
import sys
import tempfile
import time

lib = ctypes.CDLL("/usr/lib/libproc.dylib")
timebase = (ctypes.c_uint32 * 2)()
if ctypes.CDLL(None).mach_timebase_info(ctypes.byref(timebase)) or not all(timebase):
    raise RuntimeError("Missing Mach timebase")


def usage(pid):
    data = (ctypes.c_uint64 * 12)()
    if lib.proc_pid_rusage(pid, 0, ctypes.byref(data)) != 0:
        return None
    cpu_ns = (data[2] + data[3]) * timebase[0] // timebase[1]
    return [data[9] / 1e6, data[5], cpu_ns]


def energy(observer, pid, db):
    def read():
        sample = usage(int(pid))
        if not sample:
            raise RuntimeError("Packaged client exited")
        return time.monotonic(), sample[2], sample[1], sample[0]

    args = [observer, pid, db]
    idle = sp.check_output([*args, "0", "60", "idle", "100"], text=True)
    print("KAVO_IDLE", float(idle.split("|")[0]), flush=True)
    count = 50
    for index in range(1, 4):
        samples = []
        previous = read()
        with sp.Popen([*args, str(count), "60", "switch", "100"], stdout=sp.DEVNULL) as driver:
            try:
                while driver.poll() is None:
                    time.sleep(1)
                    current = read()
                    samples.append([current[0] - previous[0], current[1] - previous[1],
                                    current[2] - previous[2], current[3]])
                    previous = current
            finally:
                if driver.poll() is None:
                    driver.terminate()
            if driver.returncode:
                raise RuntimeError("Packaged switch verification failed")
        print("KAVO_ENERGY", json.dumps([index, count, samples]), flush=True)


def children(pid):
    rows = [line.split(None, 2) for line in sp.check_output(
        ["ps", "-A", "-o", "pid=,ppid=,comm="], text=True).splitlines()]
    found = {pid: ""}
    for _ in range(8):
        previous = len(found)
        found.update({int(p): name for p, parent, name in rows if int(parent) in found})
        if len(found) == previous:
            break
    return found


def watch(args):
    child = sp.Popen(args)
    seen = set()
    while child.poll() is None:
        for pid, name in children(child.pid).items():
            if name.endswith("/nsh-app-kavo-native-macos-host"):
                sample = usage(pid)
                if sample:
                    seen.add(pid)
                    print("KAVO_HOST", round(time.time() * 1000), pid, *sample[:2], flush=True)
        time.sleep(.25)
    time.sleep(.5)
    if not seen or any(usage(p) for p in seen):
        sys.exit("Missing host or host still alive")
    sys.exit(child.returncode)


commands = {
    "codex": ["codex", "app-server", "--listen", "stdio://"],
    "opencode": ["opencode", "serve", "--pure", "--hostname", "127.0.0.1", "--port", "0"],
    "claude": ["claude", "-p", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
               "--include-partial-messages", "--replay-user-messages", "--safe-mode", "--restricted",
               "--strict-mcp-config", "--disable-slash-commands", "--permission-mode", "dontAsk",
               "--tools", "Read,Glob,Grep,TodoWrite,AskUserQuestion", "--permission-prompts", "host",
               "--permission-prompt-tool", "stdio", "--no-session-persistence"],
    "glm": ["glm-acp-agent"],
    "kimi": ["kimi", "acp"],
    "antigravity": ["agy", "acp", "--disable-telemetry", "--include-default-customizations=false"],
    "grok": [str(Path.home() / ".local/share/kavo/grok-build/kavo-grok.mjs"), "agent", "--no-leader", "stdio"],
    "grokCli": ["grok", "agent", "--no-leader", "stdio"],
    "pi": ["pi", "--mode", "rpc", "--offline", "--no-approve", "--no-extensions", "--no-mcp",
           "--no-skills", "--no-prompt-templates", "--no-themes", "--tools", "read,grep,find,ls", "--no-session"],
}


def request(name):
    if name == "claude":
        return dict(type="control_request", request_id="init", request=dict(subtype="initialize"))
    if name == "pi":
        return dict(id="init", type="get_state")
    client = dict(name="kavo", version="1.0.0")
    if name == "codex":
        return dict(id=1, method="initialize", params=dict(clientInfo=client, capabilities=dict(experimentalApi=True)))
    return dict(jsonrpc="2.0", id=1, method="initialize", params=dict(protocolVersion=1,
                clientInfo=client, clientCapabilities=dict(elicitation=dict(form={}))))


def response(name, msg):
    if name == "claude":
        if msg.get("type") != "control_response":
            return None
        result = msg["response"]
        return "ok" if result.get("request_id") == "init" and result["subtype"] == "success" else "rejected"
    if name == "pi":
        if msg.get("id") != "init":
            return None
        return "ok" if msg.get("success") and msg.get("command") == "get_state" else "rejected"
    if msg.get("id") != 1:
        return None
    if "error" in msg:
        return "auth" if msg["error"].get("code") == -32000 else "rejected"
    result = msg.get("result", {})
    if name == "codex":
        return "ok" if result.get("userAgent") else "invalid"
    return "ok" if result.get("protocolVersion") == 1 and isinstance(result.get("agentCapabilities"), dict) else "invalid"


def handshake(proc, name, deadline, password):
    if name == "opencode":
        if not select.select([proc.stdout], [], [], max(0, deadline - time.monotonic()))[0]:
            return "timeout"
        ready = re.fullmatch(rb"opencode server listening on http://127\.0\.0\.1:(\d+)", proc.stdout.readline(4096).strip())
        if not ready:
            return "invalid"
        client = http.client.HTTPConnection("127.0.0.1", int(ready[1]), timeout=3)
        try:
            auth = base64.b64encode(("opencode:" + password).encode()).decode()
            client.request("GET", "/global/health", headers={"Authorization": "Basic " + auth})
            result = client.getresponse()
            return "ok" if result.status == 200 and json.load(result).get("healthy") is True else "invalid"
        except (OSError, http.client.HTTPException):
            return "exit"
        finally:
            client.close()
    proc.stdin.write(json.dumps(request(name)).encode() + b"\n")
    proc.stdin.flush()
    pending = b""
    while time.monotonic() < deadline:
        if not select.select([proc.stdout], [], [], max(0, deadline - time.monotonic()))[0]:
            break
        chunk = os.read(proc.stdout.fileno(), 65536)
        if not chunk:
            return "exit"
        pending += chunk
        if len(pending) > 1048576:
            return "invalid"
        while b"\n" in pending:
            line, pending = pending.split(b"\n", 1)
            result = response(name, json.loads(line))
            if result:
                return result
    return "timeout"


def version(name, argv, env, home):
    try:
        if name == "grok":
            pkg = Path(argv[3]).parent / "node_modules/@cursor/sdk/package.json"
            text = json.loads(pkg.read_text())["version"]
        elif name == "glm":
            pkg = Path(argv[3]).resolve().parent.parent / "package.json"
            text = json.loads(pkg.read_text())["version"]
        else:
            check = sp.run([*argv[:4], "--version"], env=env, cwd=home, stdin=sp.DEVNULL, stdout=sp.PIPE,
                           stderr=sp.DEVNULL, timeout=4, text=True)
            text = check.stdout if check.returncode == 0 else ""
        release = re.search(r"\b(\d+\.\d+\.\d+)\b", text)
        return release[1] if release else None
    except (sp.TimeoutExpired, OSError, KeyError, ValueError):
        return None


def probe(name, command, home, seconds):
    binary = shutil.which(command[0])
    if not binary:
        return dict(status="missing")
    env = dict(PATH=os.environ["PATH"], HOME=home, TMPDIR=home, LANG="en_US.UTF-8", XDG_DATA_HOME=home+"/data",
               XDG_CONFIG_HOME=home+"/config", XDG_CACHE_HOME=home+"/cache", CODEX_HOME=home,
               CLAUDE_CONFIG_DIR=home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1", DISABLE_AUTOUPDATER="1",
               OPENCODE_DISABLE_AUTOUPDATE="true", OPENCODE_DISABLE_PROJECT_CONFIG="true",
               OPENCODE_DISABLE_DEFAULT_PLUGINS="true", OPENCODE_DISABLE_MODELS_FETCH="true")
    if name == "kimi":
        Path(home, ".kimi-code").mkdir()
    policy = '(version 1)(allow default)(deny network*)(deny file-write* (subpath ' + json.dumps(str(Path.home())) + '))'
    if name == "opencode":
        env["OPENCODE_SERVER_PASSWORD"] = secrets.token_urlsafe(24)
        policy += '(allow network-bind network-inbound (local ip "localhost:*"))(allow network-outbound (remote ip "localhost:*"))'
    argv = ["/usr/bin/sandbox-exec", "-p", policy, binary, *command[1:]]
    start = time.monotonic()
    p = sp.Popen(argv, cwd=home, env=env, stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL, start_new_session=True)
    result = {}
    try:
        result["status"] = handshake(p, name, start + 12, env.get("OPENCODE_SERVER_PASSWORD"))
        if result["status"] == "ok":
            result["ms"] = (time.monotonic() - start) * 1000
            ready = time.monotonic()
            memory = []
            for second in sorted(set([1, seconds])):
                time.sleep(max(0, ready + second - time.monotonic()))
                samples = [usage(pid) for pid in children(p.pid)]
                if samples[0] is None or p.poll() is not None:
                    result["status"] = "exit"
                    break
                memory.append(sum(s[0] for s in samples if s))
            result["memory"] = memory
    except (ValueError, KeyError, AttributeError, TypeError, BrokenPipeError):
        result["status"] = "invalid"
    finally:
        try:
            p.stdin.close()
        except BrokenPipeError:
            pass
        if name == "opencode" and p.poll() is None:
            p.terminate()
        try:
            p.wait(timeout=2)
        except sp.TimeoutExpired:
            result["forced"] = True
        try:
            os.killpg(p.pid, signal.SIGTERM)
            time.sleep(.25)
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        p.wait(timeout=3)
        p.stdout.close()
        time.sleep(.1)
        try:
            os.killpg(p.pid, 0)
            raise RuntimeError("CLI process group still alive")
        except ProcessLookupError:
            pass
    result["version"] = version(name, argv, env, home)
    return result


if __name__ == "__main__":
    if sys.argv[1] == "energy":
        sys.exit(energy(*sys.argv[2:]))
    if sys.argv[1] == "watch":
        watch(sys.argv[2:])
    if sys.argv[1] != "real":
        sys.exit("expected energy, watch or real")
    for name, command in commands.items():
        with tempfile.TemporaryDirectory(prefix="kavo-cli-") as home:
            print(json.dumps([name, probe(name, command, home, 1 if "--quick" in sys.argv else 10)]), flush=True)
