import { split, View } from "nsh";
import {
  Checkbox as BaseCheckbox,
  Input as BaseInput,
  Switch as BaseSwitch,
  type CheckboxProps,
  type InputProps,
  type SwitchProps,
} from "nsh/base";
import { cn, control, field, focus } from "./styles";
import { content } from "./content";

const input = cn(field, "placeholder:text-muted-foreground");

export function Input(props: InputProps) {
  const [local, rest] = split(props, ["class"]);
  return <BaseInput {...rest} class={cn(input, "h-9", local.class)} />;
}

export type TextareaProps = Omit<InputProps, "multiline">;

export function Textarea(props: TextareaProps) {
  const [local, rest] = split(props, ["class"]);
  return <BaseInput {...rest} multiline class={cn(input, "h-24 py-2", local.class)} />;
}

export function Checkbox(props: CheckboxProps) {
  const [local, rest] = split(props, ["class", "indicatorClass", "indicator", "children"]);
  return (
    <BaseCheckbox
      {...rest}
      class={cn(control, focus, "rounded text-foreground", local.class)}
      indicatorClass={cn(
        "size-4 items-center justify-center rounded-[4px] border border-input text-primary-foreground",
        (props.checked || props.indeterminate) && "bg-primary border-primary",
        props.invalid && "border-destructive",
        local.indicatorClass,
      )}
      indicator={
        local.indicator ??
        (props.indeterminate ? (
          <View class="w-2 h-[2px] bg-primary-foreground" />
        ) : props.checked ? (
          <View class="w-[5px] h-[9px] mb-[2px] rotate-45 border-b-2 border-r-2 border-primary-foreground" />
        ) : null)
      }
    >
      {content(local.children)}
    </BaseCheckbox>
  );
}

export function Switch(props: SwitchProps) {
  const [local, rest] = split(props, ["class", "trackClass", "thumbClass", "children"]);
  return (
    <BaseSwitch
      {...rest}
      class={cn(control, focus, "rounded-full text-foreground", local.class)}
      trackClass={cn(
        "h-5 w-9 rounded-full p-[2px] motion-safe:transition-colors motion-safe:duration-150",
        props.checked ? "bg-primary" : "bg-input",
        local.trackClass,
      )}
      thumbClass={cn(
        "size-4 rounded-full bg-background origin-left motion-safe:transition-transform motion-safe:duration-150 motion-safe:active:scale-x-115",
        props.checked && "translate-x-4 origin-right",
        local.thumbClass,
      )}
    >
      {content(local.children)}
    </BaseSwitch>
  );
}
