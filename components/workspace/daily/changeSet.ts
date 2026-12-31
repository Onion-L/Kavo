import type { Daily } from "../daily";
import type { TreeItem } from "nsh/base";
import type { ReviewComment } from "../contracts";

export function workspaceHint(base?: string) {
  const range = base ? "从与 " + base + " 的共同祖先对比到工作区，含未提交修改" : "查看工作区的未提交净变更";
  return range + "。包含未跟踪文件，其中只统计不超过 1 MiB 的普通文本行数。";
}

export function patchCounts(patch: string) {
  let added = 0, deleted = 0, old = 0, next = 0;
  for (const match of patch.matchAll(/^(?:@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@|[+-])/gm)) {
    if (match[0] === "+") added++;
    else if (match[0] === "-") deleted++;
    else {
      old += Number(match[1] ?? 1);
      next += Number(match[2] ?? 1);
    }
  }
  return { added: Math.max(0, added - 1), deleted: Math.max(0, deleted - 1), old, next };
}

export function changeRows(data: Awaited<ReturnType<Daily["changes"]>>, target: string) {
  const workspace = target === "workspace";
  return [false, true].flatMap((staged) => data.files.flatMap((line, i) => {
    const path = line.slice(3);
    const name = path.slice(path.lastIndexOf("/") + 1);
    const dir = path.slice(0, path.length - name.length);
    const status = line.slice(0, 2);
    const conflict = /^(DD|AU|UD|UA|DU|AA|UU)$/.test(status);
    const untracked = status === "??";
    const code = status[staged ? 0 : 1];
    if (code === " " || (staged && (conflict || untracked))) return [];
    const source: ReviewComment["source"] = workspace || target.startsWith("refs/") ? "branch"
      : target ? "commit" : staged ? "index" : "worktree";
    const label = workspace ? (data.base ? data.base + " → 工作区" : "未提交净变更") + (untracked ? " · 未跟踪" : "")
      : target ? source === "branch" ? "分支对比 · " + refName(target) : "提交 · " + target.slice(0, 8)
      : conflict ? "冲突 · 对比 ours" : staged ? "已暂存" : untracked ? "未跟踪" : "未暂存";
    const patch = (staged ? data.index : data.work)?.[i] ?? "";
    const original = staged || target ? data.originals?.[i] ?? "" : "";
    const id = (staged ? "staged-" : workspace && untracked ? "untracked-" : "change-") + path;
    return [{ id, name, dir, path, original, staged, source, label, patch, counts: patchCounts(patch),
      status: conflict ? "U" : untracked ? "A" : code, revision: data.revision ?? "" }];
  }));
}

export type Change = ReturnType<typeof changeRows>[number];

export function refName(target: string) {
  return target.replace(/^refs\/(heads|remotes)\//, "");
}

export function changeTree(rows: Change[]) {
  const roots: TreeItem[] = [];
  const dirs = new Map<string, TreeItem[]>();
  const groups = new Set(rows.map((f) => f.label)).size > 1;
  for (const file of rows) {
    let items = roots;
    let prefix = "";
    const parts = file.dir.split("/").filter(Boolean);
    if (groups) parts.unshift(file.label);
    for (const label of parts) {
      prefix += label + "/";
      if (!dirs.has(prefix)) {
        const children: TreeItem[] = [];
        dirs.set(prefix, children);
        items.push({ id: prefix, label, expandable: true, children });
      }
      items = dirs.get(prefix)!;
    }
    items.push({ id: file.id, label: file.name });
  }
  return { roots, expanded: [...dirs.keys()] };
}

export function combine(rows: Change[]) {
  let old = 0, next = 0;
  const patches: string[] = [];
  const files = rows.flatMap((row) => {
    const start = row.patch.indexOf("\n@@ ");
    if (start < 0 || row.patch.indexOf("\ndiff --git ", start) >= 0) return [];
    const key = patches.length + "/" + row.name.replace(/[\s"\\]/g, "_");
    const from = row.status === "A" ? "/dev/null" : "a/" + key;
    const to = row.status === "D" ? "/dev/null" : "b/" + key;
    patches.push("diff --git a/" + key + " b/" + key + "\n--- " + from + "\n+++ " + to + row.patch.slice(start));
    const offset = { old, new: next };
    old += row.counts.old;
    next += row.counts.next;
    return [{ ...row, key, offset }];
  });
  return { files, patch: patches.join("") };
}

export type Collection = ReturnType<typeof combine>;
