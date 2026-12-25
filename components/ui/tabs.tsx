import { split } from "nsh";
import { Tab as BaseTab, Tabs as BaseTabs, type TabProps, type TabsProps } from "nsh/base";
import { cn, control, focus } from "./styles";
import { content } from "./content";

export function Tabs(props: TabsProps) {
  const [local, rest] = split(props, ["class", "children"]);
  return (
    <BaseTabs
      {...rest}
      class={cn(
        "gap-1 rounded-lg p-1 bg-muted",
        props.orientation === "vertical" ? "flex-col" : "flex-row",
        local.class,
      )}
    >
      {local.children}
    </BaseTabs>
  );
}

export function Tab(props: TabProps) {
  const [local, rest] = split(props, ["class", "children"]);
  return (
    <BaseTab
      {...rest}
      class={cn(
        control,
        focus,
        "h-7 px-3 justify-center rounded-md text-muted-foreground hover:text-foreground",
        props.selected && "bg-background text-foreground shadow-sm",
        local.class,
      )}
    >
      {content(local.children)}
    </BaseTab>
  );
}
