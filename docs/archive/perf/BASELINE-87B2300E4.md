# Kavo Performance Baseline · 87b2300e4

Measured on 2026-12-26 in a source copy of `87b2300e4fa65a525d78fa9d92f7d75f03d048a8` with only the measurement code added. The report format follows the [Alma performance baseline](https://github.com/yetone/alma/blob/main/docs/perf/baseline-639fe6a95.md).

## How to compare

When using the official NSH 0.11.1, run `bun run perf docs/archive/perf/NSH-0.11.1.md`. See [Comparison of switching time and memory curves before and after upgrading Kavo in the same version](NSH-0.11.1.md). This page retains the original baseline of 0.8.1 and all optimization results.

Run this command in the root directory of the repository. For regular development, it is recommended to perform measurements before and after on the same machine, with the same tool version, and under similar backend loads. The first build for Release may take a few minutes.

```sh
# Before the change
bun run perf > /tmp/kavo-before.md

# After the change, showing p50 and p95 relative to the previous run
bun run perf /tmp/kavo-before.md

# Or compare directly with this page
bun run perf docs/archive/perf/BASELINE-87B2300E4.md
```

The positive value indicates slower performance. First, look at the absolute time consumption and the fluctuations caused by repeated measurements, then consider the percentage. If there is a significant change, pause other builds and retest the two versions alternately. After changing the device, sample size, or timing boundaries, re-test the version before the changes. `bun run check` will validate the [statistics and comparison logic](../../../tests/perf/report.test.mjs). It does not run the full performance measurement, nor does it determine success or failure based on time consumption.

On macOS, it is possible to perform individual tests for [sending, scrolling, and memory](#additional-native-tests). A temporary window will open. Keep the screen awake to avoid blocking or dragging the window, as well as parallel construction. The results will be compared item by item in the table below. The original 12 items are automatically compared, covering only the workspace and SQLite.

```sh
bun run perf:native send     # Two local backend test doubles
bun run perf:native desktop  # Switch sessions and scroll in one process, about 7 minutes
bun run perf:native          # Run both groups in sequence
bun run perf:native editor   # Verify macOS editing state isolation separately, without timing
bun run perf:memory          # Measure the packaged client directly over 600 switches
```

## Measurements

- Apple M5, 10 cores, 32 GiB, macOS 27.0 (26A5416b), arm64.
- NSH 0.8.1 (98b97b1), rustc 1.97.1, SQLite 3.54.0, Bun 1.3.11.
- [Measurement Script](../../../tests/perf/run.mjs) Runs Rust Release tests and NSH interface-less tests. The latter is executed with the `--release` flag. The `-v` log output of the local NSH 0.8.1 shows that the interface-less host still uses Cargo dev for building. Each item is warmed up 3 times per round, with 20 records. The 10th and 19th values are taken in ascending order of time to serve as p50 and p95.
- The unit of this table is **ms**. For 3 consecutive runs, the p50 and p95 values are taken as the medians of three runs respectively, and the maximum value is taken as the maximum value among all 60 runs. The output of a single command represents one run.

| ID | Operation | p50 | p95 | Maximum value | p50 range across three runs |
| --- | --- | ---: | ---: | ---: | ---: |
| load1 | Load 1 session | 0.162 | 0.233 | 0.394 | 0.150–0.185 |
| save1 | Edit a draft and save 1 session | 0.372 | 0.519 | 1.097 | 0.350–0.420 |
| load200 | Load 200 sessions | 11.669 | 13.501 | 15.610 | 11.481–11.748 |
| save200 | Edit one draft and save 200 sessions | 14.096 | 15.205 | 17.009 | 14.015–14.332 |
| empty | Open an empty workspace | 4.043 | 5.244 | 7.179 | 4.034–4.056 |
| restore | Open a workspace with 101 sessions | 18.445 | 24.350 | 31.598 | 18.359–18.611 |
| search | Open search with ⌘K | 8.566 | 11.891 | 13.068 | 8.501–8.698 |
| filter | Paste a keyword to filter down to 1 session | 3.865 | 4.348 | 5.523 | 3.807–3.950 |
| switch | Press Enter to switch to a session with 200 messages | 20.546 | 25.608 | 33.124 | 20.442–20.628 |
| scroll | Scroll up 480 points in a long session | 1.437 | 2.448 | 3.640 | 1.410–1.450 |
| input | Type one character in a long session | 0.694 | 1.162 | 6.841 | 0.682–0.712 |
| flush | Commit a snapshot when the draft timer fires | 6.401 | 8.851 | 11.980 | 6.362–6.449 |

## What we measured

**[SQLite](../../../ext/kavo-native/src/store/tests/perf.rs)** Temporary file library. Each session has 10 rounds, with each round consisting of questions, tool results, and responses. The initial JSON sizes for 1 and 200 sessions are 12,731 and 2,493,203 bytes, respectively. Each time, a draft is created, written, and then read. Each connection is reopened, and this is recorded in [Snapshot verification, serialization, and transactions](../../../ext/kavo-native/src/store.rs). The construction of input and read comparisons is recorded separately. System file caching is retained, without any JS bridging or queuing.

**[Workspace](../../../tests/perf/workspace.ts)** Use the NSH interface without a GUI to open the [official entry point](../../../App.tsx). The configuration is fixed for macOS, with a resolution of 1512 × 949, Chinese language, and dark colors. Each time, a new engine and pre-generated memory data are used. The historical samples include 100 sessions, each with 10 rounds of conversations, and 1 session with 100 rounds of conversations, totaling 2,200 messages. First, display the short sessions. The text to be pasted is the word that appears in the last reply of the long sessions. Use the Enter key to switch between modes, scroll up, and input text. Then trigger the save operation. Use the [isolated environment](../../../tests/test.sh), without accessing the regular database or starting the backend.

- `empty`, `restore` – from `open` to workspace readiness. Interaction timing includes the test driver and interface updates. In a no-interface environment, there is no testing of desktop process cold starts, screen rendering, or frame rate.
- The `switch` function includes [snapshot submission triggered by switching](../../../components/workspace/daily.ts). The `input` function is only used for testing inputs. When testing `flush`, a 120 ms fast forward is applied to the timer. The actual time taken for the test double to receive the snapshot is calculated using the driver’s real clock. This eliminates the impact of waiting time and actual disk writing time. Since the scale of the two sets of data is different, they cannot be added together to estimate the end-to-end time.

## Priorities for retesting

- The [save](../../../ext/kavo-native/src/store.rs) operation will parse the old and new snapshots and write them to the entire workspace. When only one draft is modified, from session 1 to session 200, the save time increased from 0.372 ms to 14.096 ms at session p50. Both storage adjustments and automatic saves involve retesting on both scales.
- [Search](../../../components/workspace/daily/Navigation.tsx) opens the list, filters by main text, and switches between long conversations. The p50 for the switch is 20.546 ms, including updates to [conversation content](../../../components/workspace/Conversation.tsx) and snapshot submissions. This single value does not allow for a distinction between their respective costs.

## First comparison · c4e67b293

On the same day we ran the same script for 3 more rounds on the new sidebar and toolbar. The workspace entry points and one unchanged storage operation are shown below in ms.

| Operation | Baseline p50 | New version p50 | Difference | Change | New version of three-run p50 range |
| --- | ---: | ---: | ---: | ---: | ---: |
| Open an empty workspace | 4.043 | 4.512 | +0.469 | +11.6% | 4.470–5.187 |
| Open a workspace with 101 sessions | 18.445 | 18.813 | +0.368 | +2.0% | 18.787–20.775 |
| Open search with ⌘K | 8.566 | 8.679 | +0.113 | +1.3% | 8.616–9.821 |
| Press Enter to switch to a session with 200 messages | 20.546 | 20.199 | -0.347 | -1.7% | 20.078–22.126 |
| Edit one draft and save 200 sessions | 14.096 | 14.980 | +0.884 | +6.3% | 14.229–15.197 |

The p50 time for an empty workspace has decreased by 0.469 milliseconds. There was no change in the code stored between the two measurements, and the difference in p50 time after saving is still 0.884 milliseconds. These two sets of runs were executed in the order of their versions, and the background load may have differed. Therefore, it is not possible to attribute the entire difference to changes in the interface design.

## Additional native tests

2026-12-27 (UTC+8), the same M5 device. The application code is `c12c0fea0b1ff32401545814f0c17ae4c653d63b`. The [NSH macOS Release Host](../../../tests/perf/native.mjs) was used; symbol stripping during compilation was disabled, and optimization was retained. Each startup uses a separate temporary directory and a real SQLite instance. Only synthetic data was used; no access to daily sessions, real CLI, or model services was performed. The following results are independent of the previous non-interface tests.

The following table is based on the serial test with `bun run perf:native`. Note that the first item measurement is for comparison purposes. During the first memory sampling, there was an independent process to verify the sending script. Both tests used the same application code and load.

### Send path

**The time taken for the next round to enter the interface state for p50 is 1.452 ms for Codex, and 52.076 ms for OpenCode.** Both ends use the selected `local/basic` model. A separate conversation is created for each end in an empty library. The first round is listed separately, followed by 23 consecutive rounds. The first 3 rounds are discarded, and then 3 rounds each for delaying the main text and the final state. Both ends receive the expected main text after 30 rounds each. All numbers are in milliseconds.

| Backend | Sample | Kavo Preparation | Kavo Ending | Local two paragraphs combined | Test double processing | Mixed Time Consumption | Send to first chunk | Send to completed save |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Codex | First turn × 1 | 0.582 | 0.566 | 1.148 | 0.029 | 117.408 | 117.999 | 118.585 |
| Codex | Follow-up p50 | 0.563 | 0.466 | 0.999 | 0.014 | 0.889 | 1.452 | 1.935 |
| Codex | Follow-up p95 | 0.657 | 0.581 | 1.304 | 0.022 | 1.018 | 1.638 | 2.339 |
| OpenCode | First turn × 1 | 0.597 | 0.543 | 1.140 | 0.790 | 51.974 | 51.691 | 53.904 |
| OpenCode | Follow-up p50 | 0.755 | 0.671 | 1.481 | 0.708 | 52.418 | 52.076 | 54.548 |
| OpenCode | Follow-up p95 | 0.949 | 0.871 | 1.623 | 1.039 | 54.190 | 54.286 | 57.552 |

- **Two local sections** [From the call sent to the entry adapter](../../../tests/perf/Send.tsx): This includes project validation, program path resolution, and the submission of the records to be sent. After the adapter returns, it will reach the point where [`app.send` is completed](../../../components/workspace/daily.ts). This includes the update messages and the final submission. These two sections can be clearly categorized as client-related. There is also client-side functionality within the adapter.
- **Test Double Processing** The [partner side](../../../tests/perf/peer.py) uses a monotonic clock to count the requests from the time the text is read until the time of returning to the final state. This includes generating and outputting the text, as well as the active waiting phase. The process of starting, handshaking, and writing the final state all occur outside this interval.
- **Mixed Time Consumption** For each round, deduct the processing time for test doubles from the time spent by the adapter during entry and return. This includes Rust verification and receipt, processes and pipelines, protocol processing, event bridging, and scheduling. The total time for these three categories is added together to obtain the total time. Each category is calculated independently and cannot be added horizontally. The first section describes overlapping observation points, which have not been measured and are not shown on the screen.

Separate trials gave first-text p50 values of 1.493 and 50.970 ms on resumed turns, close to the other run. In serial retests most of the gap occurred between adapter entry and UI receipt of `started`, with p50 values of 0.854 and 50.595 ms. [Codex](../../../ext/kavo-native/src/codex.rs) can reuse a process and signals after obtaining a turn ID. [OpenCode](../../../ext/kavo-native/src/acp/turn.rs) connects, restores the session, and writes the request before signaling on every turn. Startup strategies and event semantics differ. Investigate processes and handshakes separately. These timings cannot establish live model speed.

| Test double: additional wait time of 1.5 seconds, take the median of 3 times. | Test Double: Received request for outputting the main text. | Test Double Processing Process | Send to first chunk | First paragraph to adapter return | Send to completed save |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex has delayed the main text. | 1504.632 | 1504.821 | 1511.138 | 0.516 | 1514.057 |
| Codex Postponed State | 0.084 | 1504.274 | 5.993 | 1504.906 | 1514.725 |
| OpenCode: Postpone the main text | 1505.715 | 1505.845 | 1568.965 | 4.155 | 1574.345 |
| OpenCode Postponed State | 0.681 | 1505.729 | 68.328 | 1507.890 | 1583.132 |

Only the final state is postponed. The first paragraphs at both ends enter the interface state first, and the final saving is only completed after reaching the final state. The first paragraph is calculated based on the first non-empty assistant text in this round, excluding connections, round numbers, and the user's original text. The measurement uses a simplified window, without model list loading, input box operations, text layout, and rendering.

### Native window scrolling

Load the [temporary history library](../../../App.tsx) via the [official entry point](../../../ext/kavo-native/src/store/tests/perf.rs)". The default window size is 1420 × 890 pixels, with an NSH report rate of 120 Hz. First, perform a memory test in the same window, followed by scrolling within the window. The long session consists of 100 rounds, totaling 200 messages. The responses include Markdown formatting. The [driver](../../../tests/perf/desktop.ts) starts from the bottom, with each scroll being 480 pixels. The reverse direction occurs every 8 scrolls. This sequence is repeated for 30 seconds, with 3 rounds of repetition.

| Run | Seconds | Number of scrollings | Valid readings | Update FPS median value | Frame p95 Median ms | Highest p95 ms | Longest frame in milliseconds | Highest budget overage ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 30.251 | 66 | 27 | 86 | 1.13 | 1.18 | 5.94 | 0% |
| 2 | 30.095 | 65 | 26 | 84 | 1.12 | 1.21 | 6.00 | 0% |
| 3 | 30.526 | 66 | 27 | 86 | 1.10 | 1.19 | 6.55 | 0% |

NSH `--fps -v` reports about once a second. Frame times measure main-thread occupancy over the last 120 updated frames. Discard the first 3 readings in each run to exclude preceding idle frames or the return to the bottom. The table gives the median or maximum of the p95 values from individual sampling windows. The longest frame in the serial retest took 6.55 ms. Initial separate measurements had median p95 of 1.03–1.10 ms and a longest frame of 9.33 ms, exceeding the 8.33 ms refresh budget.

The update of FPS involves only those changes that affect the number of frames. This is affected by the pause between automatic scrolling. It’s not possible to calculate the number of lost frames by subtracting 120 from it. There is no time information for each frame on the screen, and the [Apple stuttering rate target](../../perf/EVALUATION.md#2-real-windows-and-resources) has not yet been verified.

### Long runs and memory

The native host continued to run for about 6 and a half minutes. During the first 5 minutes, memory was measured. First, let it sit for 60 seconds. Then, switch between 20 and 200 messages 50 times (25 round-trips). After that, let it sit for another 60 seconds before returning to the long session. Over 3 rounds, verify the message nodes after each switch. The number of instances for both execution ends in the window group is 0.

| Total switches | This round’s peak value in MB | Reserve the last MB | Peak CPU | Standby CPU | Maximum frame during the transition period: p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0 | 84.3 | 65.1 | 22% | 3% | — |
| 50 | 162.9 | 162.0 | 28% | 2% | 29.65 |
| 100 | 193.7 | 162.8 | 38% | 3% | 33.46 |
| 150 | 240.0 | 164.4 | 33% | 3% | 32.56 |

The memory represents the physical footprint of the host process; 1 MB equals 1,000,000 bytes. The CPU usage is calculated based on 100% of a single core, and this includes the overhead of the performance monitor. The peak value is taken as the highest sampling value during the current round of switching and subsequent idle time periods; short peaks may be missed. The idle time value is the median of the last 5 readings. The initial row contains the samples when the window becomes ready.

There were 6 rounds of execution. During the switching period, the highest p95 of the frame exceeded 29 ms, which is significantly higher than that of scrolling. For further investigation, refer to [Session Switching Re-test](#session-switching-retest).

The memory usage in the last round of serial re-tests is 99.3 MB higher than the initial value. Of this total, 96.9 MB was used in the first 50 switching cycles, and only an additional 2.4 MB was added in the following 100 switching cycles. The four individual values measured in the first test were 64.8, 151.3, 154.7, and 143.9 MB, with the peak value reaching 222.8 MB. It was observed that the memory usage increased significantly after the first switching cycle, and the peak values increased with each subsequent cycle. However, the subsequent increase in memory usage did not follow a consistent pattern. The current data is insufficient to determine the nature of the issue.

## Session switching retest

2026-12-27 (UTC+8), same device, M5, NSH 0.8.1, 120 Hz. Reuse the [switching and scrolling script](../../../tests/perf/desktop.ts), temporary libraries, and [statistical methods](../../../tests/perf/native.mjs) associated with `bun run perf:native desktop`. Each version uses a new macOS release host. Continue with the 3 rounds of 50 transitions each, followed by a 60-second pause. Use local synthetic records throughout the process; the right column is disabled.

**The comparison of versions should be done in two steps.** The native baseline used `c12c0fea0`. After the modification, it became `43ddae960`. The existing `f0b970bd1` changed long conversations into a list of visible and adjacent rounds. After the modification, the [workarea border and title bar](../../../App.tsx) was retained in `43ddae960`. The [view level of each reply was reduced, and copy and reference icons were created as needed](../../../components/workspace/Conversation.tsx). The input box, approval section, and right column continued to be organized by conversation, separating input, authorization, and file preview.

### Results under the same load

**This change reduces the highest frame, p95, in the three-run vehicle from 17.66 ms to 12.26 ms (a decrease of −30.6%).** This still exceeds the 8.33 ms refresh budget of 120 Hz. Here, we take the highest frame of the main thread among all scrolling windows during the transition period, denoted as p95. A single transition may span multiple frames, so this number should not be considered as the click response time.

| Version | Total switches | Highest frame p95 (ms) | Peak (MB) | Idle (MB) | Peak value / Standstill CPU | Median items per switch | Idle JS heap (MB) | Standing node |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before | 0 | — | 55.0 | 48.8 | 18% / 4% | — | 2.3 | 345 |
| Before | 50 | 17.66 | 105.9 | 73.3 | 21% / 4% | 153 | 2.3 | 345 |
| Before | 100 | 17.02 | 111.7 | 66.5 | 22% / 3% | 152 | 2.3 | 345 |
| Before | 150 | 14.55 | 106.8 | 72.1 | 22% / 3% | 150 | 2.3 | 345 |
| After | 0 | — | 54.6 | 47.4 | 22% / 3% | — | 2.2 | 305 |
| After | 50 | 11.94 | 105.2 | 66.0 | 18% / 3% | 112 | 2.2 | 305 |
| After | 100 | 11.97 | 98.4 | 68.6 | 20% / 4% | 111 | 2.2 | 305 |
| After | 150 | 12.26 | 104.0 | 70.9 | 19% / 4% | 113 | 2.2 | 305 |

`items` represents the average number of mount operations generated per interface submission in the last 5 seconds by NSH. The median of each reading during the switching period is taken from the table. The median of the last 5 readings in the “Standby” column is also calculated. Before this change, independent diagnostic processes were also running during the “Standby” and “Scrolling” periods. Both versions collected native heap summaries during the “Standby” period. Small differences may be due to factors such as load and sampling timing.

**Most of the memory improvements occurred before this change.** From the native baseline to the state before the modification, and then to the state after the modification, the maximum values for the three rounds were 240.0, 111.7, and 105.2 MB, respectively. After the final round, the values were 164.4, 72.1, and 70.9 MB. After deducting the initial resting values, the increments after 150 rounds were +99.3, +23.3, and +23.5 MB, respectively. This time, there was a reduction in the mounting operations and peak values; no improvement was observed in the resting increments.

After switching, both versions scrolled for 3 rounds. Median frame p95 rose from 0.37, 0.33, and 0.40 ms to 0.48, 0.43, and 0.52 ms. The highest p95 went from 0.98 to 0.99 ms. The longest frame went from 8.65 to 5.54 ms. Both complete tests recorded 0 Codex and OpenCode launches.

### What causes stalls and where does memory remain allocated?

To individually verify the impact of long lists, fix other code that uses `43ddae960`. Only replace the `Conversation.tsx` file. Take two versions before and after introducing the virtual list. Each time a new host is started, wait for 4.2 seconds, perform 50 switching operations, and then let it sit for 11.5 seconds. Run this process once, and the median of the last 5 readings will be taken as the result. This set of short tests is only used for intra-group comparisons.

| Text Implementation | Highest frame p95 (ms) | Median items per switch | Peak (MB) | Final MB | End Node |
| --- | ---: | ---: | ---: | ---: | ---: |
| `4e62f595d` All Rounds | 35.76 | 993 | 152.0 | 115.8 | 1,654 |
| `f0b970bd1` visible and adjacent rounds | 13.47 | 125 | 111.0 | 62.2 | 315 |

The same short test was run again before and after the changes. The highest frame p95 decreased from 13.78 ms to 11.73 ms. The median time during the mounting operation decreased from 149 to 108. The peak value decreased from 114.9 to 103.1 MB. The final size decreased from 71.9 MB to 69.0 MB. The direction of the change is consistent with the overall test results, with some fluctuations in the magnitude.

- **The main thread repeatedly disassembles and assembles the view.** Previously, the macOS `sample` was used for sampling. During the switch, the NSH’s `Surface::drain`, `Mounter::detach`, and `apply` functions were observed. Additionally, AppKit’s subviews were removed, and Core Animation was disabled. The SQLite implementation was replaced with an empty implementation. Snapshot serialization was retained. Despite 50 switches, the highest frame p95 still measured 12.79 milliseconds. Simply reducing the write operations to the database did not resolve this lag.
- **Old nodes will be recycled with a delay.** Description of `nsh-engine/src/lib.rs` in NSH 0.8.1: Subtrees with circular references may retain their original state, and will be reclaimed when idle. Previously, 2,644 nodes were processed during the first round of switching, and the number of nodes decreased to 345 after a period of inactivity. The number of nodes may decrease, and the process’s memory usage may still be higher than at the start.
- **Native table expansion accounted for a portion of the total.** Another isolation host, with `MallocStackLogging=lite` enabled before the change. Use `malloc_history -callTree -noContent` to compare the startup state and the memory allocation after 80 switches and a 7-second pause. The latter includes the NSH layout tree, responsive states, and memory blocks generated by node table expansion, totaling approximately 3.27, 3.14, and 2.36 MiB. Additionally, there is about 2.86 MiB for the view table of the test-driven `nsh_testing::Screen`. These are the sizes of individual allocations and cannot be added together to represent the net increase in memory for the process. This measurement is only for identification purposes and is not included in the performance results.

Check the idle host each round with `heap -s --noContent`. All three rounds had 265 `NshView` objects before and 225 after. Both versions had only 1 `NshTextView` every round. The JS heap stabilized after the change, but native `non-object` allocations rose from 14.7 MB at startup to 24.5, 25.7, and 26.1 MB. AppKit `NSKeyValueDependency` objects grew from 1,302 to 3,422, totaling about 0.11 MB. Some allocation stacks included native editor layout. See [packaged client memory](#packaged-client-memory) for results without the test driver.

### Headless comparison

Initial separate runs of `bun run perf` showed p50 for switching to a long session with Enter after search falling from 11.422 to 10.454 ms, while empty workspace p50 rose from 4.313 to 4.984 ms. Following the [evaluation rules](../../perf/EVALUATION.md), we alternated 3 runs of the [workspace samples](../../../tests/perf/workspace.ts) for each source copy. The table shows median p50 and p95 across runs in ms, including test driver overhead.

| Operation | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Open an empty workspace | 5.222 | 5.208 | 5.513 | 5.711 |
| Restore 101 conversations | 21.765 | 21.147 | 22.586 | 22.074 |
| Press Enter to switch to a long conversation. | 11.585 | 11.065 | 13.032 | 11.876 |
| Scroll up 480 points | 1.427 | 1.468 | 1.638 | 1.914 |
| Type one character | 0.550 | 0.569 | 0.838 | 0.752 |

The switch between the three pairs of tests is faster, with the p50 decreasing by 4.5% and the p95 decreasing by 8.9%. The increase in p50 for the empty workspace was not replicated. The p95 increased by 0.276 milliseconds when scrolling. These adjustments were also tested during subsequent list adjustments, including both scrolling and switching.

## Packaged client memory

**After removing the NSH test driver, the incremental storage usage for 150 switch operations remains at 22.07 MB.** 2026-12-27 (UTC+8), macOS 27.0, NSH 0.8.1. Before this section was modified, it was an optimized version of the previous section. After the modification, only the style of button pressing and selection was adjusted. Both versions are based on `43ddae960`.

### How to retest

```sh
bun run perf:memory short   # 50 switches to check accessibility and sampling first
bun run perf:memory         # 600 switches, about 9 minutes plus initial packaging
bun run perf:memory idle    # Same waiting schedule without switches
bun run perf:memory long    # 6,000 switches, then a 30-second idle period and another 60 seconds
bun run perf:memory long-idle  # Idle control for the long run
bun run perf:memory pages      # 6,000 switches, 50 ms minimum interval, analyze default zone fragmentation
bun run perf:memory pages-idle # Same sampling steps without clicks
```

The [script](../../../tests/perf/memory.sh) uses a Rust framework to generate a temporary SQLite library, and sets different titles for two sessions. The application built using `nsh package --target macos` requires a separate directory for execution. The [external observation process](../../../tests/perf/memory.m) requires a terminal with macOS accessibility permissions. Two sessions are selected within the application window, and the value of `current` in SQLite is checked sequentially. There are no `nsh test`, frame monitors, or automatic switching logic within the application. The `nsh_testing` symbol was not found in the compiled binary.

Continue using the 20-item and 200-item options. The right column is turned off, and the items are switched every 300 milliseconds. After the start, and after the 50th, 100th, 150th, and 600th executions, it will be left idle for 60 seconds. After the 300th and 450th executions, it will be left idle for 15 seconds. In all cases, it will remain in a state of long-term inactivity. For the process listed as `ri_phys_footprint`, the median value of the last 5 seconds is used. For the heap column, which is represented as `heap -s --noContent`, the allocated bytes are used. For the fragmentation column, which is represented as `vmmap -summary`, the `DIRTY+SWAP FRAG SIZE` value is used. Convert all values to decimal MB format. Each version is run separately. During this process, there are independent verification steps and construction activities. The timing of system recycling affects the accuracy of the readings.

### Where the 22.07 MB came from

| Total switches | Idle Process Comparison | Process before | Process after | Allocated heap before | Allocated heap after | Former fragments | Revised fragments |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 36.21 | 36.36 | 36.37 | 15.99 | 15.92 | 6.14 | 6.55 |
| 50 | 36.21 | 58.54 | 58.49 | 25.69 | 23.10 | 19.82 | 22.12 |
| 100 | 35.77 | 59.28 | 54.67 | 26.31 | 25.18 | 19.82 | 16.25 |
| 150 | 35.78 | 58.43 | 54.36 | 27.13 | 25.13 | 18.56 | 15.94 |
| 300 | 35.82 | 57.07 | 57.90 | 29.63 | 25.48 | 17.93 | 22.75 |
| 450 | 35.82 | 59.72 | 52.38 | 31.83 | 25.82 | 18.77 | 16.88 |
| 600 | 35.87 | 65.14 | 55.18 | 34.11 | 26.01 | 17.72 | 15.94 |

**After 600 runs, the memory usage has decreased by 9.96 MB. Additionally, the allocated heap has reduced by 8.10 MB.** Since the start, the quiescent increment has decreased from 28.79 MB to 18.81 MB. The peak size of the kernel’s lifecycle has decreased from 103.52 MB to 97.52 MB. The control group only waited, with no switching occurring throughout the process. All three groups had 223 `NshView` instances and 1 `NshTextView` instance at all sampling points.

The optimization process involved 150 switches. The allocated heap increased by approximately 11.14 MB. The memory pages occupied by the allocator also saw an increase of approximately 12.42 MB. The remaining amount was approximately -1.49 MB. The three types of data were sampled separately, and the discrepancies were rounded. The differences were used only for explaining the magnitude of the changes. In the first round, there were large chunks of data measuring 3,200 KiB, 2,400 KiB, and 1,664 KiB, respectively. These correspond to the capacity increases in the NSH responsive graph, node table, and layout tree. These are all included within the allocated heap.

**Kavo can reduce the cache of styles.** In `nsh-core/src/core/classes.rs` of NSH 0.8.1, a rule list is generated each time a state style object is applied. The `merge_user` function in `core/components.rs` caches the merged results based on the list addresses. The cache is cleared only after 4,096 items have been processed. Attachments, send operations, and model buttons that are recreated frequently will insert equivalent rules repeatedly. After switching to [`motion-safe:active:scale-97`](../../../components/workspace/motion.ts) and [`selected:bg`](../../../components/workspace/daily/ModelPicker.tsx), the same set of rules can be reused.

Start a separate packaging process, enable `MallocStackLogging=lite`, and switch between processes every 120 milliseconds. Use `malloc_history -callTree -noContent` to track memory allocations. The following table shows the allocation stack for `RawVec<nsh_core::tailwind::Rule>::grow_one`, in KiB units. The tracker has additional overhead; the memory usage of this process is handled separately.

| Style Rules Array | Launching | 150 times | 600 times |
| --- | ---: | ---: | ---: |
| Before | 99 | 1,579 | 6,027 |
| After | 97 | 97 | 97 |

The NSH application that is packaged separately and does not include Kavo has a button recreated every 75 milliseconds. After 600 such operations, it is paused for 10 seconds. Using `activeStyle`, the heap size has increased from 8.25 MB to 10.70 MB. Similarly, the size after scaling has increased from 8.23 MB to 8.46 MB using the style class. Both groups have window counts to confirm that 600 such operations were actually performed.

**The system input box has also seen continuous growth.** A minimal NSH app without Kavo business logic recreated each control 600 times. The `NSKeyValueDependency` count changed from 892 to 872 for an ordinary view, from 1,049 to 8,253 for a multiline editor, and from 1,050 to 8,251 even with autofocus disabled. Removing NSH and using AppKit directly to create, lay out, and remove `NSScrollView + NSTextView` increased the count from 221 to 7,421 while just 1 scroll view and 1 text view remained live. System controls alone reproduce this growth. Kavo still recreates editors per session to isolate composition, undo, and selection.

### Leak checks

After 600 main tests, the idle comparison results showed 19,856, 19,936, and 19,856 bytes respectively for the pre-revision and post-revision stages. These values all came from 3 system connection reference rings. The number of `NSKeyValueDependency` values increased from 1,272 to 9,711 after the modification. The average number of idle objects remained stable at 1,276 throughout the process. The increase in the number of system objects requires continued monitoring.

In the two groups of the trace allocation stack, after starting, 150 times, and 600 times of idle time, the command `leaks --noContent --nostacks` was executed once each time. The size of the files in the three instances before the change was 26,496 bytes, while after the change, it remained at 26,400 bytes. The root of the report consists of 3 reference cycles of `NSXPCConnection`. No detached allocations were observed as a result of the switch. Objects that are still cached or held by the system can continue to grow in size. This issue cannot be solely resolved by using `leaks`.

### Extending the run to 1,800 switches

To check the growth trend, each version undergoes a stress test using a new process simultaneously. Switch every 90 milliseconds. Start with a 7-second pause, followed by 10-second pauses between each interval. The last pause should last 30 seconds. Always verify the session ID that is saved during each operation. The rhythm is faster than 600 main tests. Comparisons are only made horizontally within the following table, with units in MB.

| Total switches | Process before | Process after | Allocated heap before | Allocated heap after |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 37.05 | 36.32 | 16.10 | 16.10 |
| 600 | 64.32 | 53.45 | 34.26 | 26.08 |
| 900 | 74.38 | 65.42 | 38.52 | 26.58 |
| 1200 | 77.09 | 63.92 | 43.00 | 27.35 |
| 1450 | 76.20 | 57.67 | 38.56 | 27.86 |
| 1800 | 80.50 | 63.19 | 43.93 | 28.22 |

Before the change, allocated heap fell by 4.44 MB between switches 1,200 and 1,450, consistent with bounded cache eviction. After the change it still grew by 2.14 MB between 600 and 1,800 switches. Both versions retained 223 `NshView` and 1 `NshTextView` at each sample. Both final `leaks` reports showed 19,856 bytes. In the last idle period the process footprint fell by 17.30 MB and the allocated heap by 15.71 MB. Lifetime peak fell from 125.75 to 108.28 MB.

### 6,000 switches

**The increase is mainly due to the dependencies and callbacks related to the multi-line input fields in AppKit.** The previous round’s 2.14 MB represents the difference between the allocated heap values from the 600th to the 1,800th position. In this round, the same range has increased by 2.47 MB. Among them, the five types of objects in the table have increased by 1.40 MB, and `CFSet (Value Storage)` has increased by 0.54 MB. The capacity of the collection will expand in segments. These two rounds are independent processes, and the byte count from this round cannot be directly applied to the previous round.

2026-12-27 (UTC+8), continued with the optimized packaged client and two empty draft sessions. External processes are checked every time a click occurs, with a minimum interval of 90 ms. The process starts and waits for 7 seconds, then waits for 15 seconds after 1,800 iterations, and after 6,000 iterations, it waits for 30 seconds followed by an additional 60 seconds. Other intervals between these stages are 10 seconds. Each of the three groups runs once, using separate processes and temporary databases. The idle groups wait as planned, while the input field groups only replace multiple lines of input fields with a flat view, preserving the main text, toolbar, switching, and saving functions. During parallel operation, the time each group reaches the sampling points varies slightly.

The processes are listed with their memory usage indicated in the heap column. The objects in the third column are from the official client. The five types of objects include `NSKeyValueDependency`, `NSKeyValueDependencyContext`, `__NSMallocBlock__`, `__NSExactBlockVariable__`, and `Swift._SetStorage<Gestures.RelationDefinition>`. A summary by class includes other callers; the impact is estimated only incrementally and is already included in the heap column.

| Total switches | Formal process MB | Formal heap MB | Go to the input box pile MB | Free Heap MB | Dependency Objects | Dependency Context | Five types of objects: MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 37.21 | 16.19 | 15.61 | 16.09 | 1,292 | 314 | 0.130 |
| 600 | 60.34 | 26.23 | 24.40 | 15.95 | 9,723 | 3,313 | 0.834 |
| 1,200 | 56.95 | 26.98 | 24.21 | 15.96 | 18,132 | 6,314 | 1.535 |
| 1,800 | 59.95 | 28.71 | 24.31 | 15.96 | 26,514 | 9,315 | 2.234 |
| 2,400 | 60.74 | 28.88 | 24.26 | 15.64 | 34,926 | 12,316 | 2.936 |
| 3,600 | 65.46 | 32.63 | 25.98 | 17.28 | 51,722 | 18,317 | 4.336 |
| 4,800 | 67.44 | 34.59 | 26.20 | 17.28 | 68,534 | 24,318 | 5.739 |
| 6,000 | 67.96 | 36.07 | 25.91 | 17.28 | 85,355 | 30,319 | 7.143 |
| After another 60 seconds | 68.29 | 36.65 | 26.48 | 17.86 | 85,358 | 30,320 | 7.143 |

**Up to 6,000 times remain unstable.** From the 600th to the 6,000th iteration (with a final pause of 30 seconds), the heap size in the official version increased by 9.83 MB. After removing the input field, the increase was 1.50 MB, and the free memory increased by 1.33 MB. Based on the difference in increments between the first two groups, the increase related to the input field is approximately **8.33 MB**, which averages to 1.54 MB per thousand iterations. Looking at the intervals, from 600 to 3,600 iterations, the increase was approximately 1.61 MB per thousand iterations; from 3,600 to 6,000 iterations, the increase was approximately 1.46 MB per thousand iterations. Each group only ran once, so this cannot be used to infer a linear increase throughout the entire process.

- There are five categories of objects, with **1.168, 1.170 MB per thousand operations** added in the preceding and subsequent sections. Starting from the 600th operation, the cumulative increase is 6.31 MB, including 75,632 dependent objects (2.42 MB), 27,006 dependent contexts (0.86 MB), two types of block-related allocations (totaling 2.59 MB), and 5,400 gesture sets (0.43 MB). During the same period, the storage for collections also increased by 1.23 MB. The dependent objects in the input box group and the idle group each increased by only 23 and 20 respectively.
- In groups 2,400 to 3,600, there were 5,496 new `SVGAttribute` elements and 4,182 new `SVGPathCommand` elements. There was no further increase in these numbers. The common fluctuations and the objects accumulated per instance were distinguished by dividing them into free groups and input-field groups.
- After a 60-second pause, the official version of the five categories of objects has only increased by 176 bytes, and no additional objects have been released from the previous accumulation. The heap sizes of the three groups have increased by approximately 0.58 MB. Among them, the combination of `icu::UnicodeSet` and its lists and pattern storage has increased by 0.40 MB. At this time, an independent project check is also being performed.
- In the official version, each sample point contains 223 instances of `NshView`, 1 instance of `NshTextView`, and 1 instance of `NSScrollView`. The initial, 1,800rd, and final `leaks` each measure 20,016 bytes, and the root structure consists of 3 reference cycles of `NSXPCConnection`. The temporary script files of the idle group are summarized in the last row of the table, and errors are reported. These files have been verified against three reports, and all measure 19,984 bytes. No incremental memory leaks were found, and the system objects with references continue to accumulate.

#### Which object counts stayed high?

Start the packaging client separately, enable `MallocStackLogging=lite`. Switch the interval to 100 ms, and perform 3,000 such switches. Take the memory graph without content, and use `malloc_history -callTree -invert -noContent` to retrieve the allocation stack by category. The trace will show changes in allocation size; here, we only compare the number of instances. The following is the net increment of `NSKeyValueDependency`. The same stack is counted only once.

| AppKit Allocation Path | 600 → 1,800 | 1,800 → 3,000 | Every time the switch is turned |
| --- | ---: | ---: | ---: |
| Scrolling view layout → `computedEffectiveCornerRadii` | 9,600 | 9,600 | 8 |
| Scroll View → `_safeAreaInsetsForFrame:inSuperview:withAdaptivityAxis:` | 3,600 | 3,600 | 3 |
| `NSTextFieldCell` Style and Material | 2,400 | 2,400 | 2 |
| `NSCell _updateTableViewContextForControlView:` | 1,200 | 1,200 | 1 |
| Other | 21 | 19 | < 0.02 |

[Switching sessions](../../../App.tsx) will recreate the [multi-line input fields](../../../components/workspace/daily/Composer.tsx). In NSH 0.8.1, the `nsh-platform-macos/src/text_input.rs` file uses placeholder labels and a scroll view in the `place` section. AppKit registers dependencies during the mounting and layout process. A round-corner path and a label path were examined. In memory diagrams with 600, 1,800, and 3,000 iterations, the same addresses, allocation stacks, and dependency tables were found. The paths observed using `leaks --trace` are `NshView → _dependencyInfo → _dependencyMap → CFSet → NSKeyValueDependency`. Address reuse is possible, and the decision-making criteria also include the total number of similar objects, the allocation stack, and the control group.

The growth of the two classes related to `NSKeyValueDependencyContext initWithInvalidationHandler:`. At 600 instances, each of these classes had 3,313 instances that used this initialization method. The stack of gesture collections was processed through `NSScrollView _scrollViewDidMoveToWindow`. These are the dependencies, callbacks, and gesture relationships registered by the system for the view. Kavo triggers repeated reconstructions, NSH selects native controls and their mounting methods, and AppKit manages the above dependency tables. This data only covers macOS 27.0 (26A5416b).

#### Attempts to reduce growth

| Temporary solution | Actual measurements/results | Determine/Decide |
| --- | --- | --- |
| The input box scroll bar is displayed only when the content overflows. | After 600 times, the number of dependent objects increased by 8,425, and the official version added 8,431. | The change in the indicator did not eliminate the scrolling view’s functionality. |
| Move the same empty input boxes to a new session node | After 600 times of dependencies, there are still 3,706 dependencies. During the static state, there are 336 `NshView` objects. The allocated heap is 27.52 MB. The official version has 223 objects, with a total size of 26.23 MB. | Only verification for view movement; no editing logic is bound. No total memory gain is displayed. |

Additionally, using pure AppKit, Kavo and NSH are removed. In the new process, there are four layers of regular views, placeholder labels, and scrolling containers. Every 90 milliseconds, the `documentView` is replaced with a new `NSTextView`. Every 300 milliseconds, there is a 5-second pause. The number of dependent objects at 0, 300, and 600 milliseconds is 363, 1,263, and 2,163 respectively. The context remains constant at 94 objects. However, the set of gestures increases from 42 to 6,342 and 12,642. The container hierarchy is different from that of Kavo; it is used solely to determine whether the text control still accumulates objects.

**Preserve the behavior of reconstructing the editor based on the conversation.** NSH’s `InputRef` does not have interfaces for resetting the input method and revoking the history. The `apply_value` function implemented in macOS directly returns the result when the text is the same; however, two empty drafts may have different undo histories. For safe reuse, the native layer needs to support resetting the editing state. During the re-testing process, not only should the increment be compared every thousand times, but also the cases such as clearing the input after completion, two drafts with the same text, switching between Chinese character groups, undoing after switching, and re-focusing should be considered. It is important to ensure that the content from the previous session is not carried over.

### Persistent composer experiment

**It is possible to keep the input box in its original position.** During the 600th to 1,800th iteration of the macOS prototype, the allocated heap increased by **51,680 bytes**. The two rounds of the official version saw increases of 2.14 MB and 2.47 MB, respectively. The total size of the five categories of objects in the prototype decreased by 192 bytes. There were approximately 14 dependent objects and 5 context-related objects when the input fields were created. The official version still uses NSH 0.8.1, and the input fields are recreated based on sessions.

2026-12-27 (UTC+8), Kavo `43ddae960` workspace and local NSH `98b97b1` copy. Continuing with the two empty draft sessions from the previous section, the independent packaging process was carried out, with the shortest interval being 90 ms. Each external click was checked against SQLite. The process was interrupted after 600 iterations in the first round; the table only listed the complete iterations from the beginning. The intervals were 7, 10, 10, and 30 seconds respectively. The original 6,000 tests were paused for 15 seconds at 1,800 tests. Additionally, `heap --addresses` was used to check each address individually. There was one instance of `NshTextView` and one instance of `NSScrollView`, and their respective addresses were identical throughout the process.

| Total switches | Official version heap MB | Original Heap MB | Prototype Sitting Process MB | Prototype Heap Fragments MB | Prototype Dependency Objects | Prototype Context | Five types of prototype objects: MB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 16.19 | 17.00 | 39.90 | 6.85 | 1,362 | 317 | 0.137 |
| 600 | 26.23 | 24.31 | 56.80 | 17.41 | 1,348 | 317 | 0.135 |
| 1,200 | 26.98 | 24.35 | 55.90 | 16.36 | 1,347 | 318 | 0.134 |
| 1,800 | 28.71 | 24.36 | 67.85 | 28.52 | 1,339 | 319 | 0.135 |

The total memory usage of the 600th to 1,800th process still increased by **11.05 MB**. During the same period, the heap fragmentation reported by `vmmap` increased by **11.11 MB**. These two metrics are of different magnitudes and cannot be directly subtracted. The last `leaks` report showed 13,136 bytes, which was measured only once at the end. During the sampling period, there were additional compilation and regression tasks. Additionally, the number of `NshView` instances decreased from 227 to 223. This round, the cumulative usage of native objects has significantly decreased. There is no evidence of a decrease in the total memory usage or long-term stability.

#### Editing state isolation

| Native use cases for macOS | After permanence, only the `value` is replaced. | Use `documentKey` in conjunction with this. |
| --- | --- | --- |
| Enter `x` in both sessions, then press ⌘Z to return to the first session | The draft is empty. | Preserve the `x` |
| In the character grouping, there is no loss of focus when switching between items. The next draft is `B🍐`. | Display old content `xpinyin` | Displays `B🍐`. Typing and undo still work at the end. |
| In the button callback, the session is terminated, and then the old editor arrives. | New document received: 1 edit | New document received 0 edits |

When the sidebar click triggers a loss of focus, the group text submitted by AppKit is reset to the draft state. When switching without loss of focus, the unsubmitted marked text is discarded. The prototype follows the same strategy as when switching: clearing the current editor’s undo and redo records. Only the draft state is restored when returning to the previous session. Both the official version and the prototype have passed the [Kavo native isolation test](../../../tests/perf/editor.ts). The prototype also has two cases where focus is not lost, along with 204 windowless tests. The group text is simulated using `app.compose`, and the candidate system window has not been tested in practice.

[Experimental steps and two patches](../../../tests/perf/editor/README.md) can be reproduced in a temporary copy. Memory sampling uses the initial prototype; subsequently, additional checks are added for late events in the same batch. The edit count, character groups, and selection areas of the windowless simulator are also reset simultaneously. Functional testing is carried out by re-running after these checks are completed. The type declarations used in the experiment or the Cargo package are not incorporated into the final build.

### Heap fragmentation during switching

**The fragments fluctuate within a certain range.** The prototype of the persistent input field has been switched 6,000 times. After reusing the list, the size of the warmed up fragments has decreased from 16.57–23.59 MB to 6.63–7.53 MB. The peak value of the switch in the official version has also decreased. The process occupancy still fluctuates after a one-minute pause. The number of objects dependent on AppKit continues to increase. [Complete results for each group](#6000-switches-before-and-after-list-reuse).

2026-12-27 (UTC+8): The same machine, the same group, 20 and 200 messages. Based on the `43ddae960` workspace. The previous **11.11 MB** represents the difference between two timestamps. The original sampling did not include per-region addresses, making it impossible to trace each byte of that time. This time, a similar increase was replicated based on the existing input field prototype.

#### Which memory pages grew?

The sampling intervals of 90 ms were continued, with sampling at 0, 600, 1,200, 1,800, 2,400, and 3,600 times. The sizes of the fragments were **8.06, 15.10, 20.13, 16.78, 15.41, 27.68 MB** respectively. The first and last elements of the idle groups with the same rhythm were 7.75 MB and 6.01 MB. Subsequent clicks were interrupted, and only the 3,600 samples that have been verified were analyzed in this round.

| Distributor reading, decimal MB | 2,400 times | 3,600 times | Change |
| --- | ---: | ---: | ---: |
| All Area Fragments | 15.41 | 27.68 | +12.27 |
| Among them, DefaultMallocZone fragmentation | 13.74 | 25.48 | +11.74 |
| Default Zone: Malloc Small’s dirty pages and swap space | 33.88 | 44.88 | +10.99 |
| Memory blocks allocated within the same range | 20.15 | 20.87 | +0.72 |
| Difference between the last two lines | 13.73 | 24.01 | +10.28 |
| Other Malloc Small (empty) dirty pages and swap space | 0.23 | 1.65 | +1.43 |

[Partition Statistics](../../../tests/perf/pages.mjs) maps the block addresses of `heap --addresses=all --noContent` to the range of `vmmap -wide -noCoalesce`. Only the default partition is counted. The difference in the size of ordinary small partitions increases by 10.275 MB, while the increase in empty partitions is 1.425 MB. The total increase is approximately **11.70 MB**, accounting for 95% of the fragmentation increase. The first two lines include the following sub-items. The two snapshots were collected in sequence, and the values are rounded; therefore, they cannot be considered as an exact physical memory bill.

Further deduplicate the data on the local 16 KiB pages. For each non-empty small block, subtract all active allocated whole pages from the dirty pages and swap space; negative values are treated as zero. Even if these pages are fully utilized, the remaining capacity still increases from 6.42 MB to 15.76 MB. It indicates that most of the additional capacity can be explained by pages that no longer have active blocks. Another temporary process called `malloc_zone_pressure_relief(NULL, 0)` was invoked 200, 400, and 600 times. In all three cases, only 0 bytes were released. The difference between before and after fragmentation is at most 0.11 MB. The client does not involve any forced recycling logic.

#### List or save overhead?

The persistent input box remains unchanged. The text in the main body is replaced with a uniform-width view. The snapshots of the regular switching are skipped, and both items are removed simultaneously. The selection items in the accessibility verification sidebar for all four groups are checked, so that the confirmation can still be carried out after each switch. The interval is at least 90 milliseconds, and after 1,200 iterations, it is left paused for 20 seconds.

| Text | Save | Peak process footprint (MB) | Idle process footprint (MB) | Allocated Heap MB | Fragment MB |
| --- | --- | ---: | ---: | ---: | ---: |
| Rebuild list | On | 107.19 | 54.94 | 23.60 | 17.72 |
| Empty view | On | 34.98 | 32.29 | 14.05 | 6.61 |
| Rebuild list | Off | 108.77 | 62.51 | 24.22 | 27.05 |
| Empty view | Off | 35.62 | 33.75 | 14.53 | 7.35 |

**Kavo control list lifecycle.** The old session container is completely recreated, and the NSH re-creates the list and visible rows accordingly. By retaining the text and removing the main body of the text, most of the peaks can be eliminated. Even after turning off the save function, the results can still be reproduced. In the new version, when both sessions are followed by the [text list](../../../components/workspace/Conversation.tsx), the NSH can reuse the lines within the text list. To continue reading the upper section, simply click on the [Conversation Anchor Point](../../subsystems/WORKSPACE.md#reading-conversations). The input field, approval process, and file preview all follow their own isolation rules.

Use two separate prototype packages to create and clean up counts for `Answer`. The switching occurs at a minimum interval of 190 ms, with 20 such intervals. This includes the first load. During the reconstruction of the list, **210** reply components are created, and **200** are cleaned up. After reuse, **11** components are created, and **0** are cleaned up. At the end of both groups, there are 10 and 11 components remaining, respectively. If we only consider the number of objects during the idle state, a large portion of temporary allocations during the switching process will be missed.

**NSH handles row creation, layout, and mounting.** We ran 20 additional switches on two persistent composer prototypes at intervals of at least 190 ms. With `MallocStackLogging=malloc` and `MallocStackLoggingNoCompact=1` enabled, we examined peak allocations using `malloc_history -callTree -highWaterMark -noContent`. Tracked heap peaks for rebuilding and reusing the list were 36.6 and 15.6 MiB respectively. Idle readings were 21.3 and 15.6 MiB. At peak, the largest branch of `nsh_engine::Driver::turn` dropped from 17.6 to 4.66 MiB and `nsh_platform_macos::Surface::drain` dropped from 7.30 MiB to 854 KiB. The stacks included `nsh_js::list::make_cell` and `NshView::new`. These branches may nest. Use them only to locate allocation paths.

**The macOS Disk Utility manages the released pages.** After the view object is released, dirty pages can continue to remain in the allocated area. There is evidence suggesting a reduction in the frequent mounting triggered by Kavo, and no evidence of a continuous accumulation of NSH list objects. The [AppKit dependency objects during repeated mounting](#which-object-counts-stayed-high) are calculated separately.

#### 6,000 switches before and after list reuse

Each configuration is run independently using a separate client package. The official version uses NSH 0.8.1. The input fields are set to use the corresponding [NSH and Kavo experimental patches](../../../tests/perf/editor/README.md). All four groups are saved as-is. After clicking outside, the temporary SQLite database is checked one by one, and the last instance is left idle for 60 seconds. Another old prototype is opened and waits without any clicks. All groups are sampled at the same rate, with the minimum interval changed to 50 ms. This is compared with the 90 ms interval mentioned above. There are other measurement processes and builds between samples, and the idle groups are not considered for accurate corrections.

Use `bun run perf:memory pages` for re-testing, with an optional parameter `90` to adjust the interval. The duration of initialization at each stage is 7, 10, 10, 30, 10, 10, 10, 30, 60 seconds. The script parses the addresses in the temporary directory and only prints the aggregated values. After the auxiliary function's timeout, only the original selection is written; if the time limit is exceeded, the process stops. The interrupted iterations are not included in the long-term test results.

In the table, each cell represents **Heap Fragment / Allocated Heap**, in units of MB. The last row maintains the same line length, and no further clicking is required.

| Cumulative number of times | Release build before | Release build with list reuse | Persistent composer before | Persistent composer with list reuse | Idle control |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 7.28 / 15.99 | 6.11 / 16.09 | 6.35 / 16.75 | 7.85 / 16.14 | 6.41 / 16.06 |
| 600 | 23.70 / 26.31 | 16.67 / 22.87 | 23.59 / 24.33 | 7.04 / 17.19 | 6.13 / 16.05 |
| 1,200 | 22.86 / 27.04 | 16.99 / 24.07 | 16.57 / 24.44 | 7.40 / 16.78 | 6.14 / 16.05 |
| 1,800 | 22.54 / 28.18 | 17.62 / 24.89 | 18.56 / 24.47 | 7.23 / 16.90 | 6.14 / 16.04 |
| 2,400 | 23.70 / 28.98 | 17.09 / 26.32 | 16.78 / 24.34 | 6.79 / 16.85 | 6.14 / 16.04 |
| 3,600 | 20.13 / 31.11 | 17.41 / 28.30 | 21.81 / 24.40 | 6.63 / 17.63 | 6.14 / 16.04 |
| 4,800 | 21.71 / 33.13 | 19.40 / 30.83 | 19.19 / 24.42 | 7.17 / 17.65 | 6.14 / 16.04 |
| 6,000 | 23.80 / 34.12 | 18.25 / 32.81 | 18.25 / 24.47 | 7.53 / 17.63 | 6.14 / 16.04 |
| After another 60 seconds | 18.04 / 34.11 | 18.35 / 32.69 | 18.25 / 24.48 | 7.53 / 17.63 | 6.13 / 16.05 |

| 6,000 times | Idle process footprint (MB) | Just wait for another 60 seconds. MB | Peak process footprint (MB) | 600 → 6,000 times heap increment, in MB | Growth across five object types over the same interval (MB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Release build before | 69.60 | 65.16 | 110.07 | +7.807 | +6.307 |
| Release build with list reuse | 67.78 | 67.68 | 98.12 | +9.943 | +6.335 |
| Persistent composer before | 54.95 | 57.00 | 109.81 | +0.146 | +0.001 |
| Persistent composer with list reuse | 41.47 | 41.29 | 42.96 | +0.443 | +0.001 |
| Idle control | 36.37 | 36.42 | 43.44 | -0.006 | +0.001 |

- **The fragments of the prototype are repeatedly raised and lowered.** Starting from the 600th occurrence, the memory usage fluctuated between 16.57–23.59 MB during list reconstruction, and after reuse, it remained between 6.63–7.53 MB. After reuse, the allocated heap sizes for the 3,600th, 4,800th, and 6,000th occurrences were all within the range of 17.63–17.66 MB. The dependency objects and context of the two prototypes only differed by 18 and 6 units starting from the 600th occurrence, which was the same as the idle group. A detailed check of `NshTextView` and `NSScrollView` revealed that each instance had only one instance throughout the entire process, and the address remained unchanged. No increase of 11 MB per thousand occurrences was observed. Only one round was performed for each group, so a long-term upper limit cannot be determined at this stage.
- **The peak value of the official version has decreased, and the results of the stabilization test are unstable.** The peak size has decreased by 11.95 MB. The 6,000th instance has a size reduction of 5.56 MB. After further waiting, the size increased by 0.31 MB. The process usage has increased by 2.52 MB. The reuse list does not eliminate the repeated mounting of input boxes; the five types of objects still increase by approximately 1.17 MB per thousand instances. In both official versions, each sampling point has only one input box and a scrolling view, but the address is changing.
- **The allocated heap increment in the 600th to 6,000th official release is 2.136 MB larger.** The new version is 3.44 MB smaller on the 600th occurrence, and still 1.30 MB smaller on the 6,000th occurrence. Comparing the increments by type, ICU has an increase of 0.43 MB, unclassified `non-object` has an increase of 0.42 MB, method cache has an increase of 0.22 MB, and `NSMapTable` has an increase of 0.14 MB. The new version of `NSConcreteTextStorage` has 1, 61, and 57 occurrences on the 1,800th, 3,600th, and 6,000th occurrences, respectively. The old version corresponds to 16, 13, and 16 occurrences, respectively. The number alone cannot determine the owner. The increments for the five types of objects differ by only 0.028 MB. Other differences still need to be measured repeatedly, and they are not all attributed to the list or input fields.
- After additional waiting time, the `leaks` values for the four groups, in the order specified in the table, are 19,936, 13,280, 19,680, and 19,856 bytes respectively. The idle group has a size of 13,344 bytes. Only the endpoints of each group were measured. They do not include allocations that are still referenced, and thus cannot be used to determine whether there is any leakage.

**Comparison limits.** A set of components from the previous official version was launched in the system’s temporary directory. A sandbox expansion warning occurred; at 1,800 instances, there were 1,803 `MenuElement` elements, with the heap size reaching 42.09 MB. In the `target/` directory of the workspace, the same application measured 0 instances and 28.30 MB. The reason is not yet determined. For consistency, the latter directory structure will be used in this section. The experiment also included retaining additional containers; each switch increased the number of dependent objects by approximately 15. Removing these containers reduced the number to around 14. The use of experimental versions of input components and official NSH test packages was not included in the comparison. All versions in the table used native NSH 0.8.1 and official input components.

#### Did switching and scrolling up get slower?

After the memory long-term testing is completed, run three pairs of [windowless workspace test cases](../../../tests/perf/workspace.ts) in the order of old-new-old-new. Each round of warmup is performed 3 times, and 20 samples are taken. The table shows the median values for each round, with the unit being milliseconds. The testing uses simulated storage, and the timing does not include the delays associated with actual SQLite write operations and screen display. Single-task compilation still occurs in the background.

| Official Version Operations | Before p50 | After p50 | Before p95 | After p95 |
| --- | ---: | ---: | ---: | ---: |
| Switch from searching to 200 messages | 10.096 | 9.572 | 11.444 | 10.245 |
| Scroll up 480 points | 1.255 | 1.265 | 1.518 | 1.438 |
| Type one character | 0.467 | 0.445 | 0.572 | 0.606 |

The p50 and p95 values decreased significantly after the switch. The median values were 5.2% and 10.5% lower, respectively. The time taken for rolling and inputting data at the tail end of the process was inconsistent. During another memory test, the p95 value increased from 2.871 to 3.246 milliseconds. This reduction in background load did not lead to a repeatable result.
