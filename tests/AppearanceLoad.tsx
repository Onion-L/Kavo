import { mount, signal, Text } from "nsh";
import { Window } from "nsh/desktop";
import { devicePreferences } from "../components/workspace/daily/preferences";
import { createAppearance } from "../components/workspace/daily/appearance";

mount(() => {
  const device = devicePreferences();
  const theme = createAppearance(device);
  const state = signal("loading");
  const light = theme.lightPalette();
  const dark = theme.darkPalette();
  void device.load().then(async () => {
    if (theme.lightPalette() !== light || theme.darkPalette() !== dark) return state.set("rebuilt");
    await device.update({ notifications: false, compactRows: !device.values().compactRows });
    if (theme.lightPalette() !== light || theme.darkPalette() !== dark) return state.set("unrelated");
    await device.update({ darkOverrides: { accent: "#123456" } });
    if (theme.darkPalette().accent !== "#123456" || theme.lightPalette() !== light) return state.set("stale");
    state.set("ready");
  });
  return <Window id="main" title="Appearance">{() => <Text>{state()}</Text>}</Window>;
});
