import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { harnesses } from "../../components/workspace/contracts.ts";

export function runAdapters() {
  mkdirSync("target", { recursive: true });
  const dir = mkdtempSync("target/adapter-");
  try {
    const root = JSON.stringify(process.cwd() + "/tests/");
    const entries = harnesses.map(h => {
      writeFileSync(dir + "/" + h + ".tsx",
        `import { adapters } from "../../tests/perf/Adapters"; adapters(${root}, "${h}");`);
      return `test("adapter ${h}", async () => {
        const app = await open("./${h}.tsx", { platform: "macos" });
        await app.waitFor("running", { state: "gone", timeout: 60000 });
        await app.waitFor("done", { timeout: 200 });
      }, 70000);`;
    });
    const file = dir + "/adapters.test.ts";
    writeFileSync(file, 'import { test, open } from "nsh/test";\n' + entries.join("\n"));
    const r = spawnSync("sh", ["tests/test.sh", file, "--target", "macos", "--release", "-v"], {
      encoding: "utf8", maxBuffer: 16 * 1024 * 1024, env: { ...process.env, KAVO_PERF_SEND: "1" },
    });
    if (r.error) throw r.error;
    const log = r.stdout + "\n" + r.stderr;
    if (r.status !== 0 || !/Local CLI starts: Codex [1-9]\d*, OpenCode [1-9]\d*, Claude [1-9]\d*, agents [1-9]\d*/.test(log) ||
      !/^Unexpected CLI launches: 0$/m.test(log)) throw new Error(log);
    return log;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
