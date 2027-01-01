# Persistent composer experiment on macOS

The experiment keeps a window’s multiline editor attached to the same parent view. Switching sessions preserves each draft, clears the previous session’s undo history, redo history, and selection, and places the caret at the end of the new draft. This matches the behavior of rebuilding the composer on every switch. Closing the window or unmounting the workspace still destroys the editor.

**Apply both patches together.** The [Kavo patch](kavo.patch) depends on the [NSH patch](nsh.patch). In NSH 0.8.1, passing only `value` to `Input` can let Undo cross session boundaries when two drafts contain identical text. The baseline reports the [measurements](../../../docs/archive/perf/BASELINE-87B2300E4.md#persistent-composer-experiment) separately.

## Reproduction

This historical experiment used NSH 0.8.1. Kavo now uses the official 0.11.1 release. To reproduce the experiment, use the old CLI in a separate checkout of Kavo at commit `9c7e836` so the Rust dependencies match the patches. To run the standard isolation check on the current version, use `bun run perf:native editor`.

On macOS, run the standard checks and native tests with NSH 0.8.1 (`98b97b1`) first. The preparation script copies four crates from the local Cargo cache into a temporary directory and modifies only those copies. You need Git, Cargo, Bun, and NSH. The first build needs several GB of temporary space.

```sh
# Verify current behavior from the Kavo root
bun run perf:native editor

# app points to the source copy, with crates/ in the parent directory
app=$(sh tests/perf/editor/prepare.sh) && (
  set -e
  cd "$app"
  nsh check
  sh tests/test.sh DailyUI.test.tsx --release
  bun run perf:native editor
  CARGO_PROFILE_RELEASE_STRIP=none sh tests/test.sh Document.test.tsx --target macos --release
  bun run perf:memory editor
)
```

The last command requires Accessibility permission. It runs a separate instance of the packaged app with a temporary database and checks native object addresses after 0, 600, 1,200, and 1,800 switches. Once the command finishes, you can delete the temporary working directory printed by the script. For a longer run, use `bun run perf:memory long` in the copy. To break down [heap fragmentation](../../../docs/archive/perf/BASELINE-87B2300E4.md#heap-fragmentation-during-switching), run `bun run perf:memory pages`.

## Responsibilities

- Kavo’s `App.tsx` keeps the composer in place. The message list follows the [reading position rules](../../../docs/subsystems/WORKSPACE.md#reading-conversations). Each session gets its own approval controls and right pane. Only the persistent `Input` binds both `documentKey={chat.id}` and the controlled draft. Reference suggestions, attachments, menus, shortcuts, composition flags, and the timer that prevents Enter from accidentally sending a message remain local to each session.
- `nsh-core` increments the version when the document key changes and resets the edit count, composition state, measurements, and scroll position. It sends the configuration first and the text second, even when both drafts are empty. Typing, saving a draft, and rendering the same document again must leave the version unchanged.
- `nsh-platform-macos` clears marked text, pending text, and the selection in one native update. It ends undo coalescing and removes only the undo entries for the current text storage. It suppresses callbacks while updating the text and positions the caret using UTF-16 offsets. Text already committed on blur belongs to the original session. The system input source stays unchanged.
- `nsh-engine` checks the event version and any pending document switch in the same batch before it updates its internal text or calls JS. Even after A → B → A, it must reject late events from the first visit to A. Focus belongs to the control and follows the existing event path.
- The simulated input in `nsh-testing` resets the edit count, selection, and composition state on each switch. Otherwise, the simulator treats the new draft as a stale write. The patch’s `DocumentKey.d.ts` covers only the old CLI’s built-in types. Full support requires coordinated changes to NSH’s component types and runtime.

## Verification before merging

The [Kavo native tests](../editor.ts) first confirm that Undo and Redo work within the window. They then cover identical drafts, clearing text, redoing edits, selecting all, clicking the sidebar during composition, and typing immediately after a switch. The patch’s `Document.test.tsx` also covers switching without losing focus, caret placement in text containing emoji, and delayed edits triggered by keystrokes. Remove `documentKey` from `Composer.tsx` to reproduce the undo failure with identical drafts.

Automated composition tests use NSH’s `app.compose` to set native marked text. Before release, use the system’s Chinese Pinyin and Japanese input methods to check the candidate window, the confirmation key, and keyboard shortcuts for switching sessions. Also check rapid round trips, scroll position in long drafts, and undo history in other fields. The experiment covers only controlled multiline inputs on macOS. Other platforms and hosts without this property continue to rebuild the composer for each session.
