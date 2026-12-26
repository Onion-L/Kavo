import { computed, keymap, Scroll, signal, View } from "nsh";
import { Button, Popover } from "nsh/base";
import { Tooltip } from "../../ui";
import { Action, Icon, Label, muted, row, t, tones } from "../controls";
import type { ModelOption } from "../contracts";
import type { Chat, Daily } from "../daily";
import { menuCursor, ranked } from "../menu";
import { Body, Find, NoResults, Pill } from "../overlays";

type Props = {
  app: Daily;
  chat: Chat;
  compact: boolean;
  height: number;
  active: boolean;
  loading: boolean;
  change: (open: boolean) => void;
  focus: () => void;
  retry: () => void;
};

const recent = new WeakMap<Chat, Map<string, string>>();

function lastEffort(c: Chat, model: ModelOption) {
  if (!model.efforts.length) return "";
  let value = model.id === c.codex.selected() ? c.codex.effort() : recent.get(c)?.get(model.id);
  if (value === undefined) {
    for (const m of c.messages().slice().reverse()) {
      if (m.kind === "user" && m.requested?.model === model.id) {
        value = m.requested.effort;
        break;
      }
    }
  }
  return value && model.efforts.some((e) => e.id === value) ? value : model.defaultEffort;
}

function Catalog(p: Props) {
  const { app, chat } = p;
  const { codex } = chat;
  const search = signal("");
  const favoritesOnly = signal(false);
  const model = signal(""),
    effort = signal<string>();
  const options = () => (p.loading ? [] : codex.options());
  const current = computed(() => options().find((o) => o.id === (model() || codex.selected())));
  const level = computed(() => {
    const choice = current();
    if (!choice) return "";
    const value = effort();
    return value && choice.efforts.some((e) => e.id === value) ? value : lastEffort(chat, choice);
  });
  const levels = () => current()?.efforts ?? [];
  const favorite = (id: string) => app.favorites().includes(id);
  const matches = computed(() =>
    ranked(
      options().filter((o) => !favoritesOnly() || favorite(o.id)),
      search(),
      (o) => o.name + "\n" + o.id,
    ),
  );
  const inLevels = signal(false);
  const showLevels = () => levels().length > 0 && (!p.compact || inLevels());
  const showModels = () => !p.compact || !showLevels();
  const models = menuCursor(
    () => p.active && !inLevels(),
    () => matches().length,
    () =>
      Math.max(
        0,
        matches().findIndex((o) => o.id === current()?.id),
      ),
    (i) => select(matches()[i]),
    true,
    36,
  );
  const efforts = menuCursor(
    () => p.active && inLevels(),
    () => levels().length,
    () =>
      Math.max(
        0,
        levels().findIndex((e) => e.id === level()),
      ),
    (i) => effort.set(levels()[i].id),
    false,
    34,
  );
  function refresh() {
    inLevels.set(false);
    model.set("");
    effort.set(undefined);
    p.retry();
  }
  function select(o: ModelOption) {
    if (!options().includes(o)) return;
    model.set(o.id);
    effort.set(undefined);
    inLevels.set(o.efforts.length > 0);
    efforts.reset("");
  }
  function toggle(id: string) {
    app.favorites.update((list) =>
      list.includes(id) ? list.filter((v) => v !== id) : [...list, id],
    );
    if (favoritesOnly()) models.reset(search());
  }
  function close() {
    p.change(false);
    p.focus();
  }
  function apply() {
    const selected = current();
    if (!selected || !options().includes(selected) || app.chat() !== chat) return;
    const next = level();
    app.apply(chat, selected.id, next);
    if (chat.modelError()) return;
    const saved = recent.get(chat) ?? new Map<string, string>();
    saved.set(selected.id, next);
    recent.set(chat, saved);
    close();
  }
  keymap.bind("mod+enter", apply, { when: "always", overFocused: true });
  keymap.bind("mod+f", () => inLevels.set(false), { when: "always" });
  keymap.bind("escape", close, { when: "always", overFocused: true });
  return (
    <>
      <View class="flex-row flex-1 min-h-0">
        <If when={showModels()}>
          <View class="w-[52px] py-2 gap-1 items-center border-r border-[#FFFFFF12] bg-[#1C1D20]">
            <Action
              label="Codex"
              icon="codex"
              size={34}
              glyphSize={19}
              selected={!favoritesOnly()}
              onPress={() => {
                favoritesOnly.set(false);
                inLevels.set(false);
                models.reset(search());
              }}
            />
            <Button
              class={row + " size-[34px] justify-center"}
              testID="favorite-filter"
              tooltip={<Tooltip>{t("Favorites")}</Tooltip>}
              selected={favoritesOnly()}
              selectedStyle={{ backgroundColor: "#FFFFFF14" }}
              onPress={() => {
                favoritesOnly.update((v) => !v);
                inLevels.set(false);
                models.reset(search());
              }}
            >
              <Icon name="pin" color={favoritesOnly() ? "#7ADBC3" : muted} />
            </Button>
          </View>
          <View class="flex-1 min-w-0">
            <View class="h-[44px] flex-row items-center border-b border-[#FFFFFF12] pr-2">
              <View class="flex-1">
                <Find
                  id="model-search"
                  placeholder="Search models…"
                  value={search()}
                  set={(v) => {
                    inLevels.set(false);
                    search.set(v);
                    models.reset(v);
                  }}
                  submit={models.submit}
                />
              </View>
              <Action
                icon="refresh"
                label="Refresh Codex models"
                disabled={p.loading}
                onPress={refresh}
              />
            </View>
            <Scroll ref={models.ref} class="flex-1">
              <View class="p-1.5">
                <If when={p.loading}>
                  <View class="p-2">
                    <Body>Loading models…</Body>
                  </View>
                </If>
                <If when={chat.modelError() && !p.loading}>
                  <View class="p-2 gap-2">
                    <Body color={tones().error}>{chat.modelError()}</Body>
                    <View class="self-start">
                      <Pill id="model-retry" icon="refresh" label="Retry" onPress={refresh} />
                    </View>
                  </View>
                </If>
                <If when={!p.loading}>
                  <Each of={matches()}>
                    {(o, i) => (
                      <View class="flex-row h-9 items-center">
                        <Button
                          testID={"model-" + o().id}
                          class={row + " flex-1 h-[34px] px-2 gap-2 border"}
                          style={{
                            borderColor:
                              !inLevels() && models.active() === i() ? "#67978D" : "#00000000",
                          }}
                          tooltip={<Tooltip>{o().id}</Tooltip>}
                          selected={o().id === current()?.id}
                          selectedStyle={{ backgroundColor: "#FFFFFF0E" }}
                          onPress={() => select(o())}
                        >
                          <Label
                            literal
                            middle
                            flex
                            color={o().id === current()?.id ? "#7ADBC3" : "#E9EAEC"}
                          >
                            {o().name}
                          </Label>
                          <If when={o().id === current()?.id}>
                            <Icon name="check" color="#7ADBC3" size={15} />
                          </If>
                        </Button>
                        <Button
                          testID={"favorite-" + o().id}
                          tooltip={
                            <Tooltip>{t(favorite(o().id) ? "Unfavorite" : "Favorite")}</Tooltip>
                          }
                          class={row + " size-7 justify-center"}
                          selected={favorite(o().id)}
                          onPress={() => toggle(o().id)}
                        >
                          <Icon
                            name="pin"
                            size={14}
                            color={favorite(o().id) ? "#7ADBC3" : "#8B9097"}
                          />
                        </Button>
                      </View>
                    )}
                  </Each>
                  <If when={!matches().length && !chat.modelError()}>
                    <NoResults>No models found</NoResults>
                  </If>
                </If>
              </View>
            </Scroll>
          </View>
        </If>
        <If when={showLevels()}>
          <View
            class="border-l border-[#FFFFFF12] bg-[#1F2023]"
            style={{ width: p.compact ? "100%" : 198 }}
          >
            <View class="h-[44px] px-3 flex-row items-center gap-2">
              <If when={p.compact}>
                <Action label="Back" icon="back" onPress={() => inLevels.set(false)} />
              </If>
              <Label weight={500} literal middle flex>
                {current()?.name}
              </Label>
              <Label size={12} color={muted}>
                Reasoning
              </Label>
            </View>
            <Scroll class="flex-1" ref={efforts.ref}>
              <View class="px-1.5 pb-3">
                <Each of={levels()}>
                  {(e, i) => (
                    <Button
                      class={row + " h-[34px] px-2 border gap-1"}
                      testID={"effort-" + e().id}
                      selected={level() === e().id}
                      selectedStyle={{ backgroundColor: "#FFFFFF0E" }}
                      style={{
                        borderColor:
                          inLevels() && efforts.active() === i() ? "#67978D" : "#00000000",
                      }}
                      onPress={() => {
                        inLevels.set(true);
                        effort.set(e().id);
                        efforts.active.set(i());
                      }}
                    >
                      <Label flex literal color={level() === e().id ? "#7ADBC3" : "#E9EAEC"}>
                        {e().id}
                      </Label>
                      <If when={e().id === current()?.defaultEffort}>
                        <Label size={11} color={muted}>
                          Default
                        </Label>
                      </If>
                      <If when={level() === e().id}>
                        <Icon name="check" size={15} color="#7ADBC3" />
                      </If>
                    </Button>
                  )}
                </Each>
                <View class="pt-3 px-2">
                  <Body>{levels().find((e) => e.id === level())?.description ?? ""}</Body>
                </View>
              </View>
            </Scroll>
          </View>
        </If>
      </View>
      <View class="h-12 flex-row items-center px-2.5 gap-2 border-t border-[#FFFFFF12]">
        <Label flex middle literal size={12} color={muted}>
          {[t("Next turn"), current()?.name, level()].filter(Boolean).join(" · ")}
        </Label>
        <Pill id="model-cancel" label="Cancel" onPress={close} />
        <Pill
          id="model-apply"
          label="Apply"
          primary
          disabled={!current() || p.loading}
          onPress={apply}
        />
      </View>
    </>
  );
}

export function ModelPicker(p: Props) {
  const { codex } = p.chat;
  const label = () =>
    codex.options().find((o) => o.id === codex.selected())?.name ||
    codex.selected() ||
    t(p.loading ? "Loading models…" : "Model");
  return (
    <Popover
      open={p.active}
      placement="top"
      align="end"
      offset={8}
      margin={12}
      onOpenChange={(e) => {
        p.change(e.open);
        if (e.open && !p.loading && !codex.options().length && !p.chat.modelError()) p.retry();
        if (!e.open && e.reason !== "pressOutside") p.focus();
      }}
      popupStyle={{
        width: p.compact ? 394 : 564,
        height: Math.min(368, Math.floor(p.height / 2) - 24),
      }}
      popupClass="rounded-[15px] border border-[#FFFFFF1A] shadow-xl overflow-hidden bg-[#222326]"
      trigger={
        <View
          class={row + " h-8 px-2 gap-1.5 shrink"}
          testID="model-picker"
          accessibilityLabel={t("Model")}
          tooltip={
            <Tooltip>{["Codex", label(), codex.effort()].filter(Boolean).join(" · ")}</Tooltip>
          }
        >
          <Icon name="codex" color="#D4D7DB" size={17} />
          <View class="shrink">
            <Label weight={500} literal middle>
              {label()}
            </Label>
          </View>
          <If when={codex.effort()}>
            <Label literal color="#B3B7BD">
              {codex.effort()}
            </Label>
          </If>
          <Icon name="down" size={13} />
        </View>
      }
    >
      <If when={p.active}>
        <Catalog {...p} />
      </If>
    </Popover>
  );
}
