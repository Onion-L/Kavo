import { computed, keymap, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { Project } from "../contracts";
import { Action, Label, muted, themePalette, tones } from "../controls";
import { isStandalone, moveBlocker, type Chat, type SessionAnchor } from "../daily";
import { menuCursor, ranked } from "../menu";
import { Body, Find, Item, NoResults, Pill } from "../overlays";
import { displayText } from "../themeBridge";
import { SettingSwitch } from "./AppearanceControls";
import { PickerDialog, pickerHeader } from "./Folders";
import type { Navigation } from "./Navigation";
import { ProjectIcon } from "./ProjectIcon";
import { sessionTitle } from "./SessionInbox";

export type MoveTarget = { move: Chat; project?: Project; anchor?: SessionAnchor };

export function MoveSessionDialog(p: { nav: Navigation; target: MoveTarget; height: number }) {
  const { nav, target } = p;
  const { app } = nav;
  const chat = target.move;
  const query = signal("");
  const failed = signal("");
  const restartOpenCode = signal(false);
  const hasOpenCode = () => chat.codex.harness() === "opencode" ? !!chat.codex.threadId()
    : chat.log.bindings.some((b) => b.harness === "opencode" && b.threadId);
  const disabled = () => app.managing() || !!moveBlocker(chat) || (hasOpenCode() && !restartOpenCode());
  const issue = () => moveBlocker(chat) || failed();
  const projects = app.projects().filter((project) => project !== chat.project);
  if (target.project) projects.sort((a, b) => Number(b === target.project) - Number(a === target.project));
  const matches = computed(() => ranked(projects, query(), (project) => project.name + "\n" + project.path));
  const cursor = menuCursor(() => true, () => matches().length, () => 0, (i) => void confirm(matches()[i]));
  const destination = () => matches()[cursor.active()];
  const position = () => {
    if (!destination()) return "";
    if (!target.anchor || destination() !== target.project) return "放在项目会话列表顶部";
    return "放在「" + sessionTitle(target.anchor.chat) + "」" + (target.anchor.after ? "之后" : "之前");
  };
  const impact = () => [
    "保留对话和草稿，不移动文件。",
    chat.pinned() && "会话将取消置顶。",
    ["autoEdit", "fullAccess"].includes(chat.codex.mode()) && "权限将改为逐次确认。",
    chat.codex.harness() !== "opencode" && chat.codex.threadId() && "下次发送将在新目录续接原线程，无法续接时停止发送。",
    (chat.log.before() || chat.log.turns.length) && "原目录的文件恢复点将失效。",
    hasOpenCode() && "OpenCode 的原线程绑定旧目录，无法直接跨项目续接。",
  ].filter(Boolean).join("");
  function close() {
    if (!app.managing() && nav.modal() === target) nav.close();
  }
  async function confirm(project: Project) {
    if (!project || disabled() || nav.modal() !== target) return;
    failed.set("");
    const placed = await app.placeSession(chat, project, project === target.project ? target.anchor : undefined, restartOpenCode());
    if (nav.modal() !== target) return;
    if (!placed) {
      failed.set(app.error() || app.unsaved() || "会话或项目已变化，请重新选择。");
      return;
    }
    nav.filter.set("All");
    nav.reveal(placed);
    close();
  }
  keymap.bind("escape", close, { when: "always", overFocused: true });
  return (
    <PickerDialog title="移至项目…" height={p.height} close={close}>
      <View class="flex-row items-center gap-3 pt-3 pl-4 pr-2">
        <Label size={15} weight={500}>移至项目</Label>
        <Label literal flex color={muted}>{sessionTitle(chat)}</Label>
        <Action label="关闭" icon="close" onPress={close} />
      </View>
      <View class="px-4 pt-1">
        <Label literal middle color={muted} size={12}>
          {"当前项目  " + (isStandalone(chat.project) ? "No project" : displayText(chat.project.path))}
        </Label>
      </View>
      <View class={pickerHeader}>
        <View class="flex-1">
          <Find id="move-project-search" placeholder="Project name or path…" value={query()}
            set={(v) => { query.set(v); cursor.reset(v); }} submit={cursor.submit} />
        </View>
      </View>
      <Scroll style={{ maxHeight: Math.max(88, Math.min(254, p.height - (hasOpenCode() ? 370 : 300))) }}>
        <View class="p-1.5">
          <Each of={matches()}>
            {(project, i) => (
              <Item
                id={"move-to-" + project().id}
                name={project().name}
                path={displayText(project().path)}
                literal
                leading={<ProjectIcon project={project()} logo={app.projectLogo(project())} size={18} />}
                rowRef={(node) => cursor.row(i(), node)}
                active={cursor.active() === i()}
                selected={cursor.active() === i()}
                onPress={() => cursor.active.set(i())}
              />
            )}
          </Each>
          <If when={!matches().length}>
            <NoResults>{projects.length ? "No projects match." : "请先在侧栏添加其他项目。"}</NoResults>
          </If>
        </View>
      </Scroll>
      <View class="gap-3 border-t border-line px-4 py-3">
        <Body color={issue() ? tones().error : muted}>
          {issue() || impact()}
        </Body>
        <If when={hasOpenCode() && !moveBlocker(chat)}>
          <View class="flex-row items-center gap-2">
            <Label flex size={12.5}>允许 OpenCode 下次用对话摘录开启新线程</Label>
            <SettingSwitch label="允许 OpenCode 使用摘录" testID="move-opencode"
              value={restartOpenCode()} onChange={restartOpenCode.set} disabled={app.managing()} />
          </View>
        </If>
        <View class="flex-row items-center gap-2">
          <Label literal flex middle size={12} color={muted}>{position()}</Label>
          <Pill label="取消" onPress={close} disabled={app.managing()} />
          <Button testID="confirm-move" accessibilityLabel="移动" onPress={cursor.submit}
            class="h-[30px] px-4 items-center justify-center rounded-lg bg-primary hover:opacity-90 disabled:opacity-40"
            disabled={disabled() || !destination()}>
            <Label size={12.5} weight={500} color={themePalette().onPrimary}>移动</Label>
          </Button>
        </View>
      </View>
    </PickerDialog>
  );
}
