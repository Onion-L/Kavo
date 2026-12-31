import { LocalStore } from "kavo-native";
import type { Recovery, Snapshot } from "../components/workspace/contracts";

export function isolatedStore() {
  if (!LocalStore.isTestStore()) throw new Error("Use sh tests/test.sh for an isolated SQLite directory");
  const load = async (): Promise<Recovery> => JSON.parse(await LocalStore.load());
  return {
    load,
    async seed(snapshot: Snapshot) {
      if ((await load()).snapshot) throw new Error("Expected an empty test store");
      await LocalStore.save(JSON.stringify(snapshot));
    },
    exportHistory: () => LocalStore.exportHistory(),
    saveChanges: (json: string) => LocalStore.saveChanges(json),
  };
}
