import { effect, reduceMotion, resource, signal, View, type Signal, type ViewRef } from "nsh";
import { Button } from "nsh/base";
import { Tooltip } from "../../ui";
import { providerSource } from "../codex";
import { cliPermissions, defaultCommand, harnesses, type Harness } from "../contracts";
import { Action, Icon, Label, muted, row, tc, tones } from "../controls";
import type { Daily } from "../daily";
import { harnessLabel } from "../handoff";
import { motion } from "../motion";
import { Body, field, LiteralInput, Pill } from "../overlays";
import { cardBox, hairline, SettingSwitch } from "./AppearanceControls";
import { loginHint, previousRun, providerStatus } from "./providerStatus";
import { clockTime } from "./timeline";

type Props = {
  app: Daily;
  expanded: Signal<Harness | undefined>;
  searching: boolean;
  clean: boolean;
  apply: () => void;
};

export function ProviderSettings(p: Props & {
  sources: Harness[];
  commands: Record<Harness, Signal<string>>;
}) {
  const scan = resource(async () => {
    const entries = await Promise.all(harnesses.map(async (h) => {
      const command = p.app.providerCommand(h)();
      try {
        return [h, await providerSource(h, command)] as const;
      } catch {
        return [h, ""] as const;
      }
    }));
    return { paths: Object.fromEntries(entries), time: clockTime(Date.now()) };
  });
  return (
    <View class={cardBox + " px-4"}>
      <View class="flex-row items-center gap-4 pt-4 pb-3">
        <View class="flex-1 min-w-0 gap-1">
          <Label size={15} weight={600}>模型提供商</Label>
          <Body>{"新会话默认使用 " + harnessLabel(p.app.newChatHarness()) + "。开关即时生效，已有会话和草稿不变。"}</Body>
        </View>
        <View class="items-end gap-1">
          <Button testID="refresh-providers" accessibilityLabel="重新检测本机 CLI 路径"
            tooltip={<Tooltip>仅查找已应用的 CLI 路径，不启动程序</Tooltip>}
            class={row + " h-7 px-2.5 gap-1.5 border border-line-strong focus-visible:ring-1 focus-visible:ring-focus disabled:opacity-50"}
            disabled={scan.loading()} onPress={() => scan.refetch()}>
            <Icon name="refresh" size={13} />
            <Label size={12}>{scan.loading() ? "检测中…" : "检测路径"}</Label>
          </Button>
          <Label size={11} color={muted}>{scan.loading() ? "仅查找文件" : "上次检测 " + scan()?.time}</Label>
        </View>
      </View>
      <Each of={p.sources} key={(h) => h}>
        {(h) => (
          <Provider app={p.app} harness={h()} command={p.commands[h()]} path={scan()?.paths[h()]}
            expanded={p.expanded} searching={p.searching} clean={p.clean} apply={p.apply} />
        )}
      </Each>
    </View>
  );
}

function Provider(p: Props & {
  harness: Harness;
  command: Signal<string>;
  path?: string;
}) {
  const { app, harness, command } = p;
  const name = harnessLabel(harness);
  const target = app.chat;
  const models = () => {
    const c = target();
    return c && app.providerModels(c, harness);
  };
  const pinned = () => {
    const chat = target();
    return chat && app.pinnedSource(chat, harness);
  };
  const updating = signal(false);
  const updated = signal(false);
  const showModels = signal(false);
  const details = signal(false);
  const favorites = app.providerFavorites(harness);
  const catalog = () => models()?.choices() ?? [];
  const changed = () => command().trim() !== app.providerCommand(harness)();
  const loading = () => updating() || models()?.loading();
  const disabled = () => !target() || loading() || changed() || target()?.busy();
  const sdk = () => {
    const source = pinned() || command().trim();
    return harness === "grok" && (source === "kavo-grok" || source.endsWith("/kavo-grok.mjs"));
  };
  const custom = () => !!pinned() || command().trim() !== defaultCommand(harness);
  const live = () => changed() || loading() ? undefined : models()?.discovery();
  const error = () => changed() || loading() ? "" : models()?.error() ?? "";
  const summary = () => providerStatus(harness, live()?.version, !changed() && !loading() && !!catalog().length, error());
  const history = () => {
    const chat = target();
    return chat && pinned() && previousRun(chat, harness);
  };
  const canChoose = () => {
    const chat = target();
    return p.clean && enabled() && chat && !chat.busy() && !chat.command && !chat.log.turns.length &&
      !chat.log.fork && !chat.handoff() && !chat.log.bindings.length && !chat.codex.needsReview() && !chat.codex.approvals().length;
  };
  const status = () => {
    if (changed()) return "先应用 CLI 路径";
    if (loading()) return "正在更新…";
    if (models()?.stale()) return "更新失败";
    const count = models()?.choices().length;
    return count ? (updated() ? "已更新 · " : "") + count + " 个模型" : "尚未加载";
  };
  async function refresh() {
    const chat = target();
    if (!chat || disabled()) return;
    updating.set(true);
    updated.set(false);
    try {
      updated.set(!!(await app.loadProvider(chat, harness, true)));
    } finally {
      updating.set(false);
    }
  }
  const open = () => p.expanded() === harness;
  let panel: ViewRef;
  effect(() => {
    if (!open()) return;
    const animated = !p.clean && !reduceMotion();
    const frame = requestAnimationFrame(() => panel.reveal({ vertical: "nearest", animated }));
    return () => cancelAnimationFrame(frame);
  });
  const enabled = () => app.enabledProviders().includes(harness);
  const last = () => enabled() && app.enabledProviders().length === 1;
  const otherSource = () => {
    const source = pinned() || live()?.cli;
    return source && source !== p.path;
  };
  const version = () => !otherSource() && live()?.version;
  const caption = () => {
    if (changed()) return "路径待应用 · " + (command().trim() || defaultCommand(harness));
    if (p.path === undefined) return "正在查找 " + command();
    if (!p.path) return "未找到 " + command();
    return p.path;
  };
  const state = () => {
    if (!enabled()) return "新会话已停用";
    if (last()) return "至少启用一个";
    if (changed()) return "";
    if (otherSource()) return pinned() ? "会话已绑定其他路径" : "模型来自其他路径";
    if (loading()) return "正在更新…";
    if (error()) return models()?.stale() ? "更新失败" : "请重选模型";
    if (catalog().length) return (live() ? "" : "缓存 · ") + catalog().length + " 个模型";
    return "";
  };
  const dot = () => {
    if (!enabled() || changed()) return tones().waiting;
    if (!otherSource() && error()) return tones().error;
    return p.path ? tones().added : tones().muted;
  };
  return (
    <View ref={(node) => (panel = node)} class={hairline + " py-1.5"}>
      <View class="flex-row items-center gap-3 pr-1">
        <Button testID={"provider-expand-" + harness}
          tooltip={open() ? undefined : <Tooltip class="max-w-[420px]">{caption()}</Tooltip>}
          accessibilityLabel={name + " · " + [version(), caption(), state()].filter(Boolean).join(" · ")}
          expanded={open()} onPress={() => p.expanded.set(open() ? undefined : harness)}
          class={row + " flex-1 min-w-0 gap-3 px-1.5 h-[50px] focus-visible:ring-1 focus-visible:ring-focus"}>
          <View class="size-8 rounded-lg bg-hover items-center justify-center">
            <Icon name={harness} size={17} />
            <View class="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface"
              style={{ backgroundColor: dot() }} />
          </View>
          <View class="flex-1 min-w-0 gap-0.5">
            <View class="flex-row items-center gap-2">
              <Label literal size={13.5} weight={500} color={enabled() ? undefined : muted}>{name}</Label>
              <If when={version()}>
                {(v) => <Label literal flex size={11.5} color={muted}>{"v" + v()}</Label>}
              </If>
            </View>
            <View class="flex-row items-center gap-2">
              <View class="shrink min-w-0">
                <Label literal middle size={11.5} color={muted}>{caption()}</Label>
              </View>
              <If when={state()}>
                {(statusText) => <Label size={11.5} color={muted}>{"·  " + statusText()}</Label>}
              </If>
            </View>
          </View>
          <Icon name={open() ? "down" : "right"} size={14} />
        </Button>
        <SettingSwitch testID={"provider-enabled-" + harness} label={"新会话启用 " + name} value={enabled()}
          disabled={last()} onChange={(value) => app.setProviderEnabled(harness, value)} />
      </View>
      <If when={open()}>
        <View class="pl-[50px] pr-1 pt-1.5 pb-3 gap-2">
          <Body>填写绝对路径，不带参数。清空后恢复默认命令，已绑定的会话沿用原路径。</Body>
          <View class="flex-row items-center gap-3">
            <Label size={12.5} color={tc("#BDBDBD")}>CLI 路径</Label>
            <LiteralInput
              testID={harness + "-command"}
              accessibilityLabel={name + " CLI 路径"}
              class={field + " flex-1 border border-line"}
              autoFocus={!p.searching}
              selectTextOnFocus
              placeholder={defaultCommand(harness)}
              value={command()}
              onChange={(e) => command.set(e.value)}
              onSubmit={p.apply}
            />
            <If when={command() !== defaultCommand(harness)}>
              <Action label={"恢复默认 " + name + " 命令"} icon="undo" onPress={() => command.set(defaultCommand(harness))} />
            </If>
          </View>
          <If when={harness === "grok"}>
            <View class="flex-row items-center gap-2">
              <Each of={[["kavo-grok", "Grok Build SDK"], ["grok", "Grok CLI"]]}>
                {(choice) => (
                  <Button class={row + " h-7 px-2.5 border border-line selected:bg-selected selected:border-line-strong focus-visible:ring-1 focus-visible:ring-focus"}
                    selected={command() === choice()[0]} onPress={() => command.set(choice()[0])}>
                    <Label literal size={12} color={command() === choice()[0] ? undefined : muted}>{choice()[1]}</Label>
                  </Button>
                )}
              </Each>
              <View class="flex-1 min-w-0"><Body>SDK 和 CLI 需分别登录。</Body></View>
            </View>
          </If>
          <View class="flex-row items-center gap-2">
            <Label size={12.5} color={tc("#BDBDBD")}>会话模型</Label>
            <Button
              testID={harness + "-catalog"}
              accessibilityLabel={name + " 模型列表"}
              class={row + " gap-1 h-7 px-2 focus-visible:ring-1 focus-visible:ring-focus"}
              disabled={!catalog().length || changed()}
              expanded={showModels()}
              onPress={() => showModels.update((v) => !v)}
            >
              <Label size={12} color={models()?.stale() ? tones().error : muted}>{status()}</Label>
              <If when={catalog().length && !changed()}>
                <View
                  style={{
                    transform: showModels() ? "rotate(90deg)" : "none",
                    transitionProperty: reduceMotion() ? "none" : "transform",
                    transitionDuration: motion.popup,
                    transitionTimingFunction: motion.out,
                  }}
                >
                  <Icon name="right" size={12} />
                </View>
              </If>
            </Button>
            <View class="flex-1" />
            <Pill
              id={harness === "codex" ? "provider-refresh" : harness + "-refresh"}
              label={models()?.stale() ? "重新检测" : "刷新模型"}
              icon="refresh"
              disabled={disabled()}
              onPress={refresh}
            />
          </View>
          <Button
            testID={harness + "-details"}
            accessibilityLabel={name + " 版本、登录和权限"}
            class={row + " gap-1.5 h-6 focus-visible:ring-1 focus-visible:ring-focus"}
            expanded={details()}
            onPress={() => details.update((open) => !open)}
          >
            <Label flex color={muted} size={12}>{summary()}</Label>
            <Label color={tc("#BDBDBD")} size={12}>登录与权限</Label>
            <Icon name={details() ? "down" : "right"} size={12} />
          </Button>
          <If when={pinned()}>
            {(path) => <Body>{"刷新当前会话绑定的 CLI · " + path()}</Body>}
          </If>
          <If when={!pinned() && live()?.cli}>
            {(path) => <Body>{"本次检测 · " + path()}</Body>}
          </If>
          <If when={error()}>
            {(message) => <Body color={tones().error}>{message()}</Body>}
          </If>
          <If when={details()}>
            <View class={hairline + " pt-2 gap-1"}>
              <If when={history()}>
                {(text) => <Label literal middle size={12}>{text()}</Label>}
              </If>
              <Body>{sdk()
                ? "在 Kavo 项目中运行 bun run setup:grok 安装 SDK，再运行 bun run login:grok 完成浏览器登录。"
                : loginHint(harness, custom())}</Body>
              <Body>{cliPermissions(harness) ? "使用前须确认本机 CLI 权限。CLI 配置可能允许直接执行命令、修改文件和联网。"
                : harness === "pi" ? "默认只读。逐次确认会询问命令和写入，自动编辑只放行可核对的工作区文件。"
                : harness === "glm" ? "支持只读、逐次确认和完全访问。使用社区维护的 GLM Agent。"
                : harness === "claude" ? "仅支持只读和逐次确认。" : "支持只读、逐次确认、自动编辑和完全访问。"}</Body>
              <Body>刷新可能创建空白会话，不发送对话内容。发送消息才会验证模型能否回复，可能消耗额度。</Body>
            </View>
          </If>
          <If when={showModels() && !changed() && catalog().length}>
            <View class={hairline + " pt-2"}>
              <Each of={catalog()}>
                {(model) => (
                  <View class="flex-row items-center gap-1">
                    <Button
                      testID={"settings-favorite-" + harness + "-" + model().id}
                      class={row + " flex-1 h-8 px-2 gap-2"}
                      accessibilityLabel={(favorites().includes(model().id) ? "取消收藏 " : "收藏 ") + model().name}
                      selected={favorites().includes(model().id)}
                      onPress={() => app.toggleFavorite(harness, model().id)}
                    >
                      <Icon name={favorites().includes(model().id) ? "starred" : "star"} size={14} />
                      <Label literal flex>{model().name}</Label>
                      <View class="max-w-[48%]">
                        <Label literal middle color={muted} size={12}>{model().id}</Label>
                      </View>
                    </Button>
                    <If when={canChoose()}>
                      <Pill
                        id={"settings-select-" + harness + "-" + model().id}
                        label="选用"
                        disabled={disabled()}
                        onPress={() => {
                          const chat = target();
                          if (chat && canChoose() && app.apply(chat, model().id, model().defaultEffort, harness)) p.apply();
                        }}
                      />
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
