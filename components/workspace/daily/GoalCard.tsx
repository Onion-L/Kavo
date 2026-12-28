import { displayText } from "../themeBridge";
import { Text, View } from "nsh";
import { Action, appearance, font, Icon, t, selectionColor, tones } from "../controls";
import { goalControls, goalStatusLabel, goalTokens, type Goal } from "./goal";
import { taskDuration } from "./tasks";

/** As T3 Code presents a goal's usage: tokens, then the time once it reaches a minute. */
export function goalUsage(goal: Goal, chinese: boolean) {
  const parts: string[] = [];
  if (goal.tokensUsed > 0) {
    const used = goalTokens(goal.tokensUsed);
    parts.push(goal.tokenBudget ? `${used} / ${goalTokens(goal.tokenBudget)} tokens` : `${used} tokens`);
  }
  if (goal.timeUsedSeconds >= 60) parts.push(taskDuration(goal.timeUsedSeconds * 1000, chinese));
  return parts.join(" · ");
}

/** The thread's goal above the editor: its objective, and the controls that change it. */
export function GoalCard(p: {
  goal: () => Goal | undefined;
  busy: () => boolean;
  onCommand: (text: string) => void;
  onEdit: () => void;
}) {
  return (
    <If when={p.goal()}>
      {(goal) => {
        const controls = () => goalControls(goal(), p.busy());
        const usage = () => goalUsage(goal(), appearance().chinese());
        const action = { glyphSize: 16, size: 27.5 } as const;
        return (
          <View
            testID="goal-card"
            class="select-none"
            style={{
              borderWidth: 0.5,
              borderColor: selectionColor("#ffffff1c"),
              borderRadius: 12,
              backgroundColor: tones().codeBg,
              marginHorizontal: 4,
              paddingLeft: 16,
              paddingRight: 18.5,
              paddingTop: 13.5,
              paddingBottom: 15.6,
              marginBottom: 4.5,
            }}
          >
            <View class="flex-row items-center" style={{ height: 28, marginRight: -6.75 }}>
              <Icon name="goal" size={16} color={tones().ink} />
              <Text style={{ fontFamily: font.regular, fontSize: 14, fontWeight: 500, color: tones().ink, marginLeft: 8.5 }}>
                {t("Goal")}
              </Text>
              <If when={usage()}>
                {(usage) => (
                  <Text style={{ fontFamily: font.regular, fontSize: 13, color: tones().muted, marginLeft: 6 }}>
                    {"· " + usage()}
                  </Text>
                )}
              </If>
              <View class="flex-1" />
              <Action label="Edit goal" icon="pen" {...action} onPress={p.onEdit} />
              <Action
                label="Pause goal"
                icon="pause"
                {...action}
                glyphSize={14}
                dim={false}
                disabled={!controls().pause}
                onPress={() => p.onCommand("/goal pause")}
              />
              <Action
                label="Resume goal"
                icon="power"
                {...action}
                glyphSize={15}
                dim={false}
                disabled={!controls().resume}
                onPress={() => p.onCommand("/goal resume")}
              />
              <Action label="Clear goal" icon="close" {...action} onPress={() => p.onCommand("/goal clear")} />
            </View>
            <Text
              testID="goal-objective"
              style={{ fontFamily: font.regular, fontSize: 14, lineHeight: 20.5, color: tones().ink, marginTop: 6.5 }}
            >
              {displayText(goal().objective)}
            </Text>
          </View>
        );
      }}
    </If>
  );
}

export const goalStatusLabelOf = (goal: Goal) => goalStatusLabel(goal.status, appearance().chinese());
