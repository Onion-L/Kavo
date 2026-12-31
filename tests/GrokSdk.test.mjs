import { expect, test } from "bun:test";
import { catalog, connect, protocolOutput } from "../tools/grok-build/bridge.mjs";

const cwd = process.cwd();
const params = [{ id: "reasoning", value: "extra/high" }];
const args = ["--model", "grok", "--reasoning-effort", "reasoning=extra%2Fhigh"];
const sessionId = "thread-one";
const model = { id: "grok", params };

function fixture(options = {}) {
  const packets = [];
  const created = [];
  const sent = [];
  const agent = {
    agentId: sessionId,
    send(input, selection) {
      sent.push({ input, selection });
      return {
        async *stream() {
          yield { type: "thinking", text: "private" };
          yield { type: "tool_call", call_id: "call", name: "shell", status: "running", args: { command: "pwd" } };
          yield { type: "tool_call", call_id: "call", name: "shell", status: "completed", args: { command: "pwd" }, result: { status: "success", value: { stdout: cwd, stderr: "warning", exitCode: options.exitCode ?? 0, signal: "" } } };
          yield { type: "assistant", message: { content: [{ type: "text", text: "reply" }] } };
        },
        wait: () => ({ model, status: options.fail ? "error" : "finished", usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 } }),
        cancel() { this.status = "cancelled"; },
      };
    },
    close() {},
  };
  const Agent = {
    create(config) { created.push(config); return agent; },
    resume(id, config) { created.push({ ...config, id }); return agent; },
  };
  const Cursor = {
    auth: { status: () => ({ status: options.loggedOut ? "logged-out" : "logged-in" }) },
    models: { list: () => [{ id: "grok", variants: [{ params, displayName: "High", isDefault: true }] }] },
  };
  const peer = connect({ Agent, Cursor }, args, (p) => packets.push(p), {});
  return { peer, packets, created, sent };
}

test("Grok catalog exposes max-context variants and the SDK default with clean names", () => {
  const rows = catalog([{
    id: "grok",
    displayName: "Grok",
    variants: [
      { params: [{ id: "context", value: "256k" }, { id: "fast", value: "false" }], displayName: "Grok Low\u200b" },
      { params: [{ id: "context", value: "500k" }, { id: "fast", value: "false" }], displayName: "Grok Max\u200b\u200b", isMaxMode: true, isDefault: true },
    ],
  }]);
  expect(rows[0].choices.map((c) => c.value)).toEqual([
    "context=256k&fast=false",
    "context=500k&fast=false",
  ]);
  expect(rows[0].choices.map((c) => c.description)).toEqual(["Grok Low", "Grok Max"]);
  expect(rows[0].choices.find((c) => c.default)?.value).toBe("context=500k&fast=false");
});

test("Grok SDK requires its own login", async () => {
  const { peer, packets, created } = fixture({ loggedOut: true });
  await peer.handle({ id: 1, method: "initialize" });
  expect(packets[0].error.code).toBe(-32000);
  expect(created).toHaveLength(0);
});

test("Grok SDK restores a local thread with the selected variant and streams tools without private thinking", async () => {
  const { peer, packets, created, sent } = fixture();
  await peer.handle({ id: 1, method: "initialize" });
  await peer.handle({ id: 2, method: "session/resume", params: { sessionId, cwd } });
  expect(created[0]).toMatchObject({ model, id: sessionId, local: { cwd, sandboxOptions: { enabled: true } } });
  const image = { data: "AA==", mimeType: "image/png" };
  await peer.handle({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ text: "hello" }, image] } });
  expect(sent).toEqual([{ input: { text: "hello", images: [image] }, selection: { model } }]);
  expect(packets.filter((p) => p.method).map((p) => p.params.update.sessionUpdate)).toEqual([
    "tool_call", "tool_call_update", "agent_message_chunk",
  ]);
  const end = packets.find((p) => p.params?.update.sessionUpdate === "tool_call_update").params.update;
  expect(end.content[0]?.content.text).toBe(cwd + "\nwarning");
  expect(end.exitCode).toBe(0);
  expect(JSON.stringify(packets)).not.toContain("private");
  expect(packets.at(-1).result.usage.totalTokens).toBe(6);
  await peer.close();
});

test("Grok SDK resolves only the selected operation and cancels pending approval", async () => {
  const { peer, created, packets } = fixture();
  await peer.handle({ id: 1, method: "initialize" });
  await peer.handle({ id: 2, method: "session/new", params: { cwd } });
  const ask = created[0].local.onToolApproval;
  const context = { signal: new AbortController().signal };
  const shell = { kind: "shell", command: "pwd", workingDirectory: cwd };
  const allow = ask(shell, context);
  await peer.handle({ id: packets.at(-1).id, result: { outcome: { outcome: "selected", optionId: "allow_once" } } });
  expect(await allow).toEqual({ kind: "approved" });
  const deny = ask({ kind: "write", isNewFile: true, path: "new.txt", diff: "hello" }, context);
  expect(packets.at(-1).params.toolCall.content[0].newText).toBe("hello");
  await peer.handle({ id: packets.at(-1).id, result: { outcome: { outcome: "selected", optionId: "allow_always" } } });
  expect((await deny).kind).toBe("rejected");
  expect((await ask({ kind: "delete", path: "test" }, context)).kind).toBe("rejected");
  const pending = ask(shell, context);
  await peer.handle({ method: "session/cancel", params: { sessionId } });
  expect((await pending).kind).toBe("rejected");
  await peer.close();
});

test("Grok SDK refuses a different resume id and reports failed runs", async () => {
  for (const id of [sessionId, "wrong"]) {
    const { peer, packets } = fixture({ fail: true });
    await peer.handle({ id: 1, method: "initialize" });
    await peer.handle({ id: 2, method: "session/resume", params: { sessionId: id, cwd } });
    if (id === sessionId) await peer.handle({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ text: "fail" }] } });
    expect(packets.at(-1).error.code).toBe(-32603);
    await peer.close();
  }
});

test("Grok SDK marks a nonzero shell exit as failed even when the SDK completed the tool call", async () => {
  const { peer, packets } = fixture({ exitCode: 2 });
  await peer.handle({ id: 1, method: "initialize" });
  await peer.handle({ id: 2, method: "session/new", params: { cwd } });
  await peer.handle({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ text: "test" }] } });
  const end = packets.find((p) => p.params?.update.sessionUpdate === "tool_call_update").params.update;
  expect(end).toMatchObject({ status: "failed", exitCode: 2 });
  await peer.close();
});

test("Grok SDK logs never enter the ACP output stream", () => {
  const packets = [];
  const logs = [];
  const stdout = { write(data) { packets.push(data); } };
  const stderr = { write(data) { logs.push(data); } };
  const emit = protocolOutput(stdout, stderr);
  stdout.write("INFO LocalCursor initialization\n");
  emit({ id: 1, result: { protocolVersion: 1 } });
  expect(packets.map((line) => JSON.parse(line))).toEqual([{ jsonrpc: "2.0", id: 1, result: { protocolVersion: 1 } }]);
  expect(logs).toEqual(["INFO LocalCursor initialization\n"]);
});
