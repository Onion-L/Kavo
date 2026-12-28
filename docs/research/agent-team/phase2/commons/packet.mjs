import { keys, rev } from "./bench.mjs";
import { retrieve } from "./library.mjs";
import { request } from "./prompts.mjs";
import db from "./store.json";

export const scope = { project:"Kavo", revision:rev, allowed:keys };
export const packet = (actor,phase,condition) => request(actor, phase, condition,
  (ops) => retrieve(db.entries,scope,ops));
if (import.meta.main) {
  const [actor,phase,condition] = process.argv.slice(2);
  if (!["kimi","astra"].includes(actor) || !["main","late"].includes(phase) ||
      !(phase === "main" ? ["none","demand","examples","all"] : ["none","demand"]).includes(condition))
    throw Error("Expected: actor main|late condition");
  console.log(packet(actor,phase,condition).prompt);
}
