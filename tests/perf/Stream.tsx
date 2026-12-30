import { mount, untracked, View } from "nsh";
import { Button } from "nsh/base";
import { Window } from "nsh/desktop";
import { Label } from "../../components/workspace/controls";
import { createPreview } from "../../components/workspace/preview";
import { Transcript } from "../../components/workspace/Transcript";

function Stream() {
  const app = createPreview();
  const chat = untracked(() => app.newChat("Kavo"));
  const blocks = {
    prose: "## Progress\n\n**Markdown** and [links](https://example.org) with `inline` text.\n\n".repeat(24),
    code: "```ts\n" + "const sum = (a: number, b: number) => a + b;\n".repeat(100) + "```\n\n",
    long: "Streaming output with **emphasis**. ".repeat(1000),
  };
  let n = 0;
  function update(key: keyof typeof blocks) {
    n++;
    chat.messages.set([{ kind: "user", text: "Run" }, { kind: "reply", text: blocks[key] + "x".repeat(n) }]);
  }
  chat.codex.status.set("working");
  return <View class="flex-1">
    <Transcript app={app} chat={chat} />
    <View class="flex-row h-10">
      <Each of={Object.keys(blocks) as (keyof typeof blocks)[]}>
        {key => <Button onPress={() => update(key())}><Label>{key()}</Label></Button>}
      </Each>
    </View>
  </View>;
}

mount(() => <Window id="main" title="Stream">{Stream}</Window>);
