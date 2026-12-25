import { cleanup, Image, keymap, Scroll, signal, View } from "nsh";
import { Button, Dialog } from "nsh/base";
import { Action, Label, muted } from "./controls";
import type { Preview } from "./preview";

export function LocalImage(p: { file: File; small?: boolean; zoom?: number }) {
  const src = URL.createObjectURL(p.file);
  cleanup(() => URL.revokeObjectURL(src));
  const error = signal(false);
  return (
    <If when={!error()} else={<Label color={muted}>Image unavailable</Label>}>
      <Image
        src={src}
        onError={() => error.set(true)}
        style={
          p.small
            ? { width: 64, height: 52, borderRadius: 8, objectFit: "cover" }
            : { width: (p.zoom ?? 1) * 784, height: (p.zoom ?? 1) * 520, objectFit: "contain" }
        }
      />
    </If>
  );
}
export function Images(p: { files: File[]; app: Preview; remove?: (file: File) => void }) {
  return (
    <View class="flex-row gap-2 flex-wrap">
      <Each of={p.files}>
        {(file, i) => (
          <View>
            <Button
              accessibilityLabel={file().name}
              onPress={() => p.app.gallery.set({ files: p.files, index: i() })}
            >
              <LocalImage file={file()} small />
            </Button>
            <If when={p.remove}>
              <View class="absolute top-0 right-0 bg-black/60 rounded-full">
                <Action
                  label={"Remove " + file().name}
                  icon="close"
                  size={18}
                  glyphSize={12}
                  onPress={() => p.remove?.(file())}
                />
              </View>
            </If>
          </View>
        )}
      </Each>
    </View>
  );
}
export function Gallery(p: { files: File[]; index: number; close: () => void }) {
  const current = signal(p.index),
    zoom = signal(1);
  const move = (n: number) => {
    current.update((i) => (i + n + p.files.length) % p.files.length);
    zoom.set(1);
  };
  const scale = (n: number) => zoom.update((v) => Math.min(4, Math.max(0.25, v + n)));
  keymap.bind({
    left: () => move(-1),
    right: () => move(1),
    "1": () => zoom.set(1),
    "-": () => scale(-0.25),
    "=": () => scale(0.25),
  });
  return (
    <Dialog
      open
      animation="fade"
      class="m-auto w-[92%] h-[90%] rounded-xl bg-[#0d0d0d] p-3 gap-2"
      backdropClass="bg-black/80"
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
    >
      <View class="flex-row items-center gap-2">
        <Label flex>{p.files[current()].name}</Label>
        <Action icon="minus" label="Zoom out" onPress={() => scale(-0.25)} />
        <Button onPress={() => zoom.set(1)}>
          <Label>{Math.round(zoom() * 100)}%</Label>
        </Button>
        <Action icon="plus" label="Zoom in" onPress={() => scale(0.25)} />
        <Action icon="close" label="Close image" onPress={p.close} />
      </View>
      <Scroll class="flex-1">
        <Scroll horizontal>
          <Each of={[p.files[current()]]}>
            {(file) => <LocalImage file={file()} zoom={zoom()} />}
          </Each>
        </Scroll>
      </Scroll>
      <If when={p.files.length > 1}>
        <View class="self-center flex-row items-center gap-2">
          <Action icon="left" label="Previous image" onPress={() => move(-1)} />
          <Label>
            {current() + 1} / {p.files.length}
          </Label>
          <Action icon="right" label="Next image" onPress={() => move(1)} />
        </View>
      </If>
    </Dialog>
  );
}
