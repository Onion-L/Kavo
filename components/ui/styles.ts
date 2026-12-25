// NSH resolves later classes last. Keep the caller's classes at the end.
export function cn(...parts: (string | null | undefined | false)[]) {
  return parts.filter(Boolean).join(" ");
}

export const focus = "focus-visible:ring-2 focus-visible:ring-ring/60";
export const control = "flex-row items-center gap-2 text-sm font-medium disabled:opacity-50";
export const field =
  "rounded-md border border-input bg-background px-3 text-sm text-foreground focus:border-ring focus:ring-2 focus:ring-ring/30";

export const tones = {
  default: "bg-primary text-primary-foreground",
  secondary: "bg-secondary text-secondary-foreground",
  outline: "border border-border bg-background text-foreground",
  destructive: "bg-destructive text-white",
};
