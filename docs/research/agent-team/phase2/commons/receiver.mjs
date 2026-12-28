// Deliberately no imports of donor sessions, reference functions or answer files.
import { apply, retrieve } from "./library.mjs";
import { entries } from "./store.json";

self.onmessage = ({ data: { scope, queries } }) => {
  const rules = retrieve(entries,scope,queries.map(([k]) => k),true);
  self.postMessage(queries.map(([key,...args]) =>
    Object.hasOwn(rules,key) ? { value:apply(key,rules[key],args) } : { abstain:true }));
};
