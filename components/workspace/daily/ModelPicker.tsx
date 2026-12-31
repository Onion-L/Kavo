import { cleanup, computed, effect, keymap, Overlay, Scroll, signal, View, type InputRef, type ViewRef } from "nsh";
import { Button, Tab, Tabs } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, font, Icon, Label, muted, row, t, themePalette, tones, tc, foreground } from "../controls";
import { effortBars } from "../appearanceTheme";
import { harnesses, type Harness, type ModelOption } from "../contracts";
import { harnessLabel as title } from "../handoff";
import type { Chat, Daily } from "../daily";
import { popupMotion, pressClass, pressTransition } from "../motion";
import { menuKeys, step } from "../menu";
import { Body, Pill, LiteralInput } from "../overlays";
import { contextLabel, effortDetail, effortLabel, effortValue, modelLabel, shortModelLabel } from "./modelLabels";
import { matchVariantIndex, variantDimensions, variantMap, type VariantDimension } from "./modelVariants";
import { SettingSwitch } from "./AppearanceControls";
import { destinationOf } from "./followUp";
import { composerMenuRoom } from "./layout";

type Props = {
  app: Daily;
  chat: Chat;
  anchor?: ViewRef;
  width: number;
  active: boolean;
  animate: boolean;
  loading: boolean;
  change: (open: boolean) => void;
  focus: () => void;
  configure: (h: Harness) => void;
};

const recent = new WeakMap<object, Map<string, string>>();
const shortcuts: Partial<Record<Harness, string>> = { codex: "⌥←", opencode: "⌥→", claude: "⌥C" };

const levelsOf = (model: ModelOption) => model.efforts.filter((e) => e.id !== "default");

function lastEffort(c: Chat, h: Harness, model: ModelOption) {
  const options = c.codex.models(h);
  if (!model.efforts.length) return "";
  let value = model.id === options.selected() ? options.effort() : recent.get(options)?.get(model.id);
  if (value === undefined) {
    for (let i = c.log.turns.length - 1; i >= 0; i--) {
      const turn = c.log.turns[i];
      const source = turn.consumed.handoff?.target ?? turn.consumed.harness ?? "codex";
      if (source === h && turn.request.model === model.id && turn.status !== "notSent") {
        value = turn.request.effort;
        break;
      }
    }
  }
  return value && levelsOf(model).some((e) => e.id === value) ? value : model.defaultEffort;
}

export function EffortBars(p: { level: number }) {
  return (
    <View class="flex-row items-end gap-[2px] h-3 self-center" testID="effort-bars" accessibilityElementsHidden>
      <Each of={[0, 1, 2, 3]}>
        {(bar) => (
          <View
            class="rounded-[1px] w-[2.5px]"
            style={{
              height: 4 + 2 * bar(),
              backgroundColor: bar() < p.level ? themePalette().accent : themePalette().lineStrongSolid,
            }}
          />
        )}
      </Each>
    </View>
  );
}

function Meter(p: { id: string; index: number; count: number }) {
  const active = () =>
    (p.id.includes("=") ? effortBars(effortValue(p.id)) : null) ??
    Math.round((p.index * 3) / Math.max(1, p.count - 1)) + 1;
  return (
    <View class="flex-row gap-[2px] items-end" accessibilityElementsHidden>
      <Each of={[0, 1, 2, 3]}>
        {(bar) => (
          <View
            class="rounded-[1px] w-[2.5px]"
            style={{
              height: 4 + 3 * bar(),
              backgroundColor: bar() < active() ? tc("#C7C7C7") : tc("#535353"),
            }}
          />
        )}
      </Each>
    </View>
  );
}

function normalize(text: string) {
  return text.toLowerCase().replace(/[\s._-]/g, "");
}

function Catalog(p: Props & { anchor: ViewRef }) {
  const { app, chat } = p;
  const queueKey = chat.queueChoosing();
  const entry = () => queueKey ? chat.queued().find((q) => q.key === queueKey) : undefined;
  const dest = () => entry() && destinationOf(entry()!);
  const chosen = () => dest()?.harness ?? chat.nextHarness();
  const providers = computed(() => harnesses.filter((h) => app.offersProvider(chat, h, entry())));
  const source = signal<Harness>(chosen());
  const models = () => app.providerModels(chat, source());
  const selected = () => queueKey ? (source() === chosen() ? dest()?.model : undefined) : models().selected();
  const effort = () => queueKey ? dest()?.effort : models().effort();
  const history = () => entry()?.target?.history ?? (source() !== chat.codex.harness() && app.device.values().includeHistory);
  const loading = () => models().loading() || (source() === chat.nextHarness() && p.loading);
  const locked = () => queueKey ? !entry() : source() !== chat.codex.harness() &&
    !!(chat.busy() || chat.codex.needsReview() || chat.codex.approvals().length);
  if (queueKey && !models().choices().length && !models().error()) void app.loadProvider(chat, source());
  let input!: InputRef;
  const room = composerMenuRoom(p.anchor);
  const popup = popupMotion("right", p.animate, room.ready);
  const compact = () => p.width < 548;
  const condensed = () => room.height() < 210;
  const rowHeight = () => condensed() ? 28 : 32;
  const header = () => condensed() ? 36 : 44;
  const subheader = () => condensed() ? 20 : 24;
  const gutter = () => condensed() ? 4 : 6;
  const search = signal("");
  const selection = signal({ start: 0, end: 0 });
  const composing = signal(false);
  const favoritesOnly = signal(false);
  const favorite = (id: string) => app.providerFavorites(source())().includes(id);
  const hover = signal("");
  const query = () => search().trim();
  const matches = computed(() => {
    if (loading() || locked()) return [];
    const options = models().choices();
    if (!query()) {
      if (!favoritesOnly()) return options;
      const byId = new Map(options.map((o) => [o.id, o]));
      return app.providerFavorites(source())().flatMap((id) => byId.get(id) ?? []);
    }
    const terms = query().split(/\s+/).map(normalize);
    return options.filter((o) => {
      const text = normalize(o.name + "\n" + o.id + "\n" + title(source()));
      return terms.every((term) => text.includes(term));
    });
  });

  const activeId = signal<string>();
  const candidate = computed(() => {
    const id = activeId() ?? (query() ? undefined : selected());
    return matches().find((o) => o.id === id) ?? matches()[0];
  });
  const levels = computed(() => {
    const model = candidate();
    return model ? levelsOf(model) : [];
  });
  const dims = computed(() => variantDimensions(candidate()?.efforts ?? []));
  const valueDims = computed(() => (dims() ?? []).filter((d) => d.kind !== "toggle"));
  const effortDim = computed(() => dims()?.find((d) => d.kind === "effort"));
  const toggleDims = computed(() => (dims() ?? []).filter((d) => d.kind === "toggle"));
  const reasoning = () => levels().some((e) => effortValue(e.id) !== "" && effortValue(e.id) !== "default");
  const currentVariantId = () => {
    const m = candidate();
    if (!m) return "";
    const v = m.id === selected() ? effort() : lastEffort(chat, source(), m);
    return v && levels().some((e) => e.id === v) ? v : levels()[0]?.id ?? "";
  };
  const currentParams = () => variantMap(currentVariantId());
  const effortIndex = signal(-1);
  const inLevels = () => effortIndex() >= 0;
  const modelRows = new Map<string, ViewRef>();
  const effortRows = new Map<string, ViewRef>();
  const paramRows = new Map<string, ViewRef>();
  effect(() => {
    room.height();
    const id = candidate()?.id;
    const level = dims()
      ? effortDim()?.values[effortIndex()]
      : levels()[effortIndex()]?.id ?? (id === selected() ? effort() : undefined);
    const param = !!dims();
    const frame = requestAnimationFrame(() => {
      if (id) modelRows.get(id)?.reveal({ vertical: "nearest", animated: false });
      if (level) (param ? paramRows.get(level) : effortRows.get(level))?.reveal({ vertical: "nearest", animated: false });
    });
    return () => cancelAnimationFrame(frame);
  });

  let choice = 0;
  cleanup(() => { choice++; });
  function reset() {
    choice++;
    effortIndex.set(-1);
    activeId.set(undefined);
  }
  function group(favorites: boolean) {
    favoritesOnly.set(favorites);
    search.set("");
    selection.set({ start: 0, end: 0 });
    reset();
    input.focus();
  }
  function toggle(id: string) {
    app.toggleFavorite(source(), id);
    reset();
    input.focus();
  }
  function refresh() {
    reset();
    void app.loadProvider(chat, source(), true);
    input.focus();
  }
  async function selectProvider(h: Harness) {
    if (!providers().includes(h)) return;
    source.set(h);
    group(false);
    if (locked() || models().error()) return;
    const ticket = choice;
    if (!models().choices().length || models().loading()) await app.loadProvider(chat, h);
    if (ticket !== choice || !p.active || queueKey || h === chosen() || models().error()) return;
    choose(matches().find((model) => model.id === selected()));
  }
  function choose(o: ModelOption | undefined, enterLevels = false, index?: number) {
    if (!o || loading() || app.chat() !== chat || !matches().includes(o)) return;
    const ticket = ++choice;
    if (!queueKey && source() !== chat.codex.harness() && chat.log.before()) {
      const target = source();
      void app.loadEarlier(chat, true).then((ok) => {
        if (ok && ticket === choice && p.active && source() === target) choose(o, enterLevels, index);
      });
      return;
    }
    const choices = levelsOf(o);
    const value = index === undefined ? lastEffort(chat, source(), o) : choices[index]?.id;
    if (value === undefined) return;
    const previous = selected();
    const previousEffort = effort();
    if (queueKey) {
      const item = entry();
      if (!item || !app.targetQueue(chat, item, source(), o.id, value, history())) return;
    } else {
      if (!app.apply(chat, o.id, value, source())) return;
      const saved = recent.get(models()) ?? new Map<string, string>();
      if (previous) saved.set(previous, previousEffort ?? "");
      saved.set(o.id, value);
      recent.set(models(), saved);
    }
    activeId.set(o.id);
    effortIndex.set(enterLevels && choices.length ? effortIndexFor(o, value) : -1);
    input.focus();
  }
  function effortIndexFor(o: ModelOption, value: string) {
    const all = variantDimensions(o.efforts);
    if (!all) return Math.max(0, levelsOf(o).findIndex((e) => e.id === value));
    const d = all.find((d) => d.kind === "effort");
    return d ? d.values.indexOf(variantMap(value)[d.key]) : -1;
  }
  function setParam(key: string, value: string, keepHighlight = false) {
    const m = candidate();
    if (!m) return;
    const index = matchVariantIndex(levels(), currentVariantId(), { [key]: value });
    if (index < 0) return;
    choose(m, false, index);
    if (keepHighlight) effortIndex.set(effortDim()?.values.indexOf(value) ?? -1);
  }
  function submit() {
    if (composing()) return;
    if (dims()) {
      const d = effortDim();
      const value = d?.values[effortIndex()];
      if (inLevels() && d && value !== undefined) setParam(d.key, value, true);
      else choose(candidate(), true);
      return;
    }
    choose(candidate(), true, inLevels() ? effortIndex() : undefined);
  }
  function close() {
    p.change(false);
    p.focus();
  }
  function move(delta: number) {
    if (inLevels()) {
      const count = dims() ? effortDim()?.values.length ?? 0 : levels().length;
      effortIndex.set(count ? step(effortIndex(), count, delta) : -1);
    } else {
      const index = step(matches().indexOf(candidate()), matches().length, delta);
      activeId.set(matches()[index]?.id);
    }
  }
  const keys = { when: "always", overFocused: true } as const;
  menuKeys(() => !composing(), move, { enter: submit });
  effect(() => {
    if (composing()) return;
    const bindings: Record<string, () => void> = {
      escape: close,
      "alt+left": () => selectProvider("codex"),
      "alt+right": () => selectProvider("opencode"),
      "alt+c": () => selectProvider("claude"),
      "mod+f": () => {
        effortIndex.set(-1);
        input.focus();
      },
    };
    if (inLevels()) bindings.left = () => effortIndex.set(-1);
    else if (selection().start === search().length && selection().end === search().length)
      bindings.right = submit;
    for (let i = 0; i < 9; i++) bindings["alt+" + (i + 1)] = () => choose(matches()[i]);
    return keymap.bind(bindings, keys);
  });

  const showList = () => !locked() && !loading() && (!!matches().length || !models().error());
  const rows = computed(() => {
    const choices = models().choices();
    if (choices.length >= 9) return 9;
    return Math.max(4, choices.length, ...choices.map((model) => levelsOf(model).length));
  });
  const height = () => {
    const fixed = header() + subheader() + gutter() * 2 + 2;
    const visible = Math.floor((room.height() - fixed) / rowHeight());
    return fixed + Math.min(9, rows(), visible) * rowHeight();
  };
  const paramTestID = (d: VariantDimension, value: string) =>
    d.kind === "context" ? "param-context-" + value : d.kind === "effort" ? "param-effort-" + value : "param-" + d.key + "-" + value;
  const paramValueLabel = (d: VariantDimension, value: string) =>
    d.kind === "context" ? value.toUpperCase() : effortLabel(value) || value;
  const paramFocused = (d: VariantDimension, value: string) =>
    d.kind === "effort" && effortIndex() >= 0 && effortDim()?.values[effortIndex()] === value;
  function paramSection(d: VariantDimension) {
    return (
      <View>
        <View class="flex-row items-center px-2.5" style={{ height: subheader(), marginTop: gutter() }}>
          <Label size={11.5} color={tc("#999999")} literal>{d.label}</Label>
        </View>
        <Each of={d.values}>
          {(value) => (
            <Button
              ref={(node) => { if (d.kind === "effort") paramRows.set(value(), node); }}
              class={row + " px-2 gap-1.5 rounded-[7px]"}
              testID={paramTestID(d, value())}
              selected={currentParams()[d.key] === value()}
              style={{ height: rowHeight(), backgroundColor: paramFocused(d, value()) ? tc("#FFFFFF10") : undefined }}
              onPress={() => setParam(d.key, value())}
            >
              <Label flex literal color={tc("#DDDDDD")} size={compact() ? 12 : 13}>{paramValueLabel(d, value())}</Label>
              <If when={variantMap(candidate()?.defaultEffort)[d.key] === value()}>
                <Label size={11} color={tc("#999999")}>Default</Label>
              </If>
              <If when={currentParams()[d.key] === value()}>
                <Icon name="check" size={15} color={tc("#EEEEEE")} />
              </If>
            </Button>
          )}
        </Each>
      </View>
    );
  }
  return (
    <Overlay
      anchor={p.anchor}
      placement="top"
      align="end"
      offset={6}
      margin={10}
      onPressOutside={() => p.change(false)}
      onCancel={close}
      onPosition={(e) => {
        void room.measure();
        popup.position(e);
      }}
      testID="model-catalog"
      style={[{ width: Math.min(p.width, 572), height: height() }, popup.style(), popup.start(), !p.animate && room.pending()]}
      class="flex-row rounded-[14px] border border-line-strong shadow-xl overflow-hidden bg-elevated"
    >
      <Scroll class="w-[52px] border-r border-line bg-surface">
        <Tabs
          orientation="vertical"
          accessibilityLabel="模型来源"
          class="pb-2 gap-1 items-center"
          style={{ paddingTop: (header() - 36) / 2 }}
          indicatorClass="inset-x-2 rounded-[9px] bg-hover"
        >
          <Tab
            testID="favorite-filter"
            accessibilityLabel={t("Favorites")}
            tooltip={<Tooltip>{t("Favorites")}</Tooltip>}
            class={row + " size-9 justify-center rounded-[9px] focus-visible:ring-1 focus-visible:ring-focus"}
            selected={favoritesOnly()}
            onPress={() => group(true)}
          >
            <Icon name="star" color={favoritesOnly() ? "#FFFFFF" : "#BBBBBB"} size={17} />
          </Tab>
          <View class="w-[26px] h-px mb-0.5 bg-hover" />
          <Each of={providers()} key={(h) => h}>
            {(h) => (
              <Tab
                testID={h() + "-filter"}
                accessibilityLabel={title(h())}
                tooltip={<Tooltip>{title(h()) + (shortcuts[h()] ? "  " + shortcuts[h()] : "")}</Tooltip>}
                class={row + " size-9 justify-center rounded-[9px] focus-visible:ring-1 focus-visible:ring-focus"}
                selected={!favoritesOnly() && source() === h()}
                onPress={() => selectProvider(h())}
              >
                <If when={chosen() === h()}>
                  <View class="absolute left-[-8px] w-0.5 h-[14px] rounded-sm bg-brand" />
                </If>
                <Icon name={h()} size={20} />
              </Tab>
            )}
          </Each>
        </Tabs>
      </Scroll>
      <View class="flex-1 min-w-0">
        <View
          class="flex-row items-center border-b border-line gap-2 pl-3 pr-2"
          style={{ height: header() }}
        >
          <Icon name="search" size={16} />
          <LiteralInput
            autoFocus
            ref={(node) => (input = node)}
            testID="model-search"
            accessibilityLabel={t("Search all models")}
            placeholder={t("Search all models")}
            submitBehavior="submit"
            class="flex-1 h-8"
            style={{
              fontFamily: font.regular,
              fontSize: 13.5,
              color: foreground("#EEEEEE"),
              placeholderColor: foreground("#929292"),
            }}
            value={search()}
            onChange={(e) => {
              search.set(e.value);
              reset();
            }}
            onSelectionChange={selection.set}
            onCompositionChange={(e) => composing.set(e.composing)}
            onSubmit={submit}
          />
          <Action
            icon="refresh"
            label={"Refresh " + title(source()) + " models"}
            glyphSize={14}
            disabled={loading() || locked()}
            onPress={refresh}
          />
          <If when={!compact()}>
            <View class="border border-line rounded px-1 py-px">
              <Label color={muted} size={11}>esc</Label>
            </View>
          </If>
        </View>
        <If when={showList()}>
          <View class="flex-row items-center px-[14px]" style={{ height: subheader(), marginTop: gutter() }}>
            <Label flex size={11.5} color={tc("#999999")}>
              {queueKey ? "仅此条 · " + title(source()) : query() ? "Search results" : favoritesOnly() ? "My favorites" : title(source())}
            </Label>
            <If when={!!queueKey && !!selected()}>
              <Button testID="queue-history" class="px-2 rounded-md hover:bg-hover"
                accessibilityLabel="切换执行端时交接摘要" selected={history()}
                onPress={() => {
                  const item = entry();
                  if (item && selected()) app.targetQueue(chat, item, source(), selected()!, effort() ?? "", !history());
                }}>
                <Label size={11.5} color={tones().muted}>{history() ? "✓ 切换时交接摘要" : "切换时不带摘要"}</Label>
              </Button>
            </If>
            <Label size={11.5} color={tc("#999999")}>{matches().length}</Label>
          </View>
        </If>
        <Scroll class="flex-1" style={{ marginBottom: gutter() }}>
          <View class="px-1.5">
            <If when={locked()}>
              <View class="p-2 gap-2">
                <Body>{chat.codex.needsReview() ? "请先核对上轮结果" : "本轮结束后可交接"}</Body>
              </View>
            </If>
            <If when={loading() && !locked()}>
              <View class="p-2">
                <Body>Loading models…</Body>
              </View>
            </If>
            <If when={!locked() && models().error() && !loading()}>
              <View class="p-2 gap-2">
                <Body color={tones().error}>{models().error()}</Body>
                <View class="flex-row gap-2">
                  <Pill id="provider-settings" icon="settings" label="设置" onPress={() => {
                    p.change(false);
                    p.configure(source());
                  }} />
                  <Pill id="model-retry" icon="refresh" label="Retry" onPress={refresh} />
                </View>
              </View>
            </If>
            <If when={showList()}>
              <Each of={matches()}>
                {(o, i) => (
                  <View
                    ref={(node) => modelRows.set(o().id, node)}
                    class="flex-row items-center rounded-[7px] hover:bg-hover"
                    style={{
                      height: rowHeight(),
                      backgroundColor: o() === candidate() ? tc("#FFFFFF10") : undefined,
                    }}
                    onMouseEnter={() => hover.set(o().id)}
                    onMouseLeave={() => hover.set("")}
                  >
                    <Button
                      testID={"model-" + o().id}
                      class="flex-row items-center h-full flex-1 pl-2 pr-1 gap-[7px]"
                      tooltip={<Tooltip>{o().id}</Tooltip>}
                      selected={o().id === selected()}
                      onPress={() => choose(o())}
                    >
                      <If when={!!query() || favoritesOnly()}>
                        <Icon name={source()} size={15} />
                      </If>
                      <Label literal middle flex color={o() === candidate() ? "#FFFFFF" : "#D2D2D2"}>
                        {modelLabel(o().id, o().name)}
                      </Label>
                      <If when={o().images && (entry() ? entry()!.draft.attachments ?? [] : chat.attachments()).some((f) => f.mime !== "text/plain")}>
                        <Label size={12} color={muted}>图片</Label>
                      </If>
                      <If when={o().id === selected()}>
                        <Icon name="check" color={tc("#EEEEEE")} size={15} />
                      </If>
                      <If when={i() < 9 && o().id !== selected()}>
                        <Label size={12} color={tc("#929292")}>{"⌥" + (i() + 1)}</Label>
                      </If>
                    </Button>
                    <Button
                      testID={"favorite-" + o().id}
                      accessibilityLabel={t(favorite(o().id) ? "Unfavorite" : "Favorite") + " " + o().name}
                      tooltip={<Tooltip>{t(favorite(o().id) ? "Unfavorite" : "Favorite")}</Tooltip>}
                      class={row + " size-7 justify-center mr-1 focus:opacity-100"}
                      style={{ opacity: favorite(o().id) || hover() === o().id ? 1 : 0 }}
                      selected={favorite(o().id)}
                      onPress={() => toggle(o().id)}
                    >
                      <Icon
                        name={favorite(o().id) ? "starred" : "star"}
                        size={13}
                        color={favorite(o().id) ? "#ECBE7F" : "#AAAAAA"}
                      />
                    </Button>
                  </View>
                )}
              </Each>
              <If when={!matches().length}>
                <View class="p-3">
                  <Body>{query() ? "No matching models" : "Star a model to add it here"}</Body>
                </View>
              </If>
            </If>
          </View>
        </Scroll>
      </View>
      <View
        class="border-l border-line bg-elevated"
        style={{ width: compact() ? 166 : 196 }}
      >
        <View class="px-[14px] justify-center border-b border-line" style={{ height: header() }}>
          <Label weight={500}>{dims() ? "参数" : reasoning() ? "Reasoning effort" : "Mode"}</Label>
        </View>
        <If when={candidate()}>
          {(model) => (
            <View
              class="justify-center px-[14px]"
              style={{ height: subheader(), marginTop: gutter() }}
              tooltip={<Tooltip>{model().id}</Tooltip>}
            >
              <Label size={11.5} color={tc("#999999")} literal middle>
                {modelLabel(model().id, model().name)}
              </Label>
            </View>
          )}
        </If>
        <If
          when={dims()}
          else={
            <Scroll class="flex-1" style={{ marginBottom: gutter() }}>
              <View class="px-1.5">
                <If when={candidate() && !levels().length}>
                  <View class="p-2">
                    <Body>This model has no adjustable reasoning effort</Body>
                  </View>
                </If>
                <Each of={levels()}>
                  {(e, i) => (
                    <Button
                      ref={(node) => effortRows.set(e().id, node)}
                      class={row + " px-2 gap-1.5"}
                      testID={"effort-" + e().id}
                      tooltip={<Tooltip>{effortDetail(e().description, effortLabel(e().id), candidate()?.name ?? "")}</Tooltip>}
                      selected={candidate()?.id === selected() && e().id === effort()}
                      style={{
                        height: rowHeight(),
                        backgroundColor: effortIndex() === i() ? tc("#FFFFFF10") : undefined,
                      }}
                      onPress={() => choose(candidate(), true, i())}
                    >
                      <Meter id={e().id} count={levels().length} index={i()} />
                      <Label flex literal color={tc("#DDDDDD")} size={compact() ? 12 : 13}>
                        {effortLabel(e().id)}
                      </Label>
                      <If when={e().id === candidate()?.defaultEffort}>
                        <Label size={11.5} color={tc("#999999")}>Default</Label>
                      </If>
                      <If when={candidate()?.id === selected() && e().id === effort()}>
                        <Icon name="check" size={15} color={tc("#EEEEEE")} />
                      </If>
                    </Button>
                  )}
                </Each>
              </View>
            </Scroll>
          }
        >
          <Scroll class="flex-1" style={{ marginBottom: gutter() }}>
            <View class="px-1.5">
              <Each of={valueDims()}>{(d) => paramSection(d())}</Each>
              <If when={toggleDims().length > 0}>
                <View>
                  <View class="flex-row items-center px-2.5" style={{ height: subheader(), marginTop: gutter() }}>
                    <Label size={11.5} color={tc("#999999")}>选项</Label>
                  </View>
                  <Each of={toggleDims()}>
                    {(d) => (
                      <View class="flex-row items-center justify-between gap-2 px-2.5" style={{ height: rowHeight() }}>
                        <Label literal size={compact() ? 12 : 13} color={tc("#DDDDDD")}>{d().label}</Label>
                        <SettingSwitch
                          label={d().label}
                          testID={"param-toggle-" + d().key}
                          value={currentParams()[d().key] === "true"}
                          onChange={(next: boolean) => setParam(d().key, String(next))}
                        />
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </View>
          </Scroll>
        </If>
      </View>
    </Overlay>
  );
}

export function ModelPicker(p: Props) {
  let trigger!: ViewRef;
  const models = () => p.chat.codex.models(p.chat.nextHarness());
  const provider = () => title(p.chat.nextHarness());
  const emptyLabel = () =>
    p.loading ? t("Loading models…") : p.chat.nextHarness() === "opencode" ? t("Choose a model") : provider();
  const label = () => shortModelLabel(models().selected(), models().selectedName()) || emptyLabel();
  const fullLabel = () => modelLabel(models().selected(), models().selectedName()) || emptyLabel();
  const summary = () =>
    [label() === provider() ? "" : provider(), label(), effortLabel(models().effort())]
      .filter(Boolean)
      .join(" · ");
  const tip = () =>
    [fullLabel() === provider() ? "" : provider(), fullLabel(), contextLabel(models().effort()), effortLabel(models().effort())]
      .filter(Boolean)
      .join(" · ");
  return (
    <>
      <Button
        ref={(node) => { trigger = node; }}
        class={row + " h-8 px-2 gap-[5px] shrink min-w-0 selected:bg-overlay " + pressClass}
        style={pressTransition}
        testID="model-picker"
        accessibilityLabel={summary()}
        tooltip={p.active ? undefined : <Tooltip>{tip() + "  ⌥M"}</Tooltip>}
        hasPopup
        expanded={p.active}
        selected={p.active}
        onPress={() => {
          const open = !p.active;
          p.change(open);
          if (!open) p.focus();
        }}
      >
        <Icon name={p.chat.nextHarness()} size={15} />
        <View class="shrink min-w-0">
          <Label size={13.5} literal middle color={tc("#FAFAFA")}>{label()}</Label>
        </View>
        <If when={effortLabel(models().effort())}>
          <Label size={13.5} color={tc("#6E6E6E")}>·</Label>
          <If
            when={p.app.device.values().effortDisplay === "bars" && effortBars(models().effort()) !== null}
            else={
              <View class="max-w-[40%] shrink">
                <Label literal size={13.5} color={tc("#A4A4A4")}>{effortLabel(models().effort())}</Label>
              </View>
            }
          >
            <EffortBars level={effortBars(models().effort())!} />
          </If>
        </If>
        <Icon name="down" size={12} color="#808080" />
      </Button>
      <If when={p.active}>
        <Catalog {...p} anchor={p.anchor ?? trigger} />
      </If>
    </>
  );
}
