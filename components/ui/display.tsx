import { split, Text, View, type TextProps, type ViewProps } from "nsh";
import { Progress as BaseProgress, type ProgressProps } from "nsh/base";
import { cn, tones } from "./styles";
import { content } from "./content";

export function Label(props: TextProps) {
  const [local, rest] = split(props, ["class", "children"]);
  return (
    <Text {...rest} class={cn("text-sm font-medium text-foreground", local.class)}>
      {local.children}
    </Text>
  );
}

export interface BadgeProps extends ViewProps {
  variant?: keyof typeof tones;
}

export function Badge(props: BadgeProps) {
  const [local, rest] = split(props, ["variant", "class", "children"]);
  return (
    <View
      {...rest}
      class={cn(
        "flex-row items-center justify-center gap-1 rounded-full h-5 px-2 text-xs font-medium",
        tones[local.variant ?? "default"],
        local.class,
      )}
    >
      {content(local.children)}
    </View>
  );
}

export function Card(props: ViewProps) {
  const [local, rest] = split(props, ["class", "children"]);
  return (
    <View
      {...rest}
      class={cn(
        "rounded-xl border border-border bg-card text-card-foreground p-6 gap-4",
        local.class,
      )}
    >
      {content(local.children)}
    </View>
  );
}

export interface SeparatorProps extends ViewProps {
  orientation?: "horizontal" | "vertical";
}

export function Separator(props: SeparatorProps) {
  const [local, rest] = split(props, ["orientation", "class", "children"]);
  return (
    <View
      {...rest}
      class={cn(
        "self-stretch bg-border",
        local.orientation === "vertical" ? "w-px" : "h-px",
        local.class,
      )}
    >
      {content(local.children)}
    </View>
  );
}

export function Progress(props: ProgressProps) {
  const [local, rest] = split(props, ["trackClass", "indicatorClass", "children"]);
  return (
    <BaseProgress
      {...rest}
      trackClass={cn("h-2 rounded-full bg-primary/15 overflow-hidden", local.trackClass)}
      indicatorClass={cn(
        "h-full rounded-full bg-primary",
        props.indeterminate && "w-1/3",
        local.indicatorClass,
      )}
    >
      {content(local.children)}
    </BaseProgress>
  );
}
