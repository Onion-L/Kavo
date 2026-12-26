import {
  Action,
  Choices,
  Icon,
  Label,
  ink,
  muted,
  row,
  selectionColor,
  subtle,
  type Glyph,
} from "./controls";
import {
  effect,
  keymap,
  colorScheme,
  Picker,
  computed,
  signal,
  View,
  Scroll,
  type JSX,
  type KeyEvent,
  platform,
} from "nsh";
import { Button, Dialog, Input } from "nsh/base";
import { Body, field, Find, Pill } from "./overlays";
import { bindings, models, type Preview, type Tab } from "./preview";

const tabs: Record<Tab, Glyph> = {
  General: "settings",
  Providers: "key",
  Appearance: "tuning",
  Shortcuts: "keyboard",
  Skills: "grid",
  "MCP Servers": "cube",
  "Archived sessions": "archive",
};
type Props = { app: Preview };

function Section(p: { title: string; description?: string; children: JSX.Element }) {
  return (
    <View class="gap-5">
      <View class="gap-1.5">
        <Label weight={500} size={14}>
          {p.title}
        </Label>
        <If when={p.description}>
          <Body>{p.description}</Body>
        </If>
      </View>
      {p.children}
    </View>
  );
}
function Setting(p: { name: string; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-5 min-h-8">
      <View class="flex-1 gap-1">
        <Label weight={500}>{p.name}</Label>
        <If when={p.hint}>
          <Body>{p.hint}</Body>
        </If>
      </View>
      {p.children}
    </View>
  );
}
function Toggle(p: { name: string; checked: boolean; set: (v: boolean) => void }) {
  return (
    <Button
      accessibilityLabel={p.name}
      testID={"switch-" + p.name}
      selected={p.checked}
      onPress={() => p.set(!p.checked)}
      class="w-8 h-[18px] p-0.5 rounded-full hover:opacity-80"
      style={{
        backgroundColor:
          colorScheme() === "dark"
            ? p.checked
              ? "#e9e9e9"
              : "#2a2a2a"
            : p.checked
              ? "#222222"
              : "#dddddd",
      }}
    >
      <View
        class="size-[14px] rounded-full"
        style={{
          alignSelf: p.checked ? "flex-end" : "flex-start",
          backgroundColor: colorScheme() === "dark" ? (p.checked ? "#080808" : "#bdbdbd") : "#fff",
        }}
      />
    </Button>
  );
}
function Select(p: { name: string; values: string[]; value: string; set: (v: string) => void }) {
  return (
    <Choices
      label={p.name}
      end
      class="px-2.5 gap-1 bg-[#0000000b] dark:bg-[#ffffff0d] w-[42%] max-w-[280px] h-8"
      options={p.values.map((v) => ({ title: v, selected: p.value === v, run: () => p.set(v) }))}
    >
      <Label flex>{p.value}</Label>
      <Icon name="down" size={12} color={subtle} />
    </Choices>
  );
}
function Preference(
  p: Props & { name: string; hint?: string; values?: string[]; initial?: string },
) {
  const value = () => p.app.pref(p.name, p.initial ?? p.values?.[0] ?? "Off");
  return (
    <Setting name={p.name} hint={p.hint}>
      <If
        when={p.values}
        else={
          <Toggle
            name={p.name}
            checked={value() === "On"}
            set={(v) => p.app.save(p.name, v ? "On" : "Off")}
          />
        }
      >
        {(values) => (
          <Select
            name={p.name}
            values={values()}
            value={value()}
            set={(v) => p.app.save(p.name, v)}
          />
        )}
      </If>
    </Setting>
  );
}
function General(p: Props) {
  const app = p.app;
  const names = models.map((m) => m.name);
  const notes = signal(app.pref("notes"));
  const checked = signal(false);
  return (
    <>
      <Section
        title="Language"
        description="Applies to this device. Open cards and notices update when they reopen."
      >
        <Preference
          app={app}
          name="Interface language"
          initial="English"
          hint="Follow the system language, or pin one."
          values={["Follow system", "English", "简体中文"]}
        />
      </Section>
      <Section
        title="Notifications"
        description="Show banners on this device when all Kavo windows are in the background."
      >
        <Preference
          app={app}
          name="Completion notifications"
          initial="On"
          hint="Show a banner when a background turn succeeds or fails."
        />
      </Section>
      <Section
        title="Automatic chat titles"
        description="A new chat starts with the first line of your message. A background request can replace it with a generated title. Manual renames always take priority."
      >
        <Preference
          app={app}
          name="Title model"
          hint="Choose a configured provider model. Disabled keeps the fallback title."
          values={["Disabled", ...names]}
        />
        <Preference
          app={app}
          name="Custom title style"
          hint="Set the language, tone and naming conventions for automatic titles."
        />
        <If when={app.pref("Custom title style") === "On"}>
          <Input
            class={field + " h-24 py-2"}
            multiline
            placeholder="Title style notes"
            value={notes()}
            onChange={(e) => notes.set(e.value)}
          />
          <View class="flex-row gap-2 justify-end">
            <Pill label="Restore default" onPress={() => notes.set("")} />
            <Pill
              primary
              label="Save"
              disabled={notes() === app.pref("notes")}
              onPress={() => app.save("notes", notes())}
            />
          </View>
        </If>
      </Section>
      <Section
        title="Goal verifier"
        description="Choose a model to verify each round of goal work. A second model can catch issues the working model missed. If unavailable, the chat’s model takes over."
      >
        <Preference
          app={app}
          name="Verifier model"
          hint="Runs after each round at the lowest reasoning level."
          values={["Chat's model", ...names]}
        />
      </Section>
      <Section
        title="Tool output (experimental)"
        description="Reduce repetition in test, build, Git and search results. Changes apply to new turns."
      >
        <Preference app={app} name="Filter mode" values={["Off", "Shadow · measure only", "On"]} />
      </Section>
      <Section title="Web search">
        <Preference
          app={app}
          name="Search service"
          values={["Off", "DuckDuckGo", "Brave Search", "Tavily"]}
        />
      </Section>
      <Section title="Updates">
        <Setting
          name="Kavo"
          hint={checked() ? "Updates are unavailable in this preview." : "Version 0.1.0"}
        >
          <Pill label="Check for Updates" onPress={() => checked.set(true)} />
        </Setting>
      </Section>
    </>
  );
}

function Providers(p: Props) {
  const app = p.app;
  const edit = signal("");
  const endpoint = signal("");
  const providerNames = ["Kimi Code", "Codex", "Claude Code", "Antigravity", "OpenCode"];
  const provider = (name: string) =>
    name === "Kimi Code" ? "kimi" : name === "Codex" ? "codex" : "bot";
  function codexStatus() {
    const command = app.pref("cli-Codex", "codex");
    const connections = app.sessions().map((s) => s.codex.connection());
    const latest = connections.find((c) => c?.command === command);
    return latest?.state ?? "Not checked";
  }
  function configure(n: string) {
    edit.set(n);
    endpoint.set(app.pref("cli-" + n, n.toLowerCase().replace(" code", "")));
  }
  return (
    <If
      when={edit()}
      else={
        <>
          <Section title="Providers" description="Coding providers and accounts on this device.">
            <Setting name="Default agent">
              <Select
                name="Default agent"
                values={["Kimi Code", "Codex"]}
                value={app.defaultAgent() === "kimi" ? "Kimi Code" : "Codex"}
                set={(v) => app.defaultAgent.set(v === "Codex" ? "codex" : "kimi")}
              />
            </Setting>
          </Section>
          <Each of={["Chat providers", "Other previews"]}>
            {(heading) => (
              <Section title={heading()}>
                <Each
                  of={providerNames.filter(
                    (n) => (provider(n) !== "bot") === (heading() === "Chat providers"),
                  )}
                >
                  {(name) => (
                    <View class="flex-row gap-3 items-center">
                      <Icon name={provider(name())} size={22} color={ink} />
                      <View class="flex-1 gap-1">
                        <Label weight={500}>{name()}</Label>
                        <Label literal size={12} color={muted}>
                          {name() === "Codex"
                            ? "App Server · " + app.pref("cli-Codex", "codex")
                            : "ACP"}
                        </Label>
                      </View>
                      <Label size={12} color={muted}>
                        {name() === "Codex" ? codexStatus() : "Preview only"}
                      </Label>
                      <Pill
                        label={
                          provider(name()) !== "bot" || app.pref("cli-" + name())
                            ? "Edit"
                            : "Configure"
                        }
                        id={"Configure " + name()}
                        onPress={() => configure(name())}
                      />
                    </View>
                  )}
                </Each>
              </Section>
            )}
          </Each>
        </>
      }
    >
      <View class="flex-row gap-2 items-center">
        <Action label="Back to providers" icon="left" onPress={() => edit.set("")} />
        <Label size={16}>{edit()}</Label>
      </View>
      <Section
        title="Configure provider"
        description={
          edit() === "Codex"
            ? "Use codex or its absolute path. New chats use your CLI account and start in read-only mode."
            : "Local preview only. No command will run or connect to an account."
        }
      >
        <Label>Command</Label>
        <Input
          class={field}
          testID="provider-command"
          value={endpoint()}
          onChange={(e) => endpoint.set(e.value)}
          placeholder="Executable path"
        />
        <Preference
          app={app}
          name={edit() + " transport"}
          values={edit() === "Codex" ? ["App Server"] : ["ACP"]}
        />
        <View class="flex-row gap-2 justify-end">
          <Pill label="Cancel" onPress={() => edit.set("")} />
          <Pill
            primary
            label="Save"
            disabled={!endpoint().trim()}
            onPress={() => {
              app.save("cli-" + edit(), endpoint().trim());
              edit.set("");
            }}
          />
        </View>
      </Section>
      <If when={edit() !== "Codex" && models.some((m) => m.agent === provider(edit()))}>
        <Section title="Models">
          <Each of={models.filter((m) => m.agent === provider(edit()))}>
            {(m) => <Preference app={app} name={m().name} initial="On" />}
          </Each>
        </Section>
      </If>
    </If>
  );
}

const accents: Record<string, string> = {
  Holt: "#f1f1f1",
  Orange: "#ff9840",
  Amber: "#e8ba45",
  Green: "#72d39b",
  Cyan: "#52ccdb",
  Blue: "#69a6ff",
  Pink: "#ef89b3",
};
function ThemeLibrary(p: Props) {
  const app = p.app;
  const open = signal(false),
    name = signal(""),
    base = signal("Dark"),
    color = signal(""),
    error = signal(""),
    source = signal("");
  const valid = () => !!name().trim() && /^#[a-f0-9]{6}$/i.test(color());
  async function browse() {
    try {
      const [file] = await Picker.pickFiles({
        filters: [{ name: "Theme", extensions: ["json"] }],
        maxSize: 1024 * 1024,
      });
      if (!file) return;
      if (!file.file) {
        error.set("Choose a JSON file smaller than 1 MB.");
        return;
      }
      const data = JSON.parse(await file.file.text());
      const value = data?.colors?.["editor.background"] ?? data?.background;
      if (typeof value !== "string" || !/^#[a-f0-9]{6}$/i.test(value)) {
        error.set("Expected a hex color in background or colors.editor.background.");
        return;
      }
      source.set(file.name);
      name.set(String(data.name ?? file.name.replace(/\.json$/i, "")));
      color.set(value);
      base.set(data.type === "light" ? "Light" : "Dark");
      error.set("");
    } catch {
      error.set("Could not read this theme. Choose a JSON theme file.");
    }
  }
  function save() {
    if (!valid()) return;
    if (
      ["Holt Light", "Holt Dark", "Graphite", "Paper", ...app.themes().map((t) => t.name)].includes(
        name().trim(),
      )
    ) {
      error.set("Name conflict");
      return;
    }
    const theme = { name: name().trim(), base: base(), canvas: color() };
    app.themes.update((list) => [...list, theme]);
    app.save(base() + " theme", theme.name);
    app.save("Appearance", base());
    open.set(false);
  }
  return (
    <Section title="Theme library" description="Preview a theme’s background on the chat canvas.">
      <Each of={app.themes()}>
        {(theme) => (
          <Setting name={theme().name} hint={theme().base + " · " + theme().canvas}>
            <Pill
              label="Remove"
              onPress={() => {
                const item = theme(),
                  key = item.base + " theme";
                if (app.pref(key) === item.name) app.save(key, "Holt " + item.base);
                app.themes.update((list) => list.filter((t) => t !== item));
              }}
            />
          </Setting>
        )}
      </Each>
      <View class="self-start">
        <Pill
          label="Add theme"
          icon="plus"
          onPress={() => {
            source.set("");
            error.set("");
            name.set("");
            color.set("");
            open.set(true);
          }}
        />
      </View>
      <If when={open()}>
        <Dialog
          open
          animation="fade"
          backdropClass="bg-black/60"
          class="m-auto w-[480px] rounded-2xl bg-white dark:bg-[#181818] p-5 gap-4 border border-[#dedede] dark:border-[#343434]"
          onOpenChange={(e) => open.set(e.open)}
        >
          <Label size={16} weight={500}>
            Add a theme
          </Label>
          <Setting name="Source" hint={source() || "Choose Theme Source"}>
            <Pill label="Browse…" onPress={browse} />
          </Setting>
          <Input
            class={field}
            placeholder="Name"
            testID="theme-name"
            value={name()}
            onChange={(e) => name.set(e.value)}
          />
          <Setting name="Appearance">
            <Select name="Theme type" values={["Dark", "Light"]} value={base()} set={base.set} />
          </Setting>
          <View class="flex-row items-center gap-3">
            <View
              class="size-8 rounded-lg border border-[#555]"
              style={{ backgroundColor: valid() ? color() : "#808080" }}
            />
            <Input
              class={field + " flex-1"}
              placeholder="#121212"
              testID="theme-background"
              value={color()}
              onChange={(e) => color.set(e.value)}
            />
          </View>
          <If when={error()}>
            <Body color="#ed796d">{error()}</Body>
          </If>
          <View class="flex-row gap-2 justify-end">
            <Pill label="Cancel" onPress={() => open.set(false)} />
            <Pill label="Import selected" primary disabled={!valid()} onPress={save} />
          </View>
        </Dialog>
      </If>
    </Section>
  );
}
function Appearance(p: Props) {
  const app = p.app;
  return (
    <>
      <Section title="Appearance">
        <View class="flex-row gap-3">
          <Each of={["System", "Light", "Dark"]}>
            {(name) => (
              <Button
                accessibilityLabel={name()}
                class="flex-1 gap-2 items-center"
                onPress={() => app.save("Appearance", name())}
              >
                <View
                  class="w-full h-[86px] p-3 rounded-xl border"
                  style={{
                    borderColor:
                      app.pref("Appearance", "Dark") === name()
                        ? colorScheme() === "dark"
                          ? "#ededed"
                          : "#121212"
                        : "#88888855",
                    backgroundColor:
                      name() === "Light" ? "#ccc" : name() === "Dark" ? "#1d1d1d" : "#888",
                  }}
                >
                  <View
                    class="flex-1 flex-row overflow-hidden rounded-lg"
                    style={{ backgroundColor: name() === "Light" ? "#fff" : "#080808" }}
                  >
                    <View
                      class="w-1/4"
                      style={{ backgroundColor: name() === "Dark" ? "#303030" : "#e0e0e0" }}
                    />
                    <View class="flex-1 gap-1 p-3">
                      <View class="rounded-full w-2/3 h-1 bg-[#888]" />
                      <View class="w-1/2 h-1 bg-[#666] rounded-full" />
                    </View>
                  </View>
                </View>
                <Label color={app.pref("Appearance", "Dark") === name() ? ink : muted}>
                  {name()}
                </Label>
              </Button>
            )}
          </Each>
        </View>
        <Preference
          app={app}
          name="Light theme"
          values={[
            "Holt Light",
            "Paper",
            ...app
              .themes()
              .filter((t) => t.base === "Light")
              .map((t) => t.name),
          ]}
        />
        <Preference
          app={app}
          name="Dark theme"
          values={[
            "Holt Dark",
            "Graphite",
            ...app
              .themes()
              .filter((t) => t.base === "Dark")
              .map((t) => t.name),
          ]}
        />
        <Setting name="Accent color">
          <View class="flex-row gap-2">
            <Each of={Object.entries(accents)}>
              {(pair) => (
                <Button
                  class="size-6 p-0.5 border rounded-full"
                  accessibilityLabel={pair()[0]}
                  onPress={() => app.save("accent", pair()[1])}
                  style={{
                    borderColor:
                      app.pref("accent", "#f1f1f1") === pair()[1] ? pair()[1] : "transparent",
                  }}
                >
                  <View class="flex-1 rounded-full" style={{ backgroundColor: pair()[1] }} />
                </Button>
              )}
            </Each>
          </View>
        </Setting>
        <Preference app={app} name="Glass" values={["Theme default", "Frosted", "Opaque"]} />
      </Section>
      <ThemeLibrary app={app} />
      <Section title="Chat backdrop">
        <View class="flex-row items-center gap-2">
          <Label flex color={muted}>
            {app.pref("backdrop", "Choose an image…")}
          </Label>
          <If when={app.background()}>
            <Pill label="Remove" onPress={() => app.setBackground()} />
          </If>
        </View>
        <Button
          class="h-24 rounded-xl justify-center items-center border border-[#dedede] dark:border-[#343434] gap-1"
          onPress={async () => {
            try {
              const [image] = await Picker.pickImages({ multiple: false });
              if (image) app.setBackground(image.file);
            } catch {
              app.save("backdrop", "Image picker unavailable");
            }
          }}
          onFileDrop={(e) => {
            const image = e.files.find((f) => f.type.startsWith("image/"));
            if (image?.file) app.setBackground(image.file);
          }}
        >
          <Icon name="add" size={20} />
          <Label color={muted}>Drop an image here</Label>
          <Label color={subtle} size={12}>
            or click to browse
          </Label>
        </Button>
        <Preference app={app} name="Intensity" values={["Subtle", "Balanced", "Bold"]} />
      </Section>
      <Section
        title="Interface font"
        description="Used across the interface and conversations. Code, diffs and terminals keep their current fonts."
      >
        <Preference app={app} name="Font" values={["Geist", "System", "Geist Mono"]} />
      </Section>
    </>
  );
}
function Shortcuts(p: Props) {
  const app = p.app;
  const recording = signal(""),
    error = signal("");
  function record(e: KeyEvent) {
    const m = e.modifiers;
    if (["Shift", "Meta", "Control", "Alt"].includes(e.key)) return;
    if (e.key === "Escape") {
      recording.set("");
      return;
    }
    if (!(m.control || m.platform || m.alt) || !/^([a-z0-9]|Tab|Enter|,|\.)$/i.test(e.key)) {
      error.set("Include a modifier and a letter, number or Tab.");
      return;
    }
    const combo = [
      m.platform && "mod",
      m.control && "ctrl",
      m.alt && "alt",
      m.shift && "shift",
      e.key.toLowerCase(),
    ]
      .filter(Boolean)
      .join("+");
    try {
      keymap.bind(combo, () => {})();
    } catch {
      error.set("This shortcut is reserved.");
      return;
    }
    assign(combo);
  }
  function assign(combo: string) {
    if (!recording()) return;
    if (["mod+,", "mod+s", "mod+f"].includes(combo)) {
      error.set("This shortcut is reserved.");
      return;
    }
    const taken = Object.entries(app.shortcuts()).find(
      ([name, value]) => name !== recording() && value === combo,
    );
    if (taken) {
      error.set("Already assigned to " + taken[0]);
      return;
    }
    app.shortcuts.update((map) => ({ ...map, [recording()]: combo }));
    recording.set("");
  }
  // Desktop menus can intercept Command shortcuts before the focused input gets a key event.
  effect(() => {
    if (!recording()) return;
    const remove = [keymap.bind("escape", () => recording.set(""))];
    for (const key of "abcdefghijklmnopqrstuvwxyz0123456789") {
      if ((platform.os === "macos" ? "qhm" : "q").includes(key)) continue;
      remove.push(keymap.bind("mod+" + key, (e) => assign(e.keystroke), { when: "always" }));
    }
    return () => remove.forEach((unbind) => unbind());
  });
  return (
    <Section
      title="Keyboard shortcuts"
      description="Click a binding, then press the key combination you want to use."
    >
      <View class="self-end">
        <Pill
          label="Restore defaults"
          onPress={() => {
            recording.set("");
            app.shortcuts.set({ ...bindings });
          }}
        />
      </View>
      <Each of={Object.keys(bindings)}>
        {(name, i) => (
          <View class="gap-4">
            <If when={[0, 3, 7].includes(i())}>
              <Label color={muted} weight={500}>
                {i() === 0 ? "Panels" : i() === 3 ? "Sessions" : "Jump to session"}
              </Label>
            </If>
            <Setting
              name={name()}
              hint={recording() === name() ? error() || "Press Escape to cancel." : undefined}
            >
              <View class="flex-row items-center gap-2">
                <If
                  when={recording() === name()}
                  else={
                    <Pill
                      id={"Shortcut " + name()}
                      label={keymap.label(app.shortcuts()[name()])}
                      onPress={() => {
                        error.set("");
                        recording.set(name());
                      }}
                    />
                  }
                >
                  <View captureKeys="all" onKeyDown={record}>
                    <Input
                      class={field + " w-[148px]"}
                      testID="record-shortcut"
                      autoFocus
                      value=""
                      placeholder="Press keys…"
                      onBlur={() => recording.set("")}
                    />
                  </View>
                </If>
                <Action
                  label={"Reset " + name()}
                  icon="undo"
                  size={24}
                  glyphSize={13}
                  disabled={app.shortcuts()[name()] === bindings[name()]}
                  onPress={() => {
                    const key = name(),
                      combo = bindings[key];
                    app.shortcuts.update((map) => {
                      const duplicate = Object.keys(map).find((k) => k !== key && map[k] === combo);
                      return {
                        ...map,
                        ...(duplicate ? { [duplicate]: map[key] } : {}),
                        [key]: combo,
                      };
                    });
                  }}
                />
              </View>
            </Setting>
          </View>
        )}
      </Each>
    </Section>
  );
}

function Skills(p: Props) {
  const app = p.app;
  const filter = signal(""),
    selected = signal("");
  const skills = [
    "code-review",
    "diagnose",
    "frontend-design",
    "playwright",
    "rust-best-practices",
    "screenshot",
    "tdd",
    "write-prd",
  ];
  const results = computed(() => skills.filter((n) => n.includes(filter().toLowerCase())));
  return (
    <Section
      title="Skills"
      description={
        skills.filter((n) => app.pref(n) !== "Disabled").length +
        " of " +
        skills.length +
        " enabled"
      }
    >
      <View class="bg-[#f2f2f2] dark:bg-[#141414] rounded-lg">
        <Find placeholder="Filter skills..." focus={false} value={filter()} set={filter.set} />
      </View>
      <If when={!results().length}>
        <Body>No skills match.</Body>
      </If>
      <Each of={results()}>
        {(name) => (
          <View class="gap-3">
            <View class="flex-row items-center gap-3">
              <Button
                class={row + " gap-2 flex-1 h-8"}
                onPress={() => selected.set(selected() === name() ? "" : name())}
              >
                <Icon name={selected() === name() ? "down" : "right"} size={12} />
                <Label flex>{name()}</Label>
                <Label size={12} color={subtle}>
                  personal
                </Label>
              </Button>
              <Select
                name={"Mode " + name()}
                values={["Auto", "Manual only", "Disabled"]}
                value={app.pref(name(), "Auto")}
                set={(v) => app.save(name(), v)}
              />
            </View>
            <If when={selected() === name()}>
              <View class="bg-[#f2f2f2] dark:bg-[#141414] rounded-xl p-3 gap-2">
                <Body>Path ~/.agents/skills/{name()}/SKILL.md</Body>
                <Body>Mode {app.pref(name(), "Auto")}</Body>
              </View>
            </If>
          </View>
        )}
      </Each>
    </Section>
  );
}
type Server = { name: string; command?: string; url?: string; enabled: boolean };
function Servers(p: Props) {
  const app = p.app;
  const list = computed<Server[]>(() => JSON.parse(app.pref("servers", "[]")));
  const set = (servers: Server[]) => app.save("servers", JSON.stringify(servers));
  const discover = signal(false),
    filter = signal(""),
    editing = signal(false),
    json = signal(false),
    raw = signal(""),
    error = signal(""),
    tested = signal("");
  const initial = signal(""),
    name = signal(""),
    remote = signal(false),
    value = signal(""),
    enabled = signal(true);
  function edit(s?: Server, importing = false) {
    initial.set(s?.name ?? "");
    name.set(s?.name ?? "");
    remote.set(!!s?.url);
    value.set(s?.url ?? s?.command ?? "");
    enabled.set(s?.enabled ?? true);
    raw.set(s ? JSON.stringify(s, null, 2) : "");
    json.set(importing);
    editing.set(true);
    error.set("");
  }
  function save() {
    let server: Server = {
      name: name().trim(),
      enabled: enabled(),
      [remote() ? "url" : "command"]: value().trim(),
    };
    if (json()) {
      try {
        server = JSON.parse(raw());
      } catch {
        error.set("Invalid JSON");
        return;
      }
    }
    if (!server || typeof server.name !== "string" || !/^[\w-]+$/.test(server.name)) {
      error.set("Names use A–Z, a–z, 0–9, _ and - only.");
      return;
    }
    if (!server.command && !server.url) {
      error.set("Add a command or URL.");
      return;
    }
    if (server.name !== initial() && list().some((s) => s.name === server.name)) {
      error.set("Name conflict");
      return;
    }
    set([
      ...list().filter((s) => s.name !== initial()),
      { ...server, enabled: server.enabled !== false },
    ]);
    editing.set(false);
    discover.set(false);
    tested.set("");
  }
  return (
    <If
      when={editing()}
      else={
        <Section
          title="MCP Servers"
          description="Preview services on this device. No tools will run."
        >
          <View class="flex-row gap-2 flex-wrap">
            <Pill label="Installed" primary={!discover()} onPress={() => discover.set(false)} />
            <Pill label="Discover" primary={discover()} onPress={() => discover.set(true)} />
            <View class="flex-1" />
            <Pill label="Import JSON" onPress={() => edit(undefined, true)} />
            <Pill icon="plus" label="Add manually" onPress={() => edit()} />
          </View>
          <If
            when={discover()}
            else={
              <>
                <If when={!list().length}>
                  <Body>No servers configured.</Body>
                </If>
                <Each of={list()}>
                  {(s) => (
                    <View class="gap-2">
                      <Setting name={s().name} hint={s().url ?? s().command}>
                        <View class="flex-row gap-2 items-center">
                          <Toggle
                            name={"Enable " + s().name}
                            checked={s().enabled}
                            set={(v) =>
                              set(
                                list().map((server) =>
                                  server === s() ? { ...server, enabled: v } : server,
                                ),
                              )
                            }
                          />
                          <Pill label="Test" onPress={() => tested.set(s().name)} />
                          <Pill label="Edit" onPress={() => edit(s())} />
                          <Action
                            label={"Remove " + s().name}
                            icon="trash"
                            onPress={() =>
                              app.prompt.set({
                                title: "Remove " + s().name + "?",
                                action: "Remove",
                                danger: true,
                                accept: () => set(list().filter((server) => server !== s())),
                              })
                            }
                          />
                        </View>
                      </Setting>
                      <If when={tested() === s().name}>
                        <Body>Test unavailable in the offline preview.</Body>
                      </If>
                    </View>
                  )}
                </Each>
              </>
            }
          >
            <Find placeholder="Search services…" value={filter()} set={filter.set} />
            <Each
              of={[
                "GitHub",
                "Context7",
                "DeepWiki",
                "Playwright",
                "Figma Desktop",
                "Chrome DevTools",
                "Postman",
              ].filter((n) => n.toLowerCase().includes(filter().toLowerCase()))}
            >
              {(n) => (
                <Setting name={n()}>
                  <Pill
                    label={
                      list().some((s) => s.name === n().replaceAll(" ", "-"))
                        ? "Configured"
                        : "Connect"
                    }
                    disabled={list().some((s) => s.name === n().replaceAll(" ", "-"))}
                    onPress={() => {
                      edit();
                      name.set(n().replaceAll(" ", "-"));
                      remote.set(true);
                    }}
                  />
                </Setting>
              )}
            </Each>
          </If>
        </Section>
      }
    >
      <Section title={initial() ? "Edit " + initial() : "Add MCP server"}>
        <View class="flex-row gap-2">
          <Pill label="Form" primary={!json()} onPress={() => json.set(false)} />
          <Pill label="JSON" primary={json()} onPress={() => json.set(true)} />
        </View>
        <If
          when={json()}
          else={
            <>
              <Label>Name</Label>
              <Input
                class={field}
                testID="server-name"
                value={name()}
                onChange={(e) => name.set(e.value)}
                placeholder="Name"
              />
              <Setting name="Transport">
                <Select
                  name="Transport"
                  values={["Local (stdio)", "Remote (http)"]}
                  value={remote() ? "Remote (http)" : "Local (stdio)"}
                  set={(v) => {
                    remote.set(v === "Remote (http)");
                    value.set("");
                  }}
                />
              </Setting>
              <Label>{remote() ? "URL" : "Command"}</Label>
              <Input
                class={field}
                testID="server-command"
                value={value()}
                onChange={(e) => value.set(e.value)}
                placeholder={remote() ? "URL" : "Command"}
              />
              <Setting name="Enabled">
                <Toggle name="Enabled" checked={enabled()} set={enabled.set} />
              </Setting>
            </>
          }
        >
          <Input
            class={field + " py-2 h-[180px]"}
            multiline
            value={raw()}
            onChange={(e) => raw.set(e.value)}
            placeholder='{"name":"example","command":"example"}'
          />
        </If>
        <If when={error()}>
          <Body color="#ff817c">{error()}</Body>
        </If>
        <View class="flex-row gap-2 self-end">
          <Pill label="Cancel" onPress={() => editing.set(false)} />
          <Pill label="Save" primary onPress={save} />
        </View>
      </Section>
    </If>
  );
}
function Archived(p: Props) {
  const sessions = computed(() => p.app.visibleSessions().filter((s) => s.archived()));
  return (
    <Section title="Archived sessions">
      <If when={sessions().length} else={<Body>Nothing archived</Body>}>
        <View class="self-end">
          <Pill label="Clear all" onPress={() => p.app.destroy(sessions())} />
        </View>
        <Each of={sessions()}>
          {(s) => (
            <Setting name={s().title()} hint={s().project() + " · " + s().age()}>
              <View class="flex-row items-center gap-2">
                <Pill icon="unarchive" label="Unarchive" onPress={() => s().archived.set(false)} />
                <Action
                  icon="trash"
                  label={"Delete " + s().title()}
                  onPress={() => p.app.destroy([s()])}
                />
              </View>
            </Setting>
          )}
        </Each>
      </If>
    </Section>
  );
}
export function Settings(p: Props & { width: number; height: number }) {
  const app = p.app,
    tab = app.settings;
  const width = () => Math.min(p.width - 48, Math.max(720, p.width * 0.7));
  const close = () => tab.set(null);
  return (
    <Dialog
      open
      animation="fade"
      accessibilityLabel="Settings"
      onOpenChange={(e) => {
        if (!e.open) close();
      }}
      backdropClass="bg-black/60"
      class="m-auto overflow-hidden flex-row rounded-2xl border border-[#dedede] dark:border-[#2a2a2a] bg-[#ffffff] dark:bg-[#070707] shadow-xl"
      style={{ width: width(), height: p.height - 2 * Math.min(56, Math.max(24, p.height * 0.07)) }}
    >
      <View
        class="bg-[#f6f6f6] dark:bg-[#111111] border-r border-[#dedede] dark:border-[#282828] px-2 pt-4 gap-0.5"
        style={{ width: Math.max(176, width() * 0.2) }}
      >
        <View class="px-2 pb-2">
          <Label size={11} color="#888888" weight={500}>
            Settings
          </Label>
        </View>
        <Each of={Object.keys(tabs) as Tab[]}>
          {(t) => (
            <Button
              class={row + " h-[33px] px-2 gap-2"}
              selected={tab() === t()}
              selectedStyle={{ backgroundColor: selectionColor("#292929") }}
              testID={"settings-" + t()}
              onPress={() => tab.set(t())}
            >
              <Icon name={tabs[t()]} />
              <Label weight={tab() === t() ? 500 : 400} color={tab() === t() ? ink : "#c0c0c0"}>
                {t()}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <View class="flex-1 min-w-0">
        <View class="h-11 flex-row items-center justify-end px-3">
          <Action icon="close" glyphSize={14} label="Close settings" onPress={close} />
        </View>
        <Each of={tab() ? [tab()!] : []}>
          {(t) => (
            <Scroll class="flex-1" testID="settings-body">
              <View class="px-8 pb-10 gap-[54px]">
                <If when={t() === "General"}>
                  <General app={app} />
                </If>
                <If when={t() === "Providers"}>
                  <Providers app={app} />
                </If>
                <If when={t() === "Appearance"}>
                  <Appearance app={app} />
                </If>
                <If when={t() === "Shortcuts"}>
                  <Shortcuts app={app} />
                </If>
                <If when={t() === "Skills"}>
                  <Skills app={app} />
                </If>
                <If when={t() === "MCP Servers"}>
                  <Servers app={app} />
                </If>
                <If when={t() === "Archived sessions"}>
                  <Archived app={app} />
                </If>
              </View>
            </Scroll>
          )}
        </Each>
      </View>
    </Dialog>
  );
}
