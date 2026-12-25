import { Text, type JSX } from "nsh";

// NSH views only render strings inside Text. Leave icons and custom nodes intact.
export function content(child: JSX.Element): JSX.Element {
  if (typeof child === "function") return () => content(child());
  if (Array.isArray(child)) return child.map(content);
  if (typeof child === "string" || typeof child === "number") return <Text>{child}</Text>;
  return child;
}
