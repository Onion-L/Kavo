import { readFileSync } from "node:fs";

function bytes(value) {
  const match = /^(\d+(?:\.\d+)?)([KMG]?)$/.exec(value);
  if (!match) throw new Error("Unexpected vmmap size");
  return Number(match[1]) * 1024 ** ["", "K", "M", "G"].indexOf(match[2]);
}

// vmmap -wide -noCoalesce identifies the zone of each range. heap reports
// all blocks in address order, including non-objects and other malloc zones.
export function pages(vm, heap) {
  const zone = vm.match(/^DefaultMallocZone_\S+ .+$/m);
  const count = heap.match(/^All zones: (\d+) nodes malloced/m);
  const ranges = [];
  let dirty = 0, empty = 0, live = 0;
  for (const line of vm.split("\n")) {
    const row = /^Malloc Small( \(empty\))?\s+([\da-f]+)-([\da-f]+)\s+\[([^\]]+)\].*DefaultMallocZone_/.exec(line);
    if (!row) continue;
    const [, vacant, start, end, sizes] = row;
    const [, , used, swap] = sizes.trim().split(/\s+/);
    if (vacant) empty += bytes(used) + bytes(swap);
    else {
      dirty += bytes(used) + bytes(swap);
      ranges.push([parseInt(start, 16), parseInt(end, 16)]);
    }
  }
  if (!zone || !count || !ranges.length) throw new Error("Missing default zone or heap totals");
  ranges.sort((a, b) => a[0] - b[0]);
  let index = 0, seen = 0, previous = -1;
  for (const block of heap.matchAll(/^0x([\da-f]+): .* \((\d+) bytes?\)/gm)) {
    const address = parseInt(block[1], 16);
    if (address <= previous) throw new Error("Unordered heap addresses");
    previous = address;
    seen++;
    while (index < ranges.length && ranges[index][1] <= address) index++;
    if (index < ranges.length && address >= ranges[index][0]) live += Number(block[2]);
  }
  if (seen !== Number(count[1]) || !live) throw new Error("Incomplete heap address listing");
  return [bytes(zone[0].split(/\s+/)[7]), dirty, live, dirty - live, empty];
}

if (import.meta.main) {
  const [vm, heap] = process.argv.slice(2).map(file => readFileSync(file, "utf8"));
  console.log(pages(vm, heap).map(value => (value / 1e6).toFixed(3)).join(" | ") + " |");
}
