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

function Section(p: {
  title: string;
  description?: string;
  preview?: boolean;
  children: JSX.Element;
}) {
  return (
    <View class="gap-4">
      <View class="gap-1.5">
        <View class="flex-row items-center gap-2">
          <Label weight={600} size={15}>
            {p.title}
          </Label>
          <If when={p.preview}>
            <Label size={12} color={muted}>
              Preview only
            </Label>
          </If>
        </View>
        <If when={p.description}>
          <Body>{p.description}</Body>
        </If>
      </View>
      {p.children}
    </View>
  );
}
function Setting(p: { name: string; literal?: boolean; hint?: string; children: JSX.Element }) {
  return (
    <View class="flex-row items-center gap-4 min-h-8">
      <View class="flex-1 gap-1">
        <Label weight={500} literal={p.literal}>
          {p.name}
        </Label>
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
      class="w-9 h-8 justify-center items-end hover:opacity-90 active:opacity-75"
    >
      <View
        class="w-8 h-[18px] p-0.5 rounded-full"
        style={{ backgroundColor: p.checked ? tones().ink : "#818181" }}
      >
        <View
          class="size-[14px] rounded-full"
          style={{
            alignSelf: p.checked ? "flex-end" : "flex-start",
            backgroundColor: p.checked && colorScheme() === "dark" ? "#080808" : "#fff",
          }}
        />
      </View>
    </Button>
  );
}
function Select(p: {
  name: string;
  literal?: boolean;
  values: string[];
  value: string;
  set: (v: string) => void;
}) {
  return (
    <Choices
      label={p.name}
      end
      class="px-2.5 gap-1 bg-[#0000000b] dark:bg-[#ffffff0d] w-[42%] max-w-[280px] h-8"
      options={p.values.map((v) => ({
        title: v,
        literal: p.literal,
        selected: p.value === v,
        run: () => p.set(v),
      }))}
    >
      <Label flex literal={p.literal}>
        {p.value}
      </Label>
      <Icon name="down" size={12} color={muted} />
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
      <Section title="General">
        <Preference
          app={app}
          name="Interface language"
          initial="English"
          hint="Applies immediately in this window."
          values={["Follow system", "English", "简体中文"]}
        />
        <Preference
          app={app}
          name="Completion notifications"
          initial="On"
          hint="Preview only. No system notifications are sent."
        />
      </Section>
      <Section title="Automatic chat titles" preview>
        <Preference
          app={app}
          name="Title model"
          hint="New chats use the first line until you rename them."
          values={["Disabled", ...names]}
        />
        <Preference
          app={app}
          name="Custom title style"
          hint="Set the language and tone for generated titles."
        />
        <If when={app.pref("Custom title style") === "On"}>
          <Input
            class={field + " h-24 py-2"}
            multiline
            placeholder={t("Title style notes")}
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
      <Section title="Agent preferences" preview>
        <Preference
          app={app}
          name="Verifier model"
          hint="Check progress after each round of goal work."
          values={["Chat's model", ...names]}
        />
        <Preference
          app={app}
          name="Filter mode"
          hint="Reduce repeated lines in tool output."
          values={["Off", "Shadow · measure only", "On"]}
        />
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
  const providerLogos = {
    "Kimi Code": "kimi",
    Codex: "codex",
    "Claude Code": "claude",
    Antigravity: "antigravity",
    OpenCode: "opencode",
  } as const satisfies Record<string, Glyph>;
  const providerNames = Object.keys(providerLogos) as (keyof typeof providerLogos)[];
  const agent = (name: string) =>
    name === "Kimi Code" ? "kimi" : name === "Codex" ? "codex" : undefined;
  const connectionLabels = {
    unchecked: "Not checked",
    connecting: "Connecting…",
    connected: "Connected",
    disconnected: "Disconnected",
    failed: "Connection failed",
    succeeded: "Last connection succeeded",
  };
  function codexStatus() {
    const command = app.pref("cli-Codex", "codex");
    const connections = app.sessions().map((s) => s.codex.connection());
    const latest = connections.reduce(
      (last, c) => (c?.command === command && c.order > (last?.order ?? 0) ? c : last),
      null,
    );
    return latest?.state ?? "unchecked";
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
          <Section title="Providers">
            <Setting
              name="Default agent"
              hint="Only affects new chats. Existing chats keep their agent."
            >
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
              <Section
                title={heading()}
                description={
                  heading() === "Chat providers"
                    ? "Codex uses your CLI account. New Codex chats start in read-only mode."
                    : undefined
                }
              >
                <Each
                  of={providerNames.filter(
                    (n) => !!agent(n) === (heading() === "Chat providers"),
                  )}
                >
                  {(name) => (
                    <View class="flex-row gap-3 items-center">
                      <Icon name={providerLogos[name()]} size={22} />
                      <View class="flex-1 gap-1">
                        <Label weight={500}>{name()}</Label>
                        <Label literal size={12} color={muted}>
                          {name() === "Codex"
                            ? "App Server · " + app.pref("cli-Codex", "codex")
                            : "ACP"}
                        </Label>
                      </View>
                      <If when={heading() === "Chat providers"}>
                        <Label
                          size={12}
                          color={
                            name() === "Codex" && codexStatus() === "failed"
                              ? tones().error
                              : muted
                          }
                        >
                          {name() === "Codex" ? connectionLabels[codexStatus()] : "Preview only"}
                        </Label>
                      </If>
                      <Pill
                        label={
                          agent(name()) || app.pref("cli-" + name())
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
          placeholder={t("Executable path")}
        />
        <Setting name="Transport">
          <Label literal color={muted}>
            {edit() === "Codex" ? "App Server" : "ACP"}
          </Label>
        </Setting>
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
      <If when={edit() !== "Codex" && models.some((m) => m.agent === agent(edit()))}>
        <Section title="Models">
          <Each of={models.filter((m) => m.agent === agent(edit()))}>
            {(m) => <Preference app={app} name={m().name} initial="On" />}
          </Each>
        </Section>
      </If>
    </If>
  );
}

const defaultTheme = (base: string) => "Kavo " + base;
const accents: Record<string, string> = {
  Kavo: "#f1f1f1",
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
      [
        defaultTheme("Light"),
        defaultTheme("Dark"),
        "Graphite",
        "Paper",
        ...app.themes().map((t) => t.name),
      ].includes(name().trim())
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
          <Setting literal name={theme().name} hint={t(theme().base) + " · " + theme().canvas}>
            <Pill
              label="Remove"
              onPress={() => {
                const item = theme(),
                  key = item.base + " theme";
                if (app.pref(key) === item.name) app.save(key, defaultTheme(item.base));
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
            base.set(colorScheme() === "dark" ? "Dark" : "Light");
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
            placeholder={t("Name")}
            testID="theme-name"
            value={name()}
            onChange={(e) => {
              name.set(e.value);
              error.set("");
            }}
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
              onChange={(e) => {
                color.set(e.value);
                error.set("");
              }}
            />
          </View>
          <If when={error()}>
            <Body color={tones().error}>{error()}</Body>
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
function ModePreview(p: { name: string; selected: boolean; choose: () => void }) {
  const dark = p.name !== "Light";
  const sideDark = p.name === "Dark";
  const line = dark ? "#888888" : "#999999";
  return (
    <Button
      accessibilityLabel={p.name}
      selected={p.selected}
      class="flex-1 gap-2 items-center active:opacity-75"
      onPress={p.choose}
    >
      <View
        class="w-full h-[84px] p-0.5 rounded-xl border"
        style={{ borderColor: p.selected ? tones().ink : "transparent" }}
      >
        <View class="flex-1 flex-row overflow-hidden rounded-[9px] border border-[#88888844]">
          <View
            class="w-1/4 gap-1.5 px-1.5 py-2"
            style={{ backgroundColor: sideDark ? "#242424" : "#eeeeee" }}
          >
            <View
              class="w-full h-2 rounded-[3px]"
              style={{ backgroundColor: sideDark ? "#484848" : "#d2d2d2" }}
            />
            <View class="w-2/3 h-0.5 rounded-full bg-[#88888880]" />
            <View class="w-4/5 h-0.5 rounded-full bg-[#88888880]" />
          </View>
          <View
            class="flex-1 gap-1 p-2.5"
            style={{ backgroundColor: dark ? "#0e0e0e" : "#ffffff" }}
          >
            <View
              class="self-end rounded-full w-1/2 h-2 mb-0.5"
              style={{ backgroundColor: dark ? "#363636" : "#e4e4e4" }}
            />
            <View class="rounded-full w-4/5 h-0.5" style={{ backgroundColor: line }} />
            <View class="rounded-full w-1/2 h-0.5" style={{ backgroundColor: line }} />
            <View class="flex-1" />
            <View
              class="w-full h-3.5 rounded-full flex-row items-center justify-end px-1"
              style={{ backgroundColor: dark ? "#313131" : "#eeeeee" }}
            >
              <View
                class="size-2 rounded-full"
                style={{ backgroundColor: dark ? "#eeeeee" : "#303030" }}
              />
            </View>
          </View>
        </View>
      </View>
      <View class="flex-row items-center gap-1">
        <Label color={p.selected ? ink : muted} weight={p.selected ? 500 : 400}>
          {p.name}
        </Label>
        <If when={p.selected}>
          <View class="absolute -right-[17px]">
            <Icon name="check" size={13} color={ink} />
          </View>
        </If>
      </View>
    </Button>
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
              <ModePreview
                name={name()}
                selected={app.pref("Appearance", "Dark") === name()}
                choose={() => app.save("Appearance", name())}
              />
            )}
          </Each>
        </View>
        <Each of={["Light", "Dark"]}>
          {(mode) => (
            <Setting name={mode() + " theme"}>
              <Select
                literal
                name={mode() + " theme"}
                values={[
                  defaultTheme(mode()),
                  mode() === "Light" ? "Paper" : "Graphite",
                  ...app
                    .themes()
                    .filter((theme) => theme.base === mode())
                    .map((theme) => theme.name),
                ]}
                value={app.pref(mode() + " theme", defaultTheme(mode()))}
                set={(name) => app.save(mode() + " theme", name)}
              />
            </Setting>
          )}
        </Each>
        <Setting name="Accent color">
          <View class="flex-row gap-1">
            <Each of={Object.entries(accents)}>
              {(pair) => (
                <Button
                  class="size-7 p-0.5 border rounded-full hover:opacity-80 active:opacity-70"
                  selected={app.pref("accent", "#f1f1f1") === pair()[1]}
                  accessibilityLabel={pair()[0]}
                  onPress={() => app.save("accent", pair()[1])}
                  style={{
                    borderColor:
                      app.pref("accent", "#f1f1f1") === pair()[1] ? tones().ink : "transparent",
                  }}
                >
                  <View
                    class="flex-1 rounded-full items-center justify-center border border-[#00000015]"
                    style={{ backgroundColor: pair()[1] }}
                  >
                    <If when={app.pref("accent", "#f1f1f1") === pair()[1]}>
                      <Icon name="check" size={13} color="#111111" />
                    </If>
                  </View>
                </Button>
              )}
            </Each>
          </View>
        </Setting>
        <Preference
          app={app}
          name="Glass"
          hint="Preview only"
          values={["Theme default", "Frosted", "Opaque"]}
        />
      </Section>
      <ThemeLibrary app={app} />
      <Section title="Chat backdrop">
        <If when={app.pref("backdrop")}>
          <View class="flex-row items-center gap-2">
            <Label flex color={muted}>
              {app.pref("backdrop")}
            </Label>
            <If when={app.background()}>
              <Pill label="Remove" onPress={() => app.setBackground()} />
            </If>
          </View>
        </If>
        <Button
          class={row + " h-16 justify-center border border-[#dedede] dark:border-[#343434] gap-2"}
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
          <Label color={muted}>Drop an image here or click to browse</Label>
        </Button>
        <Preference app={app} name="Intensity" values={["Subtle", "Balanced", "Bold"]} />
      </Section>
      <Section title="Interface font">
        <Preference
          app={app}
          name="Font"
          hint="Code, diffs and terminals keep their own fonts."
          values={["Geist", "System", "Geist Mono"]}
        />
      </Section>
    </>
  );
}
function Shortcuts(p: Props) {
  const app = p.app;
  const recording = signal(""),
    error = signal("");
  function shortcutName(name: string) {
    return name.replace(/^Jump to session (\d+)$/, t("Jump to session") + " $1");
  }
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
      error.set(t("Already assigned to {name}").replace("{name}", t(shortcutName(taken[0]))));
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
              name={shortcutName(name())}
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
                      placeholder={t("Press keys…")}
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
      preview
      description={t("{count} of {total} enabled")
        .replace("{count}", String(skills.filter((n) => app.pref(n) !== "Disabled").length))
        .replace("{total}", String(skills.length))}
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
                <Label size={12} color={muted}>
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
                <Body>{t("Path") + " ~/.agents/skills/" + name() + "/SKILL.md"}</Body>
                <Body>{t("Mode") + " " + t(app.pref(name(), "Auto"))}</Body>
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
                      <Setting literal name={s().name} hint={s().url ?? s().command}>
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
                                title: t("Remove {name}?").replace("{name}", s().name),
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
      <Section title={initial() ? t("Edit") + " " + initial() : "Add MCP server"}>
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
                placeholder={t("Name")}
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
                placeholder={remote() ? "URL" : t("Command")}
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
          <Body color={tones().error}>{error()}</Body>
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
            <Setting
              literal
              name={s().title()}
              hint={p.app.projectName(s().project()) + " · " + s().age()}
            >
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
          <Label size={11} color={muted} weight={500}>
            Settings
          </Label>
        </View>
        <Each of={Object.keys(tabs) as Tab[]}>
          {(t) => (
            <Button
              class={row + " h-[34px] px-2 gap-2"}
              selected={tab() === t()}
              selectedStyle={{ backgroundColor: selectionColor("#292929") }}
              testID={"settings-" + t()}
              onPress={() => tab.set(t())}
            >
              <Icon name={tabs[t()]} color={tab() === t() ? ink : muted} />
              <Label weight={tab() === t() ? 500 : 400} color={tab() === t() ? ink : "#c0c0c0"}>
                {t()}
              </Label>
            </Button>
          )}
        </Each>
      </View>
      <View class="flex-1 min-w-0">
        <View class="h-10 flex-row items-center justify-end px-2">
          <Action icon="close" glyphSize={14} label="Close settings" onPress={close} />
        </View>
        <Each of={tab() ? [tab()!] : []}>
          {(t) => (
            <Scroll class="flex-1" testID="settings-body">
              <View class="w-full max-w-[784px] self-center px-7 pb-10 gap-8">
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
