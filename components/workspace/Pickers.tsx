import { menuCursor, ranked, rankedProjects } from "./menu";
import { computed, Scroll, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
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
  t,
  tones,
} from "./controls";
import { Tooltip } from "../ui";
import {
  Body,
  divider,
  field,
  Find,
  Item,
  NoResults,
  Pill,
  Popup,
  returnToComposer,
} from "./overlays";
import { noProject, codexModel, type Preview, type ChatModel } from "./preview";

const modeLabels = {
  readOnly: "Read only",
  confirm: "Confirm changes",
  autoEdit: "自动编辑",
  fullAccess: "Full access",
  auto: "Auto review",
  full: "Full access",
};
type Mode = keyof typeof modeLabels;
const modes: [Mode, string][] = [
  ["confirm", "Show a sample approval before replying."],
  ["auto", "Preview a reply without a manual decision."],
  ["full", "Skip the sample approval. No access is granted."],
];
const codexModes: [Mode, string][] = [
  ["readOnly", "Run in a read-only sandbox without escalation."],
  ["confirm", "Ask before edits and commands Codex does not trust."],
];
function modeIcon(mode: Mode) {
  return mode === "full" ? "lock" : mode === "auto" ? "eye" : "shield";
}
function modeTint(mode: Mode) {
  return mode === "full" ? "#ff9900" : mode === "auto" ? "#5da7ff" : undefined;
}
function Permissions(p: { app: Preview; compact: boolean }) {
  const open = signal(false),
    { chat } = p.app;
  const focus = returnToComposer();
  const options = () => (chat().live() ? codexModes : modes);
  const selected = () => (chat().live() ? chat().codex.mode() : chat().mode());
  const cursor = menuCursor(
    open,
    () => options().length,
    () => options().findIndex((m) => m[0] === selected()),
    (i) => choose(options()[i][0]),
    false,
  );
  function choose(mode: Mode) {
    if (chat().live()) {
      if (chat().running() || (mode !== "readOnly" && mode !== "confirm")) return;
      chat().codex.mode.set(mode);
    } else {
      if (mode === "readOnly" || mode === "autoEdit" || mode === "fullAccess") return;
      chat().mode.set(mode);
      p.app.defaultMode.set(mode);
    }
    open.set(false);
    focus();
  }
  return (
    <Popup
      label="Permissions"
      above
      open={open()}
      change={open.set}
      width={300}
      class="h-6 px-2 gap-[6px]"
      trigger={
        <>
          <If when={!p.compact}>
            <Icon name={modeIcon(selected())} color={modeTint(selected()) ?? muted} size={12} />
          </If>
          <Label size={12} weight={500} color={muted}>
            {p.compact ? "Simulation" : modeLabels[selected()]}
          </Label>
          <Icon name="down" size={12} color="#555555" />
        </>
      }
    >
      <Each of={options()}>
        {(m, i) => (
          <Item
            name={modeLabels[m()[0]]}
            icon={modeIcon(m()[0])}
            tint={modeTint(m()[0])}
            detail={m()[1]}
            active={cursor.active() === i()}
            onHover={() => cursor.active.set(i())}
            selected={selected() === m()[0]}
            onPress={() => choose(m()[0])}
          />
        )}
      </Each>
      <View class={divider} />
      <View class="px-2 pb-1">
        <Body size={11}>
          {chat().live()
            ? "This chat only · applies from the next turn"
            : "Applies to new previews. No commands will run."}
        </Body>
      </View>
    </Popup>
  );
}

function Branch(p: { app: Preview; compact: boolean }) {
  const { chat } = p.app,
    open = signal(false),
    query = signal(""),
    creating = signal(false);
  const branches = computed(() => [
    ...new Set([
      chat().branch(),
      "main",
      "develop",
      "fix/model-list",
      "feature/worktree",
      "origin/main",
      "v0.1.0",
      ...p.app
        .pref("branches-" + chat().project())
        .split("\n")
        .filter(Boolean),
    ]),
  ]);
  const focus = returnToComposer();
  const refs = computed(() => ranked(branches(), query()));
  const cursor = menuCursor(
    () => open() && !creating(),
    () => refs().length,
    () => refs().indexOf(chat().branch()),
    (i) => choose(refs()[i]),
  );
  const newName = signal("");
  const cancelCreate = () => {
    creating.set(false);
    newName.set("");
  };
  function dismiss() {
    if (creating()) cancelCreate();
    else {
      open.set(false);
      focus();
    }
  }
  const invalid = () =>
    creating() &&
    (!newName().trim() ||
      branches().includes(newName().trim()) ||
      /[\s~^:?*\\]|\.\./.test(newName().trim()));
  function choose(ref?: string) {
    if (!ref || invalid()) return;
    if (creating()) p.app.save("branches-" + chat().project(), [...branches(), ref].join("\n"));
    chat().branch.set(ref);
    open.set(false);
    focus();
  }
  return (
    <Popup
      above
      end
      label="Branch"
      escape={dismiss}
      open={open()}
      change={(v) => {
        open.set(v);
        query.set("");
        cancelCreate();
      }}
      width={320}
      class="h-6 px-2 gap-[6px]"
      trigger={
        <>
          <Icon name="branch" color={subtle} size={12} />
          <View style={{ maxWidth: p.compact ? 68 : 116 }}>
            <Label literal size={12} weight={500} color={muted}>
              {chat().branch()}
            </Label>
          </View>
          <Icon name="down" color={muted} size={12} />
        </>
      }
    >
      <If
        when={creating()}
        else={
          <>
            <Find
              placeholder="Search refs…"
              value={query()}
              set={(v) => {
                query.set(v);
                cursor.reset(v);
              }}
              submit={cursor.submit}
            />
            <View class={divider} />
            <Scroll ref={cursor.ref} class="max-h-[230px]">
              <Each of={refs()}>
                {(r, i) => (
                  <Item
                    active={cursor.active() === i()}
                    onHover={() => cursor.active.set(i())}
                    icon={r().startsWith("v") ? "tag" : "branch"}
                    literal
                    name={r()}
                    selected={chat().branch() === r()}
                    onPress={() => choose(r())}
                  />
                )}
              </Each>
              <If when={!refs().length}>
                <NoResults>No refs found.</NoResults>
              </If>
            </Scroll>
            <View class={divider} />
            <Item
              name="Create branch…"
              icon="plus"
              onPress={() => {
                newName.set(query());
                creating.set(true);
              }}
            />
          </>
        }
      >
        <View class="p-2 gap-2">
          <View class="flex-row items-center gap-1.5">
            <Action label="Select ref" icon="left" onPress={cancelCreate} />
            <Label weight={500}>Create branch</Label>
            <View class="flex-1" />
            <Label size={12} color={muted}>
              Preview only
            </Label>
          </View>
          <Input
            class={field}
            autoFocus
            testID="branch-name"
            placeholder={t("New branch name…")}
            value={newName()}
            onChange={(e) => newName.set(e.value)}
            onSubmit={() => choose(newName().trim())}
          />
          <If when={invalid() && newName()}>
            <Body color={tones().error}>Enter a valid, unused branch name.</Body>
          </If>
          <View class="flex-row items-center gap-1.5">
            <Label size={12} color={muted}>
              From branch
            </Label>
            <View
              class="flex-1 flex-row items-center gap-1"
              tooltip={
                chat().branch().length > 14 ? <Tooltip>{chat().branch()}</Tooltip> : undefined
              }
            >
              <Icon name="branch" size={13} />
              <Label literal middle flex size={12}>
                {chat().branch()}
              </Label>
            </View>
            <Pill
              primary
              label="Create"
              disabled={invalid()}
              onPress={() => choose(newName().trim())}
            />
          </View>
        </View>
      </If>
    </Popup>
  );
}
function ContextUsage(p: { app: Preview; compact: boolean }) {
  const open = signal(false);
  const { chat } = p.app;
  const pieces = [
    ["System prompt", 8],
    ["Tools", 14],
    ["Messages", 32],
    ["Tool results", 10],
  ] as const;
  return (
    <Popup
      above
      end
      label={p.compact ? "Chat details" : "Context usage"}
      width={318}
      open={open()}
      change={open.set}
      class="p-2"
      trigger={p.compact ? <Icon name="dots" size={14} /> : <Icon name="usage" size={12} />}
    >
      <View class="p-2 gap-2">
        <If when={p.compact && chat().project() !== noProject}>
          <View class="flex-row items-center gap-2">
            <Icon name="folder" size={14} />
            <Label flex>
              {chat().checkout() === "New worktree" ? "Worktree" : "Local checkout"}
            </Label>
            <Label size={12} color={muted}>
              Preview only
            </Label>
          </View>
          <Body>{p.app.projectName(chat().project()) + " · " + chat().branch()}</Body>
          <View class={divider} />
        </If>
        <View class="flex-row items-center">
          <Label weight={500} flex>
            Context Window
          </Label>
          <Label color={muted} size={12}>
            25%
          </Label>
        </View>
        <View class="h-[6px] flex-row rounded-full bg-[#d4d4d4] dark:bg-[#303030] overflow-hidden">
          <View class="w-1/4 bg-[#629fff] rounded-full" />
        </View>
        <Body>64k / 256k tokens</Body>
        <View class={divider} />
        <Each of={pieces}>
          {(pair) => (
            <View class="flex-row gap-2 items-center">
              <Label flex color={muted}>
                {pair()[0]}
              </Label>
              <Label size={12}>{pair()[1]}k</Label>
            </View>
          )}
        </Each>
        <View class={divider} />
        <Item
          name="Usage"
          icon="chart"
          onPress={() => {
            open.set(false);
            p.app.page.set("Usage");
          }}
        />
      </View>
    </Popup>
  );
}
export function Footer(p: { app: Preview; width: number }) {
  const { chat } = p.app;
  const compact = () => p.width < 600;
  return (
    <View class="h-5 mt-2 px-[10px] flex-row items-center">
      <If when={!chat().live()}>
        <View class="flex-row gap-1 items-center">
          <Icon name="eye" size={14} color={muted} />
          <Label size={12} color={muted} weight={500}>
            Preview · no execution
          </Label>
        </View>
      </If>
      <If
        when={chat().live() && chat().running()}
        else={<Permissions app={p.app} compact={!chat().live() && compact()} />}
      >
        <View class="flex-row items-center gap-1.5 px-2">
          <Icon name="shield" color={muted} size={12} />
          <Label size={12} color={muted}>
            {modeLabels[chat().codex.mode()]}
          </Label>
        </View>
      </If>
      <If when={chat().live()}>
        <View class="flex-row items-center gap-1.5 px-2 flex-1">
          <Label size={12} color={muted}>
            Codex CLI
          </Label>
          <Label size={12} literal color={subtle} flex>
            {p.app.path(chat().project())}
          </Label>
        </View>
      </If>
      <If
        when={
          !chat().live() && (!compact() || !chat().title()) && chat().project() !== noProject
        }
      >
        <If
          when={chat().title()}
          else={
            <Choices
              label="Checkout"
              above
              class="h-6 px-2 gap-[6px]"
              options={["Current checkout", "New worktree"].map((title, i) => ({
                title,
                icon: i ? "branch" : "folder",
                selected: chat().checkout() === (i ? "New worktree" : "Local checkout"),
                run: () => chat().checkout.set(i ? "New worktree" : "Local checkout"),
              }))}
            >
              <Icon name="folder" color={subtle} size={12} />
              <If when={!compact()}>
                <Label size={12} color={muted} weight={500}>
                  {chat().checkout() === "Local checkout" ? "Current checkout" : "New worktree"}
                </Label>
              </If>
              <Icon name="down" size={12} />
            </Choices>
          }
        >
          <View class="flex-row items-center px-2 gap-[6px]">
            <Icon name="folder" color={muted} size={12} />
            <Label size={12} weight={500} color={muted}>
              {chat().checkout() === "New worktree" ? "Worktree" : "Local checkout"}
            </Label>
          </View>
        </If>
      </If>
      <If when={!chat().live()}>
        <View class="flex-1" />
        <If when={chat().title()}>
          <ContextUsage app={p.app} compact={compact()} />
        </If>
      </If>
      <If when={!chat().live() && chat().project() !== noProject}>
        <Branch app={p.app} compact={compact()} />
      </If>
    </View>
  );
}
const effortRows = [
  ["Default", "Minimal", "Low", "Medium"],
  ["High", "X-High", "Max"],
];

export function ModelPicker(p: { app: Preview }) {
  const { chat } = p.app;
  const open = signal(false),
    query = signal("");
  type Option = ChatModel | { agent: "codex"; name: string; cli: string };
  const codex = () => chat().codex;
  const pending = () => codex().selected() !== codex().applied();
  const choices = computed(() => {
    const options: Option[] = [];
    if (!chat().title() || chat().live()) {
      options.push(
        codexModel,
        ...codex()
          .catalog()
          .map((cli) => ({ agent: "codex" as const, name: cli, cli })),
      );
    }
    if (!chat().title() || !chat().live()) {
      const agent = chat().title() ? chat().model().agent : "kimi";
      options.push(...p.app.previewModels().filter((m) => m.agent === agent));
    }
    return ranked(options, query(), (m) => m.name);
  });
  function selected(m: Option) {
    if ("cli" in m) return chat().live() && codex().selected() === m.cli;
    return m === chat().model() && (m !== codexModel || !codex().selected());
  }
  const cursor = menuCursor(
    open,
    () => choices().length,
    () => choices().findIndex(selected),
    choose,
  );
  function choose(i: number) {
    const model = choices()[i];
    if (!model) return;
    cursor.active.set(i);
    if ("cli" in model || model === codexModel) {
      chat().model.set(codexModel);
      codex().selected.set("cli" in model ? model.cli : "");
      chat().plan.set(false);
      chat().checkout.set("Local checkout");
    } else chat().model.set(model);
  }
  async function loadModels() {
    const target = chat();
    const path = p.app.path(target.project());
    if (!p.app.checkProject(target.project())) {
      open.set(false);
      return;
    }
    try {
      const count = await target.codex.loadModels(path, p.app.pref("cli-Codex", "codex"));
      if (target === chat() && count === 0) p.app.notify("No models found");
    } catch (e) {
      if (target === chat()) p.app.notify(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Popup
      above
      end
      label="Model"
      class="h-8 px-[10px] gap-[6px]"
      width={332}
      open={open()}
      change={(v) => {
        query.set("");
        open.set(v);
      }}
      trigger={
        <>
          <Icon name={chat().model().agent} color={muted} />
          <Label literal size={12} weight={500} color="#d6d6d6">
            {chat().live()
              ? pending()
                ? codex().selected() || "Codex"
                : codex().model() || "Codex"
              : chat().model().name}
          </Label>
          <Label size={12} weight={500} color="#c7c7c7">
            {chat().live()
              ? pending()
                ? "Next turn"
                : codex().model()
                  ? ""
                  : "Default"
              : chat().effort()}
          </Label>
        </>
      }
    >
      <View class="flex-row items-center">
        <View class="flex-1">
          <Find
            placeholder="Search models…"
            value={query()}
            set={(v) => {
              query.set(v);
              cursor.reset(v);
            }}
            submit={cursor.submit}
          />
        </View>
        <Action
          icon="settings"
          label="Configure provider"
          glyphSize={15}
          onPress={() => {
            open.set(false);
            p.app.settings.set("Providers");
          }}
        />
      </View>
      <View class={divider} />
      <Scroll ref={cursor.ref} class="max-h-[165px]">
        <Each of={choices()}>
          {(m, i) => (
            <Item
              active={cursor.active() === i()}
              onHover={() => cursor.active.set(i())}
              name={m().name}
              literal
              icon={m().agent}
              meta={
                m() === codexModel ? "CLI default model" : "cli" in m() ? "Codex" : "Preview only"
              }
              selected={selected(m())}
              onPress={() => choose(i())}
            />
          )}
        </Each>
        <If when={!choices().length}>
          <NoResults>No models found</NoResults>
        </If>
      </Scroll>
      <If when={chat().live()}>
        <View class={divider} />
        <Item
          name={
            codex().loading()
              ? "Loading models…"
              : codex().catalog().length
                ? "Refresh Codex models"
                : "Load Codex models"
          }
          icon="refresh"
          onPress={loadModels}
        />
      </If>
      <If when={!chat().live() && choices().length}>
        <View class={divider} />
        <View class="px-2 py-1">
          <Label size={12} color={muted} weight={500}>
            Reasoning
          </Label>
        </View>
        <Each of={effortRows}>
          {(levels) => (
            <View class="flex-row gap-0.5">
              <Each of={levels()}>
                {(level) => (
                  <Button
                    accessibilityLabel={t(level())}
                    class={row + " flex-1 h-[30px] gap-1 justify-center"}
                    selected={chat().effort() === level()}
                    selectedStyle={{ backgroundColor: selectionColor("#ffffff1c") }}
                    onPress={() => chat().effort.set(level())}
                  >
                    <If when={chat().effort() === level()}>
                      <Icon name="check" size={12} color={ink} />
                    </If>
                    <Label size={12} weight={chat().effort() === level() ? 500 : 400}>
                      {level()}
                    </Label>
                  </Button>
                )}
              </Each>
            </View>
          )}
        </Each>
      </If>
    </Popup>
  );
}
export function ProjectSelect(p: { app: Preview }) {
  const { chat } = p.app;
  const open = signal(false),
    query = signal("");
  const focus = returnToComposer();
  const projects = computed(() =>
    rankedProjects(
      p.app.projects().filter((n) => n !== noProject),
      query(),
      p.app.path,
      p.app.projectName,
    ),
  );
  const cursor = menuCursor(
    open,
    () => projects().length,
    () => projects().indexOf(chat().project()),
    (i) => select(projects()[i]),
    true,
    48,
  );
  function select(n?: string) {
    if (!n) return;
    if (n !== chat().project()) {
      chat().codex.resetModels();
      chat().project.set(n);
      chat().branch.set("main");
      chat().checkout.set("Local checkout");
    }
    open.set(false);
    focus();
  }
  return (
    <Popup
      label="Project"
      open={open()}
      change={(v) => {
        query.set("");
        open.set(v);
      }}
      width={328}
      class="h-7 px-2 ml-[10px] mb-1 self-start max-w-[90%] gap-[6px]"
      trigger={
        <>
          <Icon name="folder" size={12} color={subtle} />
          <View
            class="max-w-[90%]"
            tooltip={
              !open() && p.app.path(chat().project()) ? (
                <Tooltip>{p.app.path(chat().project())}</Tooltip>
              ) : undefined
            }
          >
            <Label
              literal={chat().project() !== noProject}
              middle
              size={12}
              color={muted}
              weight={500}
            >
              {p.app.projectName(chat().project())}
            </Label>
          </View>
          <Icon name="down" size={12} color={subtle} />
        </>
      }
    >
      <Find
        label="Search projects…"
        placeholder="Project name or path…"
        value={query()}
        set={(v) => {
          query.set(v);
          cursor.reset(v);
        }}
        submit={cursor.submit}
      />
      <View class={divider} />
      <Scroll ref={cursor.ref} class="max-h-[192px]">
        <Each of={projects()}>
          {(n, i) => (
            <Item
              active={cursor.active() === i()}
              onHover={() => cursor.active.set(i())}
              name={p.app.projectOption(n())}
              icon="folder"
              literal
              path={p.app.path(n())}
              selected={n() === chat().project()}
              onPress={() => select(n())}
            />
          )}
        </Each>
      </Scroll>
      <If when={!projects().length}>
        <NoResults>No projects match.</NoResults>
      </If>
      <View class={divider} />
      <Item
        name="No project"
        icon="dashed"
        selected={chat().project() === noProject}
        onPress={() => select(noProject)}
      />
      <Item
        name="New project…"
        icon="plus"
        onPress={() => {
          open.set(false);
          p.app.picker.set("folders");
        }}
      />
    </Popup>
  );
}
