import { signal, split, Text, View } from "nsh";
import { Select as BaseSelect, type SelectProps as BaseSelectProps } from "nsh/base";
import { cn, field, focus } from "./styles";

export interface SelectProps extends BaseSelectProps {
  triggerClass?: string;
}

export function Select(props: SelectProps) {
  const [local, rest] = split(props, [
    "trigger",
    "triggerClass",
    "popupClass",
    "itemClass",
    "groupClass",
    "searchClass",
    "onChange",
    "clearButton",
    "clearButtonClass",
  ]);
  // The native list owns selection. Its custom trigger needs the title for uncontrolled usage.
  const current = signal(props.defaultValue);
  const value = () => (props.value === undefined ? current() : props.value);
  const title = () => props.items?.find((item) => item.value === value())?.title;
  return (
    <BaseSelect
      {...rest}
      onChange={(event) => {
        if (props.value === undefined) current.set(event.value);
        local.onChange?.(event);
      }}
      trigger={
        local.trigger ?? (
          <View
            class={cn(
              field,
              focus,
              "h-9 flex-row items-center gap-2 disabled:opacity-50",
              props.cleanable && "pr-9",
              local.triggerClass,
            )}
          >
            <Text class={cn("flex-1 truncate", title() === undefined && "text-muted-foreground")}>
              {title() ?? props.placeholder}
            </Text>
            <View class="size-2 mr-1 mb-1 rotate-45 border-b border-r border-muted-foreground" />
          </View>
        )
      }
      popupClass={cn("rounded-md border border-border bg-popover p-1 shadow-md", local.popupClass)}
      itemClass={cn(
        "h-8 justify-center px-2 text-sm text-popover-foreground rounded-sm focus:bg-accent selected:font-semibold disabled:opacity-50",
        local.itemClass,
      )}
      groupClass={cn("px-2 py-1 text-xs text-muted-foreground", local.groupClass)}
      searchClass={cn(field, "h-8 mb-1", local.searchClass)}
      clearButton={local.clearButton ?? <Text class="text-muted-foreground">×</Text>}
      clearButtonClass={cn(
        "absolute right-1 top-1 size-7 items-center justify-center",
        local.clearButtonClass,
      )}
    />
  );
}
