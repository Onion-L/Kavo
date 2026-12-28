import { initial } from "./protocol.mjs";
import { ids,packs,table } from "./packs.mjs";

// Follow-up only. Each member sees 8 full suites and 4 declarations.
// The other member sees the omitted suites. Swap the two masks in the repeat.
export function partial(mask) {
  if (![0,1].includes(mask)) throw Error("unknown mask");
  const visible = table(ids,id=>{
    const [op,tests] = packs[id];
    return ids.indexOf(id)%3===mask ? [op,tests.length] : [op,tests.length,tests];
  });
  const parts = initial("cases").split("\n");
  parts[6] = "Packages [operation, test count, tests [arguments,expected] when available]. Where tests are omitted your peer can see them. "+JSON.stringify(visible);
  return parts.join("\n");
}
