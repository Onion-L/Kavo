import { Image, linkedSignal, View } from "nsh";
import type { Project } from "../contracts";
import { Label } from "../controls";

const palettes = [
  ["#3B364D", "#D1C2FF"],
  ["#273947", "#BAD8FA"],
  ["#463222", "#F4CFAD"],
] as const;

export function projectInitial(name: string) {
  return Array.from(name.trim())[0]?.toUpperCase() || "?";
}

export function projectPalette(path: string) {
  const sum = Array.from(path).reduce((n, c) => n + c.charCodeAt(0), 0);
  return palettes[sum % palettes.length];
}

export function ProjectIcon(p: { project: Project; logo?: string; size?: number }) {
  const size = () => p.size ?? 17;
  const radius = () => Math.max(4, Math.round(size() * 0.28));
  const failed = linkedSignal(() => {
    void p.logo;
    return false;
  });
  const palette = () => projectPalette(p.project.path);
  return (
    <If
      when={!failed() ? p.logo : undefined}
      else={
        <View
          testID={"project-logo-default-" + p.project.id}
          class="items-center justify-center shrink-0"
          style={{
            width: size(),
            height: size(),
            borderRadius: radius(),
            backgroundColor: palette()[0],
          }}
        >
          <Label
            literal
            color={palette()[1]}
            size={Math.max(9, Math.round(size() * 0.64))}
            weight={600}
          >
            {projectInitial(p.project.name)}
          </Label>
        </View>
      }
    >
      {(src) => (
        <View
          testID={"project-logo-" + p.project.id}
          class="shrink-0 overflow-hidden"
          style={{
            width: size(),
            height: size(),
            borderRadius: radius(),
          }}
        >
          <Image
            src={src()}
            testID={"project-logo-image-" + p.project.id}
            class="size-full"
            style={{ objectFit: "contain", pointerEvents: "none" }}
            onError={() => failed.set(true)}
          />
        </View>
      )}
    </If>
  );
}
