import { mount, signal, Text, View } from "nsh";
import { Window } from "nsh/desktop";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Input,
  Label,
  Progress,
  Select,
  Separator,
  Switch,
  Tab,
  Tabs,
  Textarea,
  Tooltip,
} from "./components/ui";

function Preview() {
  const advanced = signal(false);
  const name = signal("Kavo");
  const agent = signal<string | null>("codex");
  const enabled = signal(true);
  const confirm = signal(false);
  const notes = signal("");
  const dialog = signal(false);
  return (
    <View class="flex-1 items-center justify-center bg-background text-foreground p-6">
      <Card class="w-full max-w-[460px]" testID="card">
        <View class="flex-row items-center justify-between">
          <Text class="text-lg font-semibold">Project settings</Text>
          <Badge variant="secondary">Preview</Badge>
        </View>
        <Tabs accessibilityLabel="Settings">
          <Tab class="flex-1" selected={!advanced()} onPress={() => advanced.set(false)}>
            General
          </Tab>
          <Tab class="flex-1" selected={advanced()} onPress={() => advanced.set(true)}>
            Advanced
          </Tab>
        </Tabs>
        <If
          when={!advanced()}
          else={
            <View class="gap-3">
              <Label>Instructions</Label>
              <Textarea
                accessibilityLabel="Instructions"
                testID="notes"
                value={notes()}
                onChange={(e) => notes.set(e.value)}
                placeholder="Add project instructions…"
              />
              <Label>Context usage</Label>
              <Progress value={36} accessibilityLabel="Context usage" />
              <Button variant="destructive" disabled>
                Delete project
              </Button>
            </View>
          }
        >
          <View class="gap-2">
            <Label>Project name</Label>
            <Input
              accessibilityLabel="Project name"
              testID="name"
              value={name()}
              onChange={(e) => name.set(e.value)}
            />
          </View>
          <View class="gap-2">
            <Label>Default agent</Label>
            <Select
              accessibilityLabel="Default agent"
              value={agent()}
              onChange={(e) => agent.set(e.value)}
              items={[
                { value: "codex", title: "Codex" },
                { value: "kimi", title: "Kimi Code" },
              ]}
            />
          </View>
          <Separator />
          <Switch testID="resume" checked={enabled()} onChange={(e) => enabled.set(e.checked)}>
            Resume last session
          </Switch>
          <Checkbox testID="ask" checked={confirm()} onChange={(e) => confirm.set(e.checked)}>
            Ask before running commands
          </Checkbox>
        </If>
        <View class="flex-row items-center justify-end gap-2 pt-2">
          <Button
            variant="outline"
            onPress={() => {
              name.set("Kavo");
              agent.set("codex");
              enabled.set(true);
              confirm.set(false);
              notes.set("");
            }}
          >
            Reset
          </Button>
          <Button
            testID="review"
            disabled={!name().trim()}
            tooltip={<Tooltip>Preview changes</Tooltip>}
            onPress={() => dialog.set(true)}
          >
            Review
          </Button>
        </View>
      </Card>
      <Dialog open={dialog()} accessibilityLabel="Review" onOpenChange={(e) => dialog.set(e.open)}>
        <Text class="text-lg font-semibold">{name()}</Text>
        <Text class="text-sm">
          {agent() === "codex" ? "Codex" : "Kimi Code"} ·{" "}
          {enabled() ? "Resume last session" : "New session"}
        </Text>
        <Text class="text-sm">
          {confirm() ? "Ask before running commands" : "Run without prompting"}
        </Text>
        <If when={notes()}>
          <Text class="text-sm">{notes()}</Text>
        </If>
        <Text class="text-sm text-muted-foreground">Preview only. No changes will be saved.</Text>
        <Button class="self-end" onPress={() => dialog.set(false)}>
          Done
        </Button>
      </Dialog>
    </View>
  );
}

mount(() => (
  <Window id="ui" title="Kavo UI" defaultSize={{ width: 680, height: 600 }}>
    {Preview}
  </Window>
));
