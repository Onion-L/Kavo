export function protocolOutput(stdout, stderr) {
  const write = stdout.write.bind(stdout);
  stdout.write = stderr.write.bind(stderr);
  return (packet) => write(JSON.stringify({ jsonrpc: "2.0", ...packet }) + "\n");
}

export function catalog(models) {
  return models.map((model) => {
    const variants = model.variants ?? [];
    const supported = variants.filter((v) => v.params?.length);
    const choices = supported.map((v) => ({
      value: v.params.map((p) => encodeURIComponent(p.id) + "=" + encodeURIComponent(p.value)).join("&"),
      description: (v.displayName || model.displayName || model.id).replace(/[\u200b-\u200d\ufeff]/g, "").trim(),
      default: !!v.isDefault,
      params: v.params,
    }));
    if (choices.length && !choices.some((c) => c.default)) choices[0].default = true;
    return { modelId: model.id, name: model.displayName || model.id, choices };
  });
}

function toolKind(name) {
  if (/^(shell|bash|terminal|run_terminal_cmd)$/i.test(name)) return "execute";
  if (/write|delete|edit|patch/i.test(name)) return "edit";
  if (/read/i.test(name)) return "read";
  if (/grep|search|glob/i.test(name)) return "search";
  return "other";
}

export function connect({ Agent, Cursor }, args, emit, env = process.env) {
  const flag = (key) => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
  const modelId = flag("--model");
  const effort = flag("--reasoning-effort");
  const approvals = new Map();
  let agent, run, state, model;
  let sequence = 0;
  let stopping = false;
  const reject = { kind: "rejected", reason: "Kavo declined this operation." };
  const update = (payload) => emit({
    method: "session/update", params: { sessionId: agent.agentId, update: payload },
  });
  async function ask(request, { signal }) {
    if (signal.aborted || stopping || !agent) return reject;
    const id = "permit-" + ++sequence;
    const toolCall = { toolCallId: request.toolCallId || id, status: "pending" };
    if (request.kind === "shell" && request.command && request.workingDirectory) {
      toolCall.kind = "execute";
      toolCall.title = request.command;
      toolCall.rawInput = { command: request.command, cwd: request.workingDirectory };
    } else if (request.kind === "write" && request.isNewFile && request.path && typeof request.diff === "string" && request.diff.length <= 65536) {
      toolCall.kind = "edit";
      toolCall.title = request.path;
      toolCall.locations = [{ path: request.path }];
      toolCall.rawInput = { filePath: request.path, content: request.diff };
      toolCall.content = [{ type: "diff", path: request.path, oldText: null, newText: request.diff }];
    } else return reject;
    update({ sessionUpdate: "tool_call", ...toolCall });
    return new Promise((resolve) => {
      const abort = () => finish(false);
      const finish = (allowed) => {
        approvals.delete(id);
        signal.removeEventListener("abort", abort);
        resolve(allowed ? { kind: "approved" } : reject);
      };
      approvals.set(id, finish);
      signal.addEventListener("abort", abort, { once: true });
      emit({ id, method: "session/request_permission", params: {
        sessionId: agent.agentId, toolCall,
        options: [
          { kind: "allow_once", optionId: "allow_once", name: "Allow once" },
          { kind: "reject_once", optionId: "reject_once", name: "Reject" },
        ],
      } });
    });
  }

  async function initialize() {
    if (!env.CURSOR_API_KEY && !env.GROK_BUILD_API_KEY && (await Cursor.auth.status()).status !== "logged-in") {
      throw new Error("login");
    }
    const rows = catalog(await Cursor.models.list());
    const active = modelId ? rows.find((r) => r.modelId === modelId) : rows[0];
    if (!active) throw new Error("model");
    const variant = active.choices.find((c) => effort ? c.value === effort : c.default);
    if (effort && !variant) throw new Error("model");
    model = { id: active.modelId, ...(variant ? { params: variant.params } : {}) };
    state = {
      currentModelId: active.modelId,
      availableModels: rows.map(({ modelId: id, name, choices }) => ({
        modelId: id, name, _meta: {
          reasoningEffort: id === active.modelId ? variant?.value : choices.find((c) => c.default)?.value,
          reasoningEfforts: choices.map(({ value, description, default: primary }) => ({ value, description, default: primary })),
        },
      })),
    };
    return {
      protocolVersion: 1, agentInfo: { name: "Grok Build SDK", version: "1.7.0" },
      agentCapabilities: { sessionCapabilities: { resume: {} }, promptCapabilities: { image: true } },
      _meta: { modelState: state, agentVersion: "1.7.0" },
    };
  }

  async function prompt(params) {
    if (run || !agent || params.sessionId !== agent.agentId || stopping) throw new Error("session");
    const [first, ...images] = params.prompt;
    const input = { text: first.text, images: images.map(({ data, mimeType }) => ({ data, mimeType })) };
    run = await agent.send(input, { model });
    if (stopping) await run.cancel();
    let rendered = false;
    const text = (value) => {
      if (!value) return;
      rendered = true;
      update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: value } });
    };
    for await (const event of run.stream()) {
      if (event.type === "assistant") {
        for (const part of event.message.content) if (part.type === "text") text(part.text);
      } else if (event.type === "tool_call") {
        const kind = toolKind(event.name);
        const result = event.result?.status === "success" ? event.result.value : event.result;
        const shell = kind === "execute";
        const exitCode = shell && Number.isInteger(result?.exitCode) ? result.exitCode : undefined;
        const failed = event.status === "error" || event.result?.status === "error" ||
          (exitCode !== undefined && exitCode !== 0) || (shell && !!result?.signal);
        const output = shell && (typeof result?.stdout === "string" || typeof result?.stderr === "string")
          ? [result.stdout, result.stderr].filter((value) => typeof value === "string" && value).join("\n")
          : result?.output ?? result;
        const title = event.args?.command || event.args?.path || event.name;
        update({
          sessionUpdate: event.status === "running" ? "tool_call" : "tool_call_update",
          toolCallId: event.call_id, title, kind, rawInput: event.args, exitCode,
          status: failed ? "failed" : event.status === "running" ? "in_progress" : "completed",
          content: typeof output === "string" ? [{ type: "content", content: { type: "text", text: output.slice(0, 65536) } }] : [],
        });
      }
    }
    const result = await run.wait();
    if (result.status === "cancelled") return { stopReason: "cancelled" };
    if (result.status !== "finished") throw new Error("run");
    if (result.model && result.model.id !== model.id) throw new Error("model");
    if (!rendered) text(result.result);
    const u = result.usage;
    return {
      stopReason: "end_turn",
      usage: u && { inputTokens: u.inputTokens, outputTokens: u.outputTokens, totalTokens: u.totalTokens,
        cachedReadTokens: u.cacheReadTokens, cachedWriteTokens: u.cacheWriteTokens, thoughtTokens: u.reasoningTokens },
    };
  }

  async function cancel() {
    stopping = true;
    for (const finish of approvals.values()) finish(false);
    await run?.cancel();
  }

  async function handle({ id, method, params, result }) {
    try {
      if (!method) {
        const outcome = result?.outcome;
        approvals.get(id)?.(outcome?.outcome === "selected" && outcome.optionId === "allow_once");
        return;
      }
      if (method === "session/cancel") {
        if (agent && params.sessionId === agent.agentId) await cancel();
        return;
      }
      let value;
      if (method === "initialize") value = await initialize();
      else if (method === "session/new" || method === "session/resume") {
        if (!model || agent || params.cwd !== process.cwd()) throw new Error("session");
        const options = { model, mode: "agent", local: {
          cwd: params.cwd, autoReview: false, enableAgentRetries: true, settingSources: [], sandboxOptions: { enabled: true }, onToolApproval: ask,
        } };
        agent = method === "session/new" ? await Agent.create(options) : await Agent.resume(params.sessionId, options);
        if (!agent.agentId || (method === "session/resume" && agent.agentId !== params.sessionId)) throw new Error("session");
        value = { sessionId: agent.agentId, models: state };
      } else if (method === "session/prompt") value = await prompt(params);
      else throw new Error("unsupported");
      emit({ id, result: value });
    } catch (error) {
      const auth = error?.message === "login" || error?.status === 401 || error?.name === "AuthenticationError";
      emit({ id, error: { code: auth ? -32000 : -32603, message: auth ? "Grok SDK login required" :
        error?.message === "model" ? "model is unavailable" : "Grok SDK request failed" } });
    }
  }

  return {
    handle,
    async close() {
      if (run && run.status === "running") await cancel();
      await agent?.close();
    },
  };
}
