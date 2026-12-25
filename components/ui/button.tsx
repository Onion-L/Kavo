import { split } from "nsh";
import { Button as BaseButton, type ButtonProps as BaseButtonProps } from "nsh/base";
import { cn, control, focus, tones } from "./styles";
import { content } from "./content";

const variants = {
  default: cn(tones.default, "hover:bg-primary/90"),
  secondary: cn(tones.secondary, "hover:bg-secondary/80"),
  outline: cn(tones.outline, "hover:bg-accent hover:text-accent-foreground"),
  destructive: cn(tones.destructive, "hover:bg-destructive/90"),
  ghost: "text-foreground hover:bg-accent hover:text-accent-foreground",
  link: "text-primary hover:underline",
};

const sizes = {
  sm: "h-8 px-3 text-xs",
  default: "h-9 px-4",
  lg: "h-10 px-6",
  icon: "size-9",
};

export interface ButtonProps extends BaseButtonProps {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
}

export function Button(props: ButtonProps) {
  const [local, rest] = split(props, ["variant", "size", "class", "children"]);
  return (
    <BaseButton
      {...rest}
      class={cn(
        control,
        focus,
        "justify-center rounded-md active:opacity-80",
        variants[local.variant ?? "default"],
        sizes[local.size ?? "default"],
        local.class,
      )}
    >
      {content(local.children)}
    </BaseButton>
  );
}
