import { Usage } from "./Usage";
import {
  Action,
  Choices,
  Icon,
  Label,
  ink,
  muted,
  row,
  selectionColor,
  t,
  tones,
} from "./controls";
import { computed, effect, keymap, Scroll, signal, View } from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Body, field, Find, Pill } from "./overlays";
import { noProject, type Preview, type Routine, type Session } from "./preview";

type Props = { app: Preview };
function Check(p: { checked: boolean; label: string; toggle: () => void }) {
  return (
    <Button
      accessibilityLabel={p.label}
      class="size-[15px] rounded-[4px] items-center justify-center border border-[#dedede] dark:border-[#383838] hover:border-[#777]"
      selected={p.checked}
      selectedStyle={{ backgroundColor: tones().ink }}
      onPress={p.toggle}
    >
      <If when={p.checked}>
        <Icon name="check" size={12} color={tones().ink === ink ? "#111" : "#fff"} />
      </If>
    </Button>
  );
}
function Manager(p: Props & { blocked: boolean }) {
  const app = p.app;
  const status = signal("All"),
    filter = signal(""),
    query = signal("");
  const selection = signal<Session[]>([]);
  const matches = (s: Session, group: string) =>
    group === "All" || s.archived() === (group === "Archived");
  const results = computed(() =>
    app
      .visibleSessions()
      .filter(
        (s) =>
          matches(s, status()) &&
          (filter() === "" || filter() === s.project()) &&
          s.title().toLowerCase().includes(query().trim().toLowerCase()),
      ),
  );
  const selected = computed(() => selection().filter((s) => results().includes(s)));
  const all = () => !!results().length && results().every((s) => selected().includes(s));
  const selectAll = () => selection.set(results());
  function askDelete() {
    if (selected().length) app.destroy(selected());
  }
  effect(() => {
    if (p.blocked) return;
    const escape = keymap.bind(
      "escape",
      () => {
        if (selected().length) selection.set([]);
        else app.page.set("Chat");
      },
      { when: "always", overFocused: true },
    );
    const shortcuts = keymap.bind({
      "mod+a": selectAll,
      "mod+backspace": askDelete,
      "mod+delete": askDelete,
    });
    return () => {
      escape();
      shortcuts();
    };
  });
  function toggle(s: Session) {
    selection.set(selected().includes(s) ? selected().filter((t) => t !== s) : [...selected(), s]);
  }
  function open(s: Session) {
    s.archived.set(false);
    app.select(s);
  }
  const group = (s: Session) =>
    s.age() === "1d"
      ? "Yesterday"
      : s.age().endsWith("d")
        ? "Previous 7 days"
        : s.age().endsWith("w")
          ? "Previous 30 days"
          : s.age().endsWith("mo")
            ? "Older"
            : "Today";
  return (
    <>
      <View class="flex-row items-center">
        <Label size={17} weight={500} flex>
          Chat manager
        </Label>
        <View class="bg-[#ffffff] dark:bg-[#181818] rounded-lg w-[30%] min-w-[166px]">
          <Find
            placeholder="Search sessions"
            value={query()}
            set={(value) => {
              if (value !== query()) selection.set([]);
              query.set(value);
            }}
          />
        </View>
      </View>
      <View class="flex-row items-center gap-1 flex-wrap">
        <Each of={["All", "Active", "Archived"]}>
          {(n) => (
            <Button
              class={row + " h-7 px-2 gap-1.5"}
              onPress={() => {
                status.set(n());
                selection.set([]);
              }}
              selected={status() === n()}
              selectedStyle={{ backgroundColor: selectionColor("#242424") }}
            >
              <Label color={status() === n() ? ink : muted}>{n()}</Label>
              <Label color={muted} size={11}>
                {app.visibleSessions().filter((s) => matches(s, n())).length}
              </Label>
            </Button>
          )}
        </Each>
        <View class="flex-1" />
        <Choices
          label="Manager project"
          end
          class="px-2 h-8 gap-1.5"
          options={["", ...app.projects()].map((n) => ({
            title: app.projectOption(n),
            literal: !!app.path(n),
            selected: n === filter(),
            run: () => {
              filter.set(n);
              selection.set([]);
            },
          }))}
        >
          <Icon name="folder" size={14} />
          <Label color={muted}>{app.projectOption(filter())}</Label>
          <Icon name="down" size={12} />
        </Choices>
      </View>
      <If when={selected().length}>
        <View class="flex-row gap-2 items-center flex-wrap">
          <Label flex>
            {app.chinese() ? `已选 ${selected().length} 条` : `${selected().length} selected`}
          </Label>
          <If when={selected().some((s) => !s.archived())}>
            <Pill
              label="Archive"
              onPress={() => app.archive(selected().filter((s) => !s.archived()))}
            />
          </If>
          <If when={selected().some((s) => s.archived())}>
            <Pill
              label="Unarchive"
              onPress={() => {
                selected().forEach((s) => s.archived.set(false));
                selection.set([]);
              }}
            />
          </If>
          <Pill label={app.deleteLabel(selected().length)} danger onPress={askDelete} />
          <Action icon="close" label="Clear selection" onPress={() => selection.set([])} />
        </View>
      </If>
      <View class="flex-row gap-3 items-center px-3 pb-2 border-b border-[#dedede] dark:border-[#222]">
        <Check
          label="Select all sessions"
          checked={all()}
          toggle={() => (all() ? selection.set([]) : selectAll())}
        />
        <Label flex size={12} color={muted}>
          Title
        </Label>
        <View class="w-1/5">
          <Label size={12} color={muted}>
            Project
          </Label>
        </View>
        <View class="w-[82px] items-end">
          <Label size={12} color={muted}>
            Updated
          </Label>
        </View>
      </View>
      <Scroll class="flex-1">
        <If when={!results().length}>
          <View class="items-center pt-20 gap-2">
            <Label>Nothing matches</Label>
            <Body>Try a different search or filter.</Body>
          </View>
        </If>
        <Each of={["Today", "Yesterday", "Previous 7 days", "Previous 30 days", "Older"]}>
          {(period) => (
            <If when={results().some((s) => group(s) === period())}>
              <View class="px-3 py-2">
                <Label color={muted} size={11}>
                  {period()}
                </Label>
              </View>
              <Each of={results().filter((s) => group(s) === period())}>
                {(s) => (
                  <View
                    class={row + " h-10 px-3 gap-3"}
                    style={{
                      backgroundColor: selected().includes(s())
                        ? selectionColor("#212121")
                        : undefined,
                    }}
                  >
                    <Check
                      checked={selected().includes(s())}
                      label={"Select " + s().title()}
                      toggle={() => toggle(s())}
                    />
                    <Button
                      class="flex-row flex-1 h-full items-center gap-2"
                      onPress={() => open(s())}
                    >
                      <Icon name={s().model().agent} size={13} />
                      <Label literal flex>
                        {s().title()}
                      </Label>
                      <If when={s().archived()}>
                        <Icon name="archive" size={14} />
                      </If>
                    </Button>
                    <View class="w-1/5">
                      <Label color={muted}>{app.projectName(s().project())}</Label>
                    </View>
                    <View class="w-[82px] items-end">
                      <Label color={muted} size={12}>
                        {s().age()}
                      </Label>
                    </View>
                  </View>
                )}
              </Each>
            </If>
          )}
        </Each>
      </Scroll>
    </>
  );
}
function RoutineForm(p: Props & { initial: Routine; close: () => void }) {
  const original = p.initial,
    editing = p.app.routines().includes(original);
  const available = (name: string) => p.app.previewModels().some((m) => m.name === name);
  const data = signal({ ...original, model: available(original.model) ? original.model : "" });
  function update(key: keyof Routine, value: string) {
    data.update((r) => ({ ...r, [key]: value }));
  }
  const valid = () =>
    !!(
      available(data().model) &&
      data().name.trim() &&
      data().prompt.trim() &&
      (/^([01]\d|2[0-3]):[0-5]\d$/.test(data().time) || data().interval === "Hourly")
    );
  function save() {
    if (!valid()) return;
    p.app.routines.update((list) =>
      editing ? list.map((r) => (r === original ? data() : r)) : [data(), ...list],
    );
    p.close();
  }
  keymap.bind("mod+enter", save, { when: "always" });
  keymap.bind("escape", p.close, { when: "always", overFocused: true });
  const pick = (key: "project" | "model" | "interval" | "checkout", values: string[]) => (
    <Choices
      label={"Routine " + key}
      class="h-8 bg-[#eeeeee] dark:bg-[#252525] px-2.5 gap-2"
      options={values.map((n) => ({
        title: key === "project" ? p.app.projectOption(n) : n,
        literal: key === "project" && !!p.app.path(n),
        selected: data()[key] === n,
        run: () => update(key, n),
      }))}
    >
      <Label>
        {key === "project"
          ? p.app.projectOption(data().project)
          : key === "model" && !data().model
            ? "Choose a preview model"
            : data()[key]}
      </Label>
      <Icon name="down" size={12} />
    </Choices>
  );
  return (
    <Dialog
      open
      animation="fade"
      backdropClass="bg-black/60"
      class="m-auto w-[584px] max-h-[90%] rounded-2xl border border-[#dedede] dark:border-[#303030] bg-[#fcfcfc] dark:bg-[#161616] px-5 py-4 gap-4"
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
    >
      <View class="flex-row items-center">
        <Label size={16} weight={500} flex>
          {editing ? "Edit routine" : "New routine"}
        </Label>
        <Action label="Close routine" icon="close" onPress={p.close} />
      </View>
      <Scroll class="shrink">
        <View class="gap-3">
          <Label>Name</Label>
          <Input
            autoFocus
            testID="routine-name"
            value={data().name}
            class={field}
            placeholder={t("Morning triage")}
            onChange={(e) => update("name", e.value)}
          />
          <Label>Schedule</Label>
          <View class="flex-row items-center gap-2">
            {pick("interval", ["Hourly", "Daily", "Weekdays", "Weekly"])}
            <If when={data().interval !== "Hourly"}>
              <Label color={muted}>at</Label>
              <Input
                testID="routine-time"
                class={field + " w-[80px]"}
                value={data().time}
                onChange={(e) => update("time", e.value)}
              />
            </If>
          </View>
          <Label>Prompt</Label>
          <Input
            testID="routine-prompt"
            multiline
            value={data().prompt}
            class={field + " h-28 py-2"}
            placeholder={t("What should the agent do?")}
            onChange={(e) => update("prompt", e.value)}
          />
          <View class="flex-row flex-wrap gap-2">
            {pick("project", p.app.projects())}
            {pick(
              "model",
              p.app.previewModels().map((m) => m.name),
            )}
            {pick("checkout", ["Main checkout", "New worktree"])}
          </View>
        </View>
      </Scroll>
      <View class="flex-row items-center gap-2 justify-end">
        <Label color={muted} size={12} flex>
          ⌘↩ to save
        </Label>
        <Pill label="Cancel" onPress={p.close} />
        <Pill primary disabled={!valid()} label={editing ? "Save" : "Create"} onPress={save} />
      </View>
    </Dialog>
  );
}
function Scheduled(p: Props) {
  const app = p.app;
  const routines = computed(() => app.routines().filter((r) => !app.isHidden(r.project)));
  const edit = app.routineDraft;
  function patch(r: Routine, change: Partial<Routine>) {
    app.routines.update((list) => list.map((item) => (item === r ? { ...r, ...change } : item)));
  }
  function run(r: Routine) {
    const id = app.runRoutine(r);
    if (id !== undefined) patch(r, { lastRun: id.toString() });
  }
  function create() {
    edit.set({
      name: "",
      prompt: "",
      model: app.chat().live() ? "" : app.chat().model().name,
      project: app.chat().project(),
      interval: "Daily",
      time: "09:00",
      checkout: "Main checkout",
      enabled: true,
    });
  }
  function schedule(r: Routine) {
    const project = r.project === noProject ? t("No project") : app.projectName(r.project);
    const time = r.interval === "Hourly" ? "" : (app.chinese() ? " " : " at ") + r.time;
    return project + " · " + (r.enabled ? t(r.interval) + time : t("Paused"));
  }
  return (
    <>
      <View class="flex-row gap-3 items-center">
        <View class="flex-1 gap-1">
          <View class="flex-row items-center gap-2">
            <Label size={17} weight={600}>
              Scheduled
            </Label>
            <Label size={12} color={muted}>
              Preview only · no automatic runs
            </Label>
          </View>
          <If when={routines().length > 0}>
            <Body>
              {app.chinese()
                ? routines().length + " 个定时任务"
                : routines().length + (routines().length === 1 ? " routine" : " routines")}
            </Body>
          </If>
        </View>
        <If when={routines().length > 0}>
          <Pill primary label="New routine" onPress={create} />
        </If>
      </View>
      <If when={!routines().length}>
        <View class="flex-1 items-center justify-center gap-2 pb-12">
          <Icon name="clock" color={muted} size={24} />
          <Label weight={500} size={15}>
            No routines yet
          </Label>
          <Body>Create a routine and run it manually in a new chat.</Body>
          <View class="mt-2">
            <Pill primary icon="plus" label="New routine" onPress={create} />
          </View>
        </View>
      </If>
      <If when={routines().length > 0}>
        <Scroll class="flex-1">
          <Each of={routines()}>
            {(r) => (
              <View class="flex-row gap-2 py-4 border-b border-[#dedede] dark:border-[#222] items-center">
                <Button class="flex-1 gap-1 items-start" onPress={() => edit.set(r())}>
                  <Label literal weight={500}>
                    {r().name}
                  </Label>
                  <Label literal size={12} color={muted}>
                    {schedule(r())}
                  </Label>
                </Button>
                <If when={app.active().find((s) => String(s.id) === r().lastRun)}>
                  {(s) => <Pill label="Open run" onPress={() => app.select(s())} />}
                </If>
                <Action icon="play" label="Run now" onPress={() => run(r())} />
                <Choices
                  label="Routine actions"
                  end
                  class="size-7 justify-center"
                  options={[
                    {
                      title: r().enabled ? "Pause" : "Resume",
                      icon: r().enabled ? "pause" : "play",
                      run: () => patch(r(), { enabled: !r().enabled }),
                    },
                    { title: "Edit routine", icon: "pen", run: () => edit.set(r()) },
                    {
                      title: "Delete",
                      icon: "trash",
                      run: () => {
                        const target = r();
                        app.prompt.set({
                          title: app.chinese()
                            ? "删除定时任务「" + target.name + "」？"
                            : "Delete “" + target.name + "”?",
                          danger: true,
                          action: "Delete",
                          accept: () =>
                            app.routines.update((list) => list.filter((item) => item !== target)),
                        });
                      },
                    },
                  ]}
                >
                  <Icon name="dots" />
                </Choices>
              </View>
            )}
          </Each>
        </Scroll>
      </If>
      <If when={edit()}>
        {(r) => <RoutineForm app={app} initial={r()} close={() => edit.set(null)} />}
      </If>
    </>
  );
}

export function Pages(p: Props & { blocked: boolean }) {
  return (
    <View class={p.app.page() === "Usage" ? "flex-1" : "flex-1 bg-[#fafafa] dark:bg-[#0d0d0d]"}>
      <View class="h-[38px]" desktop={{ windowDrag: true }} />
      <If
        when={p.app.page() === "Usage"}
        else={
          <View class="w-full max-w-[960px] self-center flex-1 px-6 pt-3 gap-3 pb-4">
            <If when={p.app.page() === "Chat manager"}>
              <Manager app={p.app} blocked={p.blocked} />
            </If>
            <If when={p.app.page() === "Scheduled"}>
              <Scheduled app={p.app} />
            </If>
          </View>
        }
      >
        <Usage />
      </If>
    </View>
  );
}
