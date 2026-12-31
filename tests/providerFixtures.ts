import { expect, type App } from "nsh/test";
import { defaultCommand, type Harness } from "../components/workspace/contracts";

export async function configureProviderFixtures(app: App, providers: Harness[]) {
  await app.press("settings-Providers");
  let changed = false;
  for (const h of providers) {
    const file = h === "codex" ? "app-server.sh" : h === "opencode" ? "acp.py" : h === "claude" ? "claude.py" : "agents.py";
    const path = decodeURIComponent(new URL(file, import.meta.url).pathname);
    const input = h + "-command";
    await app.press("provider-expand-" + h);
    await app.waitFor(input);
    if (app.value(input) === path) continue;
    expect(app.value(input)).toBe(defaultCommand(h));
    await app.clear(input);
    await app.paste(input, { text: path });
    changed = true;
  }
  await app.press(changed ? "confirm" : "Close settings");
}
