import { split } from "nsh";
import {
  Dialog as BaseDialog,
  Tooltip as BaseTooltip,
  type DialogProps,
  type TooltipProps,
} from "nsh/base";
import { cn } from "./styles";
import { content } from "./content";

export function Dialog(props: DialogProps) {
  const [local, rest] = split(props, ["class", "backdropClass", "animation", "children"]);
  return (
    <BaseDialog
      {...rest}
      animation={local.animation ?? "fade"}
      class={cn(
        "w-[420px] max-w-[90%] gap-4 rounded-xl border border-border bg-background p-6 text-foreground shadow-lg",
        local.class,
      )}
      backdropClass={cn("bg-black/45", local.backdropClass)}
    >
      {content(local.children)}
    </BaseDialog>
  );
}

export function Tooltip(props: TooltipProps) {
  const [local, rest] = split(props, ["class", "children"]);
  return (
    <BaseTooltip
      {...rest}
      class={cn("rounded-md bg-foreground px-3 py-1.5 text-xs text-background", local.class)}
    >
      {content(local.children)}
    </BaseTooltip>
  );
}
