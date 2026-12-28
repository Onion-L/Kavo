import { cleanup, computed, effect, Image, linkedSignal, Overlay, Scroll, signal, Text, View, type ImageAsset, type JSX, type ViewRef } from "nsh";
import { Button, Input } from "nsh/base";
import { currentWindow } from "nsh/desktop";
import zed from "../../../assets/editors/zed.png";
import cursor from "../../../assets/editors/cursor.png";
import vscode from "../../../assets/editors/vscode.png";
import finder from "../../../assets/editors/finder.png";
import { Tooltip } from "../../ui";
import { displayText } from "../themeBridge";
import { Action, font, hover, Icon, Label, muted, tc, tones, type Glyph } from "../controls";
import { isStandalone, type Chat, type Daily } from "../daily";
import { Body, field, Find, NoResults, Pill } from "../overlays";
import { agentsOf, agentStates, type Agent } from "./agents";
import { conversationColumn, conversationGutter, titleBarHeight } from "./layout";
import type { ProjectScript } from "./preferences";

const editors: Record<string, { name: string; logo: ImageAsset }> = {
  zed: { name: "Zed", logo: zed },
  cursor: { name: "Cursor", logo: cursor },
  vscode: { name: "VS Code", logo: vscode },
  finder: { name: "访达", logo: finder },
};
const gap = 12;
const cardWidth = 280;
const space = gap + cardWidth + 32;

export function workspacePanel(app: Daily) {
  const size = signal({ width: 0, height: 0 });
  const hidden = new WeakSet<Chat>();
  const inline = computed(() => size().width >= space + 31 + 640 && size().height >= 160 + 2 * gap);
  const open = linkedSignal(() => {
    const chat = app.chat();
    return !!chat && inline() && !hidden.has(chat);
  });
  function toggle() {
    const chat = app.chat();
    if (!chat) return;
    if (inline() && open()) hidden.add(chat);
    else if (!open()) hidden.delete(chat);
    open.update((v) => !v);
  }
  return { size, inline, open, toggle, anchor: undefined as ViewRef | undefined };
}

type Panel = ReturnType<typeof workspacePanel>;
type CardProps = {
  app: Daily;
  panel: Panel;
  height: number;
  showChanges: () => void;
  onSwitch: (branch: string) => void;
};

export function WorkspaceCanvas(p: CardProps & { children: JSX.Element }) {
  const { panel, app } = p;
  // Preserve centering until the card needs some of the conversation's right gutter.
  const inset = computed(() => {
    if (!panel.inline() || !panel.open()) return 0;
    const width = app.device.values().chatWidth;
    const padding = conversationColumn(p.height, width).paddingHorizontal;
    const gutter = conversationGutter(panel.size().width, p.height, width);
    return Math.max(0, Math.min(space - padding, 2 * (space - gutter)));
  });
  return (
    <View class="flex-1 min-h-0" onLayout={({ bounds }) => panel.size.set(bounds.size)}>
      <View class="flex-1 min-h-0" style={{ marginRight: inset() }}>{p.children}</View>
      <Each of={panel.open() && app.chat() ? [app.chat()!] : []}>
        {(chat) => (
          <WorkspaceCard app={app} panel={panel} chat={chat()} height={p.height}
            showChanges={p.showChanges} onSwitch={p.onSwitch} />
        )}
      </Each>
    </View>
  );
}

const item = "flex-row items-center h-8 gap-2.5 px-2.5 ";
const text = "#D0D0D0";
const branchLimit = 50;

// Tooltips stay on one line. The conversation keeps the full report.
const brief = (value: string) => {
  const chars = Array.from(value.trim().split("\n")[0]);
  return chars.length > 40 ? chars.slice(0, 40).join("") + "…" : chars.join("");
};
const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

function Section(p: { title?: string; first?: boolean; children: JSX.Element }) {
  return (
    <View class="px-2 pt-2 pb-2" style={{ borderTopWidth: p.first ? 0 : 1, borderColor: tc("#FFFFFF12") }}>
      <If when={p.title}>
        <View class="h-7 px-2.5 justify-center">
          <Label size={12} color={muted}>{p.title}</Label>
        </View>
      </If>
      {p.children}
    </View>
  );
}

function Row(p: {
  id?: string;
  icon?: Glyph;
  editor?: string;
  label: string;
  literal?: boolean;
  hint?: string;
  expanded?: boolean;
  selected?: boolean;
  disabled?: boolean;
  flex?: boolean;
  children?: JSX.Element;
  onPress?: () => void;
}) {
  const content = () => (
    <>
      <If when={p.editor}>
        {(id) => (
          <Image src={editors[id()].logo} testID={"editor-logo-" + id()}
            style={{ width: 20, height: 20, marginHorizontal: -2, flexShrink: 0, objectFit: "contain", pointerEvents: "none" }} />
        )}
      </If>
      <If when={p.icon}>{(icon) => <Icon name={icon()} />}</If>
      <View class="flex-1 min-w-0">
        <Label literal={p.literal} middle={p.literal} color={tc(text)} weight={500}>{p.label}</Label>
      </View>
      {p.children}
      <If when={p.selected}>
        <Icon name="check" size={14} color={tc(text)} />
      </If>
      <If when={p.expanded !== undefined}>
        <Icon name={p.expanded ? "down" : "right"} size={14} />
      </If>
    </>
  );
  const tooltip = () => p.hint ? <Tooltip>{p.hint}</Tooltip> : undefined;
  return (
    <If when={p.onPress} else={
      <View class={item} testID={p.id} tooltip={tooltip()}>{content()}</View>
    }>
      <Button
        testID={p.id}
        accessibilityLabel={p.label}
        class={item + hover + " disabled:opacity-40 " + (p.flex ? "flex-1 min-w-0" : "")}
        tooltip={tooltip()}
        expanded={p.expanded}
        selected={p.selected}
        disabled={p.disabled}
        onPress={() => p.onPress?.()}
      >
        {content()}
      </Button>
    </If>
  );
}

function Count(p: { children: string; color: string }) {
  return <Text style={{ fontFamily: font.mono, fontSize: 12, color: p.color }}>{p.children}</Text>;
}

function ScriptForm(p: { save: (script: ProjectScript) => void; cancel: () => void }) {
  const name = signal(""), command = signal("");
  const valid = () => !!name().trim() && !!command().trim();
  function save() {
    if (valid()) p.save({ name: name().trim(), command: command().trim() });
  }
  return (
    <View class="gap-1.5 px-1 py-1.5" testID="script-form">
      <Input testID="script-name" accessibilityLabel="脚本名称" placeholder="名称，如 开发服务" autoFocus
        class={field + " border border-line"} value={name()}
        onChange={(e) => name.set(e.value)} onSubmit={save} />
      <Input testID="script-command" accessibilityLabel="脚本命令" placeholder="命令，如 bun run dev"
        class={field + " border border-line"} value={command()}
        onChange={(e) => command.set(e.value)} onSubmit={save} />
      <View class="flex-row justify-end gap-1.5">
        <Pill label="取消" onPress={p.cancel} />
        <Pill id="script-save" label="添加" primary disabled={!valid()} onPress={save} />
      </View>
    </View>
  );
}

function AgentRow(p: { agent: Agent; active: boolean }) {
  // A run that ended, or an app restart, leaves the last report behind.
  const stale = () => !p.active && (p.agent.state === "running" || p.agent.state === "pendingInit");
  return (
    <Row icon="bot" literal label={displayText(p.agent.title)} hint={brief(displayText(p.agent.message || p.agent.title))}>
      <Label size={12} color={p.agent.state === "errored" ? tones().error : p.active ? tones().running : muted}>
        {stale() ? "状态未知" : agentStates[p.agent.state]}
      </Label>
    </Row>
  );
}

function WorkspaceCard(p: CardProps & { chat: Chat }) {
  const { app, chat, panel } = p;
  const solo = isStandalone(chat.project);
  const expanded = signal<"editors" | "branches" | "script" | undefined>();
  const agentsOpen = signal(false);
  const info = signal<Awaited<ReturnType<Daily["workspace"]>>>();
  const error = signal("");
  const switching = signal(false);
  const query = signal("");
  let generation = 0;
  cleanup(() => { generation++; });

  async function load() {
    const id = ++generation;
    try {
      const next = await app.workspace(chat);
      if (id !== generation) return;
      info.set(next);
      return next;
    } catch (e) {
      if (id !== generation) return;
      info.set(undefined);
      error.set(e instanceof Error ? e.message : String(e));
    }
  }
  void load();
  cleanup(currentWindow().on("focusChange", ({ focused }) => {
    if (focused && !switching()) void load();
  }));
  let wasBusy = false;
  effect(() => {
    const busy = chat.busy();
    if (wasBusy && !busy && !solo) void load();
    wasBusy = busy;
  });
  function expand(name: "editors" | "branches" | "script") {
    expanded.update((v) => v === name ? undefined : name);
    error.set("");
    query.set("");
  }
  function close() {
    expanded.set(undefined);
    if (!panel.inline() && app.chat() === chat) panel.open.set(false);
  }

  const installed = () => (info()?.editors ?? []).filter((id) => Object.hasOwn(editors, id));
  const editor = () => {
    const saved = app.device.values().editor;
    return installed().includes(saved) ? saved : installed()[0];
  };
  async function launch(id: string) {
    error.set("");
    try {
      await app.openIn(chat, id);
      if (app.device.values().editor !== id) void app.device.update({ editor: id });
      close();
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    }
  }

  const scripts = () => app.device.values().scripts[chat.project.id] ?? [];
  function saveScripts(list: ProjectScript[]) {
    void app.device.update({ scripts: { ...app.device.values().scripts, [chat.project.id]: list } });
  }
  function run(script: ProjectScript) {
    close();
    chat.terminal.execute(script.command);
  }

  const matches = computed(() => {
    const needle = query().trim().toLowerCase();
    return (info()?.branches ?? []).filter((name) => name.toLowerCase().includes(needle));
  });
  async function choose(repository: string, branch: string) {
    if (switching() || branch === info()?.branch) return;
    const previous = info()?.branch;
    switching.set(true);
    error.set("");
    try {
      try {
        await app.switchBranch(chat, repository, branch);
      } catch (e) {
        // Git can return an error after changing HEAD. Re-read once without retrying.
        error.set(e instanceof Error ? e.message : String(e));
      }
      const actual = await load();
      if (actual && actual.branch !== previous) {
        expanded.set(undefined);
        p.onSwitch(actual.branch);
      }
    } finally {
      switching.set(false);
    }
  }

  function Content() {
    const agents = computed(() => agentsOf(chat));
    const live = (a: Agent) => chat.busy() && (a.state === "running" || a.state === "pendingInit");
    const active = () => agents().filter(live);
    const previous = () => agents().filter((a) => !live(a));
    const failed = () => previous().filter((a) => a.state === "errored").length;
    return (
      <>
        <Section first>
          <Row
            id="workspace-folder"
            icon="folder"
            label={solo ? "独立工作目录" : info()?.linked ? "Git 工作树" : "本地工作副本"}
            hint={chat.project.path}
          />
          <If when={editor()}>
            {(id) => (
              <>
                <View class="flex-row items-center">
                  <Row id="workspace-open" flex editor={id()}
                    label={"在 " + editors[id()].name + " 中打开"} onPress={() => void launch(id())} />
                  <If when={installed().length > 1}>
                    <Action label="选择其他应用" icon={expanded() === "editors" ? "down" : "right"}
                      size={32} glyphSize={14} onPress={() => expand("editors")} />
                  </If>
                </View>
                <If when={expanded() === "editors"}>
                  <View class="pl-4">
                    <Each of={installed()}>
                      {(other) => (
                        <Row id={"open-" + other()} editor={other()} label={editors[other()].name}
                          selected={other() === id()} onPress={() => void launch(other())} />
                      )}
                    </Each>
                  </View>
                </If>
              </>
            )}
          </If>
          <If when={!solo}>
            <Each of={scripts()}>
              {(script, i) => (
                <View class="flex-row items-center">
                  <Row id={"script-" + i()} flex icon="play" literal label={script().name}
                    hint={script().command} onPress={() => run(script())} />
                  <Action label={"移除脚本 " + script().name} icon="close" size={32} glyphSize={14}
                    onPress={() => saveScripts(scripts().filter((_, n) => n !== i()))} />
                </View>
              )}
            </Each>
            <If when={expanded() === "script"} else={
              <Row id="script-add" icon="plus" label="添加项目脚本" onPress={() => expand("script")} />
            }>
              <ScriptForm
                cancel={() => expanded.set(undefined)}
                save={(script) => {
                  saveScripts([...scripts(), script]);
                  expanded.set(undefined);
                }}
              />
            </If>
          </If>
        </Section>
        <If when={solo ? undefined : info()?.repository}>
          {(repository) => (
            <Section>
              <Row id="workspace-branch" icon="branch" literal label={info()?.branch || "分离的 HEAD"}
                expanded={expanded() === "branches"} onPress={() => expand("branches")} />
              <If when={expanded() === "branches"}>
                <View class="pl-4" testID="branch-list">
                  <If when={(info()?.branches.length ?? 0) > 8}>
                    <Find compact id="branch-search" placeholder="搜索分支…" value={query()} set={query.set} />
                  </If>
                  <Each of={matches().slice(0, branchLimit)}>
                    {(name) => (
                      <Row id={"branch-" + name()} icon="branch" literal label={name()} disabled={switching()}
                        selected={name() === info()?.branch} onPress={() => void choose(repository(), name())} />
                    )}
                  </Each>
                  <If when={!matches().length}>
                    <NoResults>没有匹配的分支</NoResults>
                  </If>
                  <If when={matches().length > branchLimit}>
                    <View class="px-2.5 py-1">
                      <Label size={12} color={muted}>
                        {"还有 " + (matches().length - branchLimit) + " 个分支，请搜索名称"}
                      </Label>
                    </View>
                  </If>
                </View>
              </If>
              <Row
                id="workspace-changes"
                icon="diff"
                label="更改"
                hint="右栏只列出未提交的文件"
                onPress={() => {
                  close();
                  p.showChanges();
                }}
              >
                <View class="shrink">
                  <Label literal size={12} color={muted}>{info()?.base ? "对比 " + info()?.base : "未提交"}</Label>
                </View>
                <If when={info()?.added !== undefined}>
                  <Count color={tones().added}>{"+" + grouped(info()?.added ?? 0)}</Count>
                  <Count color={tones().removed}>{"−" + grouped(info()?.removed ?? 0)}</Count>
                </If>
              </Row>
            </Section>
          )}
        </If>
        <If when={agents().length}>
          <Section title="会话关系">
            <Each of={active()} key={(a) => a.id}>
              {(agent) => <AgentRow agent={agent()} active />}
            </Each>
            <If when={previous().length}>
              <Row id="previous-agents" icon="bot" label="之前的智能体" expanded={agentsOpen()}
                onPress={() => agentsOpen.update((v) => !v)}>
                <If when={failed()}>
                  <Label size={12} color={tones().error}>{failed() + " 失败"}</Label>
                </If>
                <Label size={12} color={muted}>{String(previous().length)}</Label>
              </Row>
              <If when={agentsOpen()}>
                <View class="pl-4" testID="agent-list">
                  <Each of={previous()} key={(a) => a.id}>
                    {(agent) => <AgentRow agent={agent()} active={false} />}
                  </Each>
                </View>
              </If>
            </If>
          </Section>
        </If>
      </>
    );
  }

  const surface = "rounded-2xl border border-line bg-elevated overflow-hidden";
  function CardBody() {
    const room = () => panel.inline() ? panel.size().height - 2 * gap : p.height - titleBarHeight - gap;
    return (
      <Scroll style={{ maxHeight: Math.max(0, room() - 2) }}>
        <Content />
        <If when={error()}>
          <View class="px-4 pb-3" testID="workspace-card-error">
            <Body color={tones().error}>{displayText(error())}</Body>
          </View>
        </If>
      </Scroll>
    );
  }
  return (
    <If when={panel.inline()} else={
      <Overlay
        anchor={panel.anchor}
        placement="bottom"
        align="end"
        offset={gap}
        margin={gap}
        testID="workspace-card"
        accessibilityLabel="工作区信息"
        onPressOutside={close}
        onCancel={() => expanded() ? expanded.set(undefined) : close()}
        class={surface + " shadow-xl"}
        style={{ width: cardWidth }}
      >
        <CardBody />
      </Overlay>
    }>
      <View
        testID="workspace-card"
        accessibilityLabel="工作区信息"
        class={surface + " absolute"}
        style={{ top: gap, right: gap, width: cardWidth }}
      >
        <CardBody />
      </View>
    </If>
  );
}
