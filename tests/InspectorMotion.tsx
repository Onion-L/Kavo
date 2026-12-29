import { mount } from "nsh";
import { Window } from "nsh/desktop";
import { createDaily } from "../components/workspace/daily";
import { Inspector } from "../components/workspace/daily/Inspector";

function Preview() {
  const app = createDaily();
  let reads = 0;
  app.read = async (_, path) => {
    const n = ++reads;
    await new Promise((resolve) => setTimeout(resolve, n === 3 ? 500 : 100));
    if (n === 5) throw new Error("文件已删除");
    return path + "-" + n;
  };
  void app.add("/work");
  return (
    <If when={app.chat()}>
      <Inspector width={344} reviewing={() => {}} app={app} chat={app.chat()!} close={() => {}} onBranch={() => {}} onExcerpt={() => false} />
    </If>
  );
}
mount(() => (
  <Window id="main" title="Preview">
    {Preview}
  </Window>
));
