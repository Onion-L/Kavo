export default function kavo(pi) {
  pi.on("tool_call", async (event, ctx) => {
    const { toolName, toolCallId, input } = event;
    const builtin = pi.getAllTools().some(({ name, sourceInfo }) =>
      name === toolName && sourceInfo?.source === "builtin" &&
      [`builtin:${name}`, `<builtin:${name}>`].includes(sourceInfo.path));
    const denied = { block: true, reason: "Kavo declined this tool call." };
    if (!builtin) return denied;
    if (["read", "find", "grep", "ls"].includes(toolName)) return;
    if (!["bash", "edit", "write"].includes(toolName)) return denied;
    const request = JSON.stringify({ toolName, toolCallId, input, cwd: ctx.cwd });
    if (request.length > 131072 || !await ctx.ui.confirm("Kavo", request, { signal: ctx.signal })) return denied;
  });
  pi.on("session_start", (_, ctx) => ctx.ui.setStatus("kavo-gate", "ready"));
}
