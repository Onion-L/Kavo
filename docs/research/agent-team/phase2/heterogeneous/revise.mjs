import assert from "node:assert/strict";
import { join } from "node:path";
import { score } from "./observe.mjs";

const contents = (name) => Bun.file(join(import.meta.dir, name));
const task = (await contents("task.txt").text()).trimEnd();
const instruction = "Revise the draft below. Each row's 8 calibration bits mark past changes it detected (1 = detected). Future changes are different. You may keep, edit or replace any inputs. Use the same format and budget. Return only the final JSON.";
async function feedback(name) {
  const packet = await contents(name + ".json").json();
  return JSON.stringify({ packet, calibration: score(packet, true) });
}
export async function prompt(name, mode) {
  assert(["kimi", "astra"].includes(name) && ["solo", "peer"].includes(mode));
  const base = task + "\n" + instruction + "\nYour draft: " + await feedback(name);
  if (mode === "solo") return base;
  return base + "\nOther participant's draft: " + await feedback(name === "kimi" ? "astra" : "kimi");
}
if (import.meta.main) console.log(await prompt(...process.argv.slice(2)));
