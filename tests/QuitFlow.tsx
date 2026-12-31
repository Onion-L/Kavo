import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import { Button } from "nsh/base";
import { createQuit, QuitDialog } from "../components/workspace/daily/Quit";

mount(() => {
  const active = signal(false);
  const writes = signal(0);
  const stops = signal(0);
  async function flush() {
    writes.update((n) => n + 1);
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
    return true;
  }
  const quit = createQuit({
    ready: () => true,
    unsaved: () => "",
    initialized: Promise.resolve(),
    active,
    saveOnClose: flush,
    saveConflict: () => false,
    stopAll: async () => {
      stops.update((n) => n + 1);
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
      active.set(false);
      return flush();
    },
  });
  return (
    <Window
      id="main"
      title="Exit"
      open={quit.open()}
      closeOnPress={!quit.pending()}
      onOpenChange={(e) => {
        if (!e.open) void quit.closeWindow();
      }}
    >
      {() => (
        <View class="flex-1">
          <Button onPress={() => active.set(true)}>
            <Text>start</Text>
          </Button>
          <Button
            onPress={() => {
              active.set(true);
              setTimeout(() => active.set(false), 800);
            }}
          >
            <Text>short</Text>
          </Button>
          <Text>{active() ? "active" : "idle"}</Text>
          <Text>{"writes=" + writes() + ",stops=" + stops()}</Text>
          <If when={quit.pending()}>
            <QuitDialog quit={quit} />
          </If>
        </View>
      )}
    </Window>
  );
});
