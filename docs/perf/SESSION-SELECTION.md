# Session switching in Kavo · Saving the current selection separately

On 2026-12-27 we compared the workspace before and after the save change with Kavo `9c7e83663` and official NSH 0.11.1 (`9b9260c`). Apple M5, 10 cores, 32 GiB, macOS 27.0 arm64, Rust 1.97.1, SQLite 3.54.0, Bun 1.3.11. All records were isolated and synthetic.

**With 101 sessions in the packaged client, median time from click to confirmed persistence fell from 19.48 ms to 8.91 ms (−54%).** With just two sessions, the difference was concentrated in slow samples. Memory still grew during sustained switching.

## Workspace and SQLite

We used `bun run perf docs/archive/perf/NSH-0.11.1.md` to compare against the [pre-optimization baseline](../archive/perf/NSH-0.11.1.md#workspace-and-sqlite). We took three runs before and three after, with 3 warmups and 20 samples per item per run. Times are in ms. For each percentile take the median across runs. The maximum covers all retained samples. Δ is relative to baseline, with negative values indicating faster results. For later comparisons use `bun run perf docs/perf/SESSION-SELECTION.md`.

| ID | Operation | Optimized p50 | p95 | Maximum | Baseline p50 / p95 | Pre-change p50 / p95 | Δp50 / Δp95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| load1 | Load 1 session | 0.171 | 0.234 | 0.244 | 0.152 / 0.219 | 0.156 / 0.247 | +12.5% / +6.8% |
| save1 | Edit a draft and save 1 session | 0.445 | 0.613 | 0.945 | 0.351 / 0.434 | 0.350 / 0.418 | +26.8% / +41.2% |
| load200 | Load 200 sessions | 10.923 | 12.100 | 12.696 | 11.170 / 11.701 | 11.637 / 13.268 | -2.2% / +3.4% |
| save200 | Edit one draft and save 200 sessions | 12.785 | 15.511 | 19.029 | 12.892 / 14.022 | 13.381 / 14.273 | -0.8% / +10.6% |
| empty | Open an empty workspace | 5.264 | 5.946 | 8.117 | 5.093 / 8.269 | 4.900 / 6.537 | +3.4% / -28.1% |
| restore | Open a workspace with 101 sessions | 20.334 | 21.507 | 26.683 | 19.976 / 27.754 | 19.604 / 22.830 | +1.8% / -22.5% |
| search | Open search with ⌘K | 8.763 | 10.287 | 11.979 | 8.875 / 15.149 | 8.331 / 10.404 | -1.3% / -32.1% |
| filter | Paste a keyword to filter down to 1 session | 3.810 | 4.639 | 5.521 | 4.061 / 5.609 | 3.774 / 4.993 | -6.2% / -17.3% |
| switch | Press Enter to switch to a session with 200 messages | 4.850 | 5.687 | 7.224 | 10.624 / 13.775 | 10.461 / 12.699 | -54.3% / -58.7% |
| scroll | Scroll up 480 points in a long session | 1.531 | 1.799 | 3.940 | 7.419 / 19.286 | 7.417 / 111.844 | -79.4% / -90.7% |
| input | Type one character in a long session | 0.569 | 0.824 | 1.357 | 0.605 / 1.129 | 0.610 / 0.950 | -6.0% / -27.0% |
| flush | Commit a snapshot when the draft timer fires | 6.050 | 6.738 | 6.930 | 6.101 / 9.592 | 5.984 / 7.657 | -0.8% / -29.8% |

The [headless scenario](../../tests/perf/workspace.ts) searches 101 sessions, opens a session with 200 messages using Enter, then scrolls up 480 points. Timing ends when the test host completes the action. Storage uses an in-memory double. Rendering and SQLite are excluded. On switching, the test asserts that only the session ID and version arrive, types one character, advances the clock by 120 ms, and checks the selection, version, and draft in the full snapshot. Switch p50 values were 4.644, 4.891, and 4.850 ms. Before the change, scroll-up p95 exceeded 110 ms in all three runs. That includes host waits and cannot be interpreted as time lost to dropped frames.

Full-save p50 rose by 0.094 ms for one session. For 200 sessions, p50 was nearly unchanged and p95 rose by 1.49 ms. A full write also updates the selection table within the transaction. Draft timer and workspace recovery p50 changed by less than 2%. The table uses three separate runs after packaging and native tests finished. In a further retest while the packaged client was idle, switching p50 was 5.005 ms and the first upward scroll took 1.549 ms.

### Isolating SQLite commit time during switching

`cargo test --locked --release --manifest-path ext/kavo-native/Cargo.toml perf_selection -- --ignored --nocapture`

[Identical Rust code](../../ext/kavo-native/src/store/tests/perf.rs) alternated between the first and last sessions in two independent temporary v3 databases. Each contained 200 sessions, 2,000 turns, and 2,493,203 bytes of initial JSON. Both commit methods included opening the database and running the transaction. UI time and JSON generation before the call were excluded. In each of three runs, discard the first 3 pairs and keep the next 20. Finally, verify identical recovery results from both databases.

| Operation | p50 (ms) | p95 (ms) |
| --- | ---: | ---: |
| Full save (`full200`) | 14.294 | 16.184 |
| Only update the current session and version (`select200`) | 0.407 | 0.515 |

## Packaged client

We compared two locally signed Release clients with the [external observer](../../tests/perf/memory.m) used by `bun run perf:memory pages 50`. Each version ran in a separate process with its own temporary database. Both ran concurrently, alternating clicks on sessions containing 20 and 200 messages at intervals of at least 50 ms. Neither app contained a test driver. Some periods overlapped with native window tests or compilation.

We temporarily instrumented the external observer to record each interval from initiating an accessibility click until first reading the target ID, waiting 7 ms after each miss. The old version read the snapshot and the new version read the selection table. This includes observer queries and waits and excludes actual presentation timing. Both ran the original two-session scenario and an extended one. The latter added 99 short sessions with unique IDs to the same synthetic v2 database, keeping both targets first. The initial JSON was 589,802 bytes. Click timing excluded startup migration.

| Scenario | Old p50 / p95 (ms) | New p50 / p95 (ms) |
| --- | ---: | ---: |
| 2 sessions, 6,000 switches per version | 9.087 / 9.579 | 8.949 / 12.806 |
| 101 sessions, 600 switches per version | 19.480 / 20.221 | 8.908 / 9.034 |
| 2 sessions, separate runs of 600 switches each | 9.226 / 16.901 | 8.947 / 9.435 |

In the long two-session test, p95 was 3.23 ms slower than the concurrent old build. In groups of 600 switches, the slowest group for the old build was switches 4,201–4,800 (p95 18.02 ms). For the new build it was the final 600 (19.55 ms). We stopped other measurements and ran 600 switches independently on each build, new first. The p95 difference reversed. Tail latency varied too much to establish consistent improvement or regression.

Both versions completed all clicks. In both new-build scenarios the full snapshot stayed byte-for-byte identical to its prelaunch state, with version 1. The selection table reached versions 6,001 and 601 respectively. Control snapshot versions reached 6,010 and 603, including other writes. After 10 seconds idle in the 101-session group, process footprint changed from 93.41 → 89.49 MB and allocated heap from 57.98 → 46.73 MB. The short run did not cover long-term growth.

### Memory over 6,000 consecutive switches

Two-session client, in decimal MB. Idle footprint is the median process physical footprint over the final 5 seconds. Peak is the highest value over the process lifetime. The first 600 switches serve as warmup. Heap growth uses raw byte counts.

| Metric | [0.11.1 baseline](../archive/perf/NSH-0.11.1.md#6000-consecutive-switches-in-the-packaged-client) | Before | After |
| --- | ---: | ---: | ---: |
| Idle after 600 switches | 62.33 | 52.45 | 53.20 |
| Idle for 30 seconds after 6,000 switches | 77.01 | 62.80 | 64.88 |
| After another 60 seconds | 76.94 | 66.24 | 69.13 |
| Peak value | 82.95 | 75.86 | 76.25 |
| Heap fragmentation after 6,000 switches | 26.84 | 18.04 | 21.60 |
| Allocated heap growth from 600 → 6,000 switches | +10.977 | +9.663 | +10.457 |
| Growth across five object types over the same interval | +6.308 | +6.294 | +6.314 |

Allocated heap growth between switches 600 and 6,000 exceeded the concurrent control by 0.79 MB. Across five object types, growth per thousand switches went from 1.166 → 1.169 MB. These include two types of KVO dependencies, two types of blocks, and gesture collections, as defined in the [baseline](../archive/perf/NSH-0.11.1.md#6000-consecutive-switches-in-the-packaged-client). Both builds used less memory than historical measurements. The save method cannot account for that difference. The 101-session test also ran during the extra 60-second wait. Final `leaks` readings were 19,744 → 19,920 bytes, excluding objects still referenced.

## Native window and recovery checks

- `bun run perf:native desktop` ran 50 switches and idled for 60 seconds per round at 120 Hz. The three highest frame p95 values changed from the [baseline](../archive/perf/NSH-0.11.1.md#native-window) of 6.10 / 13.67 / 11.40 ms to 13.22 / 11.88 / 11.88 ms. Every round exceeded the 8.33 ms frame budget. The native test used a driver and ran alongside packaged app measurements. Frame times showed no consistent improvement. After 150 switches, idle JS heap was 2.4 MB with 319 nodes.
- `bun run perf:native editor` verified drafts, undo and redo, selection, and input method composition. Two independent macOS Release host launches also verified recovery after upgrading from v2. We edited the long session and immediately switched away, edited the short one and waited for autosave, then returned to the long one. At exit the snapshot still pointed to the short session and the selection table to the long one. The new process opened the long session directly with both drafts correct and no backend launch.
- [Recovery tests](../../tests/Recovery.test.tsx) and [storage tests](../../ext/kavo-native/src/store/tests.rs) cover rapid switching, write failures, version conflicts, unknown sessions, read-only databases, dispatch receipts, and rollback on migration failure. `bun run check` passed 302 checks. Another 3 performance cases ran separately. Unexpected CLI launches totaled 0.
