import { signal } from "nsh";
import { expect, test } from "nsh/test";
import { trackTools } from "../../components/workspace/codex";
import type { Message } from "../../components/workspace/preview";

const realNow = performance.now.bind(performance);

export function outputSuite(samples: number, parts: number[]) {
  for (const count of parts) {
    const chunk = count === 8 ? "a".repeat(128) : "a".repeat(65536 / count);
    const expected = chunk.repeat(count);
    for (let i = 0; i < samples; i++) {
      test("stream command output in " + count + " chunks " + i, () => {
        const messages = signal<Message[]>([]);
        const tools = trackTools({ messages });
        const info = { action: "Run", target: "echo", invocation: "echo", cwd: "/perf", output: "", state: "running" };
        tools.item("shell", info);
        const group = messages()[0];
        if (group.kind !== "tools") throw new Error("Missing tool");
        const call = group.calls()[0];
        const start = realNow();
        for (let n = 0; n < count; n++) tools.output("shell", chunk);
        console.log("KAVO_PERF output" + count + " " + (realNow() - start));
        expect(call.value().output).toBe(expected);
        expect(!!call.value().truncated).toBe(false);
        if (expected.length === 65536) {
          tools.output("shell", "extra");
          expect(call.value().truncated).toBe(true);
        }
        tools.item("shell", { ...info, state: "done" });
        expect(call.value().state).toBe("done");
        expect(call.value().output).toBe(expected);
      });
    }
  }
}
