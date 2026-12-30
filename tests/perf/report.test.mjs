import { expect, test } from "bun:test";
import { delta, reference, summarize } from "./run.mjs";
import { desktopReport, sends } from "./native.mjs";
import { desktopResults } from "./score.mjs";
import { pages } from "./pages.mjs";
import { storageRows } from "./storage.mjs";

test("require each storage operation and independent write counts after warmup", () => {
  const samples = ids => ids.flatMap(id => Array.from({ length: 23 }, (_, i) =>
    "KAVO_PERF " + id + " " + (i < 3 ? 999 : (i - 2) * (id.endsWith("Bytes") ? 4096 : 1)))).join("\n");
  const text = samples(["raw", "load", "page", "save", "grow", "draft", "saveBytes", "growBytes", "draftBytes"]);
  expect(storageRows("long", text)).toEqual([
    ["raw", 10, 19, 20, 0], ["load", 10, 19, 20, 0], ["page", 10, 19, 20, 0],
    ["save", 10, 19, 20, 40960], ["grow", 10, 19, 20, 40960], ["draft", 10, 19, 20, 40960],
  ]);
  expect(() => storageRows("long", text.replace("growBytes", "saveBytes"))).toThrow();
  expect(() => storageRows("1000", text)).toThrow();
  for (const id of ["stream10", "stream10000"]) {
    const operations = ["start", "live", "verify", "bound", "possible", "first", "stream", "settle"];
    const fields = operations.flatMap(op => ["verify", "live"].includes(op) ? [op] : [op, op + "Bytes"]);
    expect(storageRows(id, samples(fields))).toEqual(
      operations.map(op => [op, 10, 19, 20, ["verify", "live"].includes(op) ? 0 : 40960]));
    for (const field of fields)
      expect(() => storageRows(id, samples(fields.filter(f => f !== field)))).toThrow();
  }
  expect(() => storageRows("concurrent", samples(["reader1", "writer", "writerBytes"]))).toThrow();
});

test("separate empty ranges and match only default small allocations", () => {
  const vm = `Malloc Small 5000-6000 [ 4K 4K 3K 1K] rw- DefaultMallocZone_0x1
Malloc Small (empty) 3000-4000 [ 4K 4K 0K 2K] rw- DefaultMallocZone_0x1
Malloc Small 1000-2000 [ 4K 4K 4K 0K] rw- DefaultMallocZone_0x1
Malloc Small 2000-3000 [ 4K 4K 4K 0K] rw- QuartzCore_0x2
DefaultMallocZone_0x1 1M 1M 1M 0K 9 8K 1.5M 5% 10`;
  const heap = `All zones: 4 nodes malloced
0x1000: non-object (128 bytes)
0x2000: Other (32 bytes)
0x5100: View (64 bytes)
0x6000: Other (48 bytes)`;
  expect(pages(vm, heap)).toEqual([1572864, 8192, 192, 8000, 2048]);
  expect(() => pages(vm, heap.replace("4 nodes", "5 nodes"))).toThrow();
  expect(() => pages(vm, heap.replace("0x6000", "0x5000"))).toThrow();
  expect(() => pages("", heap)).toThrow();
});

test("discard warmups before sorting and reject incomplete samples", () => {
  const lines = Array.from({ length: 23 }, (_, i) => "KAVO_PERF load1 " + (23 - i));
  lines[0] = "test store::load ... " + lines[0];
  lines.push("KAVO_PERF load10 100", "error KAVO_PERF load1 999");
  expect(summarize(lines, "load1")).toEqual([10, 19, 20]);
  expect(() => summarize(lines.slice(1), "load1")).toThrow();
  for (const invalid of ["NaN", "0", "-16.667"]) {
    lines[12] = "KAVO_PERF load1 " + invalid;
    expect(() => summarize(lines, "load1")).toThrow();
  }
});

test("reuse a comparison table and reject ambiguous or invalid baselines", () => {
  const row = "| filter | 搜索 | 2.000 | 5.000 | 7.000 | +5% | -3% |";
  const [p50, p95] = reference(row, "filter");
  expect(delta(3, p50)).toBe("+50.0%");
  expect(delta(4, p95)).toBe("-20.0%");
  expect(() => reference(row, "search")).toThrow();
  const legacy = row.replace("filter", "save200");
  expect(reference(legacy, "draft200")).toEqual([2, 5]);
  expect(() => reference(legacy + "\n" + row.replace("filter", "draft1"), "draft200")).toThrow();
  expect(() => reference(row + "\n" + row, "filter")).toThrow();
  expect(() => reference(row.replace("2.000", "0"), "filter")).toThrow();
});

test("pair peer and adapter spans by turn without double-counting external work", () => {
  const stages = ["new", ...Array(23).fill("next"), "first", "end", "first", "end", "first", "end"];
  const log = stages.map(stage => ` info js KAVO_SEND ${stage} 2 4 5 6 3\nKAVO_PEER ${stage} 7000000 13000000`).join("\n");
  const [row] = sends(log);
  expect(row).toMatchObject({ first: 11, local: 5, external: 13, mixed: 2, total: 20 });
  expect(() => sends(log.replace("KAVO_PEER new", "KAVO_PEER end"))).toThrow();
  expect(() => sends(log.replace("13000000", "16000000"))).toThrow();
  expect(() => sends(log.slice(log.indexOf("\n")))).toThrow();
});

test("keep idle, switch and rolling scroll readings separate", () => {
  let ms = 0, log = "";
  function phase(name, seconds) {
    log += ` info js KAVO_PHASE ${name} ${ms}\n`;
    ms += seconds * 1000;
  }
  const sample = (mb, max, items = 0, nodes = 305) =>
    ` info nsh::fps fps 72/120 frame 1.00/0.50/2.10/${max} gap 8.33/8/8/9 over 0% tick 1 items ${items} engine 2% cpu 3% gpu 0% mem ${mb} MB heap 2.2 MB objects 7478 nodes ${nodes}\n`;
  for (let i = 0; i <= 3; i++) {
    if (i) {
      phase("switch" + i, 5);
      log += sample(90, 20, 120, 1000).repeat(4) + sample(85, 20, 180, 1500);
    }
    phase("idle" + i, 60);
    log += sample(70, 20).repeat(54) + sample(60, 20).repeat(5) + sample(62, 20);
  }
  for (let i = 1; i <= 3; i++) {
    phase("scroll" + i, 30);
    log += sample(100, 20).repeat(3) + sample(100, 4).repeat(27);
    phase("stop" + i, 1);
    log += "KAVO_STEPS 85\n";
  }
  const { memory, scroll } = desktopReport(log);
  const result = desktopResults(log + "KAVO_TIME click 8\n".repeat(150));
  expect(result.rounds[1]).toMatchObject({ heap: 2.2, heapGrowth: 0, nodes: 0, growth: 0 });
  expect(memory[1]).toEqual([1, 90, 60, 3, 3, 2.1, 120, 2.2, 305]);
  expect(desktopReport(log.replace("mem 70 MB heap 2.2 MB", "mem 95 MB heap -")).memory[0][1]).toBe(95);
  expect(() => desktopReport(log.replaceAll("nodes 305", "nodes -"))).toThrow();
  expect(scroll[2]).toEqual([3, 30, 85, 120, 27, 72, 2.1, 2.1, 4, 0]);
  expect(() => desktopReport(log.replaceAll("KAVO_STEPS", "missing"))).toThrow();
  expect(() => desktopReport(log.replace("idle2", "missing"))).toThrow();
});
