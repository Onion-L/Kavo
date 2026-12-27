import { cleanup, computed, effect, reduceMotion, signal, Text, View } from "nsh";
import { Tree, type TreeEntry, type TreeItem, type TreeRef } from "nsh/base";
import { Tooltip } from "../../ui";
import { font, hover, Icon, muted, t, tones } from "../controls";
import type { Chat, Daily } from "../daily";
import { motion } from "../motion";
import { Body } from "../overlays";

type Entries = Awaited<ReturnType<Daily["entries"]>>;
type Folder = { entries?: Entries; error?: string };

// Folder ids end in /. A second slash reserves a row that can't collide with a file.
function parent(path: string) {
  const entry = path.endsWith("/") ? path.slice(0, -1) : path;
  return entry.slice(0, entry.lastIndexOf("/") + 1);
}

function fileRow(item: TreeEntry) {
  const path = item.folder ? item.id.slice(0, -1) : item.id;
  const error = item.disabled && item.id.endsWith("//error");
  const clipped = signal(false);
  return (
    <View
      class="w-full min-w-0 h-6 flex-row items-center gap-[6px] pr-2"
      style={{ paddingLeft: 6 + Math.min(item.depth, 8) * 16 }}
      testID={item.disabled ? undefined : "file-" + path}
      tooltip={
        <Tooltip disabled={!clipped()} delay={650} class="max-w-[232px] bg-[#262626] text-[#EDEDED] shadow-lg">
          {item.disabled ? item.label : path}
        </Tooltip>
      }
    >
      <View
        class="w-[14px] group-aria-expanded:rotate-90"
        style={{
          transitionProperty: reduceMotion() ? "none" : "transform",
          transitionDuration: motion.popup,
          transitionTimingFunction: motion.out,
        }}
      >
        <If when={error}>
          <Icon name="info" size={14} color={tones().error} />
        </If>
        <If when={!item.disabled}>
          <Icon name={item.folder ? "right" : "document"} size={14} />
        </If>
      </View>
      <Text
        style={{
          flex: 1, fontFamily: font.regular, fontSize: 12,
          color: error ? tones().error : item.disabled ? muted : "#C4C4C4",
          numberOfLines: 1, textOverflow: "ellipsis-middle",
        }}
        onTextLayout={({ lines }) => clipped.set(lines[0]?.text !== item.label)}
      >
        {item.label}
      </Text>
    </View>
  );
}

export function fileTree(app: Daily, chat: Chat, open: (path: string) => void) {
  const expanded = signal<string[]>([]);
  const selected = signal<string | null>(null);
  const folders = signal(new Map<string, Folder>());

  function children(dir: string): TreeItem[] {
    const folder = folders().get(dir);
    if (!folder) return [];
    if (dir && !folder.entries?.length) {
      const label = folder.error ?? t(folder.entries ? "Empty folder" : "Loading…");
      return [{ id: dir + (folder.error ? "/error" : "/"), label, disabled: true }];
    }
    return (folder.entries ?? []).map(({ name, directory }) => {
      const id = dir + name + (directory ? "/" : "");
      return { id, label: name, expandable: directory, children: directory ? children(id) : undefined };
    });
  }
  const items = computed(() => children(""));

  function setEntries(dir: string, entries: Entries) {
    folders.update((all) => new Map(all).set(dir, { entries }));
    if (!expanded().length) return;
    const names = new Set(entries.filter((e) => e.directory).map((e) => e.name));
    for (const id of expanded()) {
      if (parent(id) !== dir) continue;
      if (names.has(id.slice(dir.length, -1))) void expand(id);
      else collapse(id);
    }
  }
  async function expand(dir: string) {
    const pending = { entries: folders().get(dir)?.entries };
    folders.update((all) => new Map(all).set(dir, pending));
    try {
      const entries = await app.entries(chat, dir.slice(0, -1));
      if (folders().get(dir) === pending) setEntries(dir, entries);
    } catch (e) {
      if (folders().get(dir) !== pending) return;
      const error = e instanceof Error ? e.message : String(e);
      folders.update((all) => new Map(all).set(dir, { error }));
    }
  }
  function collapse(dir: string) {
    folders.update((all) => new Map([...all].filter(([id]) => !id.startsWith(dir))));
    expanded.update((ids) => ids.filter((id) => !id.startsWith(dir)));
  }
  function activate(id: string) {
    if (!id.endsWith("/")) open(id);
  }
  return {
    setRoot(entries: Entries) {
      setEntries("", entries);
    },
    select(path: string) {
      selected.set(path);
      const ids = new Set(expanded());
      for (let dir = parent(path); dir; dir = parent(dir)) ids.add(dir);
      expanded.set([...ids]);
    },
    Browser() {
      let tree: TreeRef;
      cleanup(() => folders.set(new Map()));
      const path = selected();
      if (path && !path.endsWith("/")) {
        const dir = parent(path);
        let restored = false;
        effect(() => {
          if (restored || selected() !== path) return;
          const entries = folders().get(dir)?.entries;
          if (!entries?.some((e) => !e.directory && dir + e.name === path)) return;
          const frame = requestAnimationFrame(() => {
            tree.revealItem(path);
            restored = true;
          });
          return () => cancelAnimationFrame(frame);
        });
      }
      return (
        <Tree
          ref={(ref) => (tree = ref)}
          testID="inspector-content"
          accessibilityLabel={t("Files")}
          class="flex-1 min-h-0"
          listClass="px-3 pt-[7px] pb-4"
          itemClass={hover + " group h-6 selected:bg-[#FFFFFF1C] focus-visible:bg-[#FFFFFF24]"}
          items={items()}
          expanded={expanded()}
          selected={selected()}
          onSelectedChange={(e) => selected.set(e.selected)}
          onExpandedChange={(e) => expanded.set(e.expanded)}
          onExpand={(e) => void expand(e.id)}
          onCollapse={(e) => collapse(e.id)}
          onItemPress={(e) => { if (e.clicks < 2) activate(e.id); }}
          onAction={(e) => activate(e.id)}
          renderItem={fileRow}
          empty={<View class="px-2 py-2"><Body>Empty folder</Body></View>}
        />
      );
    },
  };
}
