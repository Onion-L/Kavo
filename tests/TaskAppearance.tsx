import { mount, View } from "nsh";
import { Window } from "nsh/desktop";
import { BackgroundTasks, TaskChips } from "../components/workspace/daily/BackgroundTasks";
import { GoalCard } from "../components/workspace/daily/GoalCard";
import { TaskPanel } from "../components/workspace/daily/TaskPanel";

const goal = () => ({ objective: "Example", status: "paused" as const, tokensUsed: 1, timeUsedSeconds: 0 });
const noop = () => {};

mount(() => (
  <Window id="main" title="Task appearance" defaultSize={{ width: 740, height: 720 }}>
    <View class="flex-1">
      <GoalCard goal={goal} busy={() => false} onCommand={noop} onEdit={noop} />
      <BackgroundTasks records={() => []} onOpen={noop} />
      <TaskChips goal={goal} running={() => 1} />
      <TaskPanel record={() => undefined} />
    </View>
  </Window>
));
