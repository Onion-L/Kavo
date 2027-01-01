# Kavo Performance Baseline · NSH 0.11.1

On 2026-12-27 we compared official NSH 0.8.1 (`98b97b1`) and [0.11.1](https://github.com/longbridge/nsh/releases/tag/v0.11.1) (`9b9260c`) with Kavo `9c7e83663` on the same Apple M5 (10 cores, 32 GiB, macOS 27.0 arm64). The CLI, runtime, and `nsh-core` changed together. Both versions reused the session list and remounted the composer per session without the persistent composer patch. Rust 1.97.1, Bun 1.3.11, SQLite 3.54.0.

The subsequent development can directly run `bun run perf docs/archive/perf/NSH-0.11.1.md`, and read the 12 items in the 0.11.1 section of this page, including p50 and p95. The performance of native windows and packaged clients will be tested separately. Old data can be found in [Initial Baseline](BASELINE-87B2300E4.md) and [Final Version after Reuse List](BASELINE-87B2300E4.md#6000-switches-before-and-after-list-reuse).

**After the upgrade, the peak value has decreased. The switching speed has become more stable and faster. The memory increase after warmup remains.** There were changes to the interface between the last optimization and this upgrade. The effectiveness of the upgrade can be seen in the right two columns. The historical data is only used to determine the previous level.

| Metric | After the last optimization, 0.8.1 | Homogeneous Code 0.8.1 | Homogeneous Code 0.11.1 |
| --- | ---: | ---: | ---: |
| Windowless search switch: p50 / p95 (ms) | 9.572 / 10.245 | 9.808 / 10.795 | 10.624 / 13.775 |
| Packaged Client Peak (MB) | 98.12 | 94.68 | 82.95 |
| After 6,000 iterations, let it stand for 60 seconds (MB) | 67.68 | 72.24 | 76.94 |
| 600 → 6,000th allocated heap increment (MB) | +9.943 | +7.324 | +10.977 |
| Incremental increase for five categories of objects during the same period (in MB) | +6.335 | +6.299 | +6.308 |

Later, on the same version of NSH, a test was conducted for [session switching with only the current ID saved](../../perf/SESSION-SELECTION.md). This page retains the baseline data from before the optimization.

## 6,000 consecutive switches in the packaged client

Run `bun run perf:memory pages 50` on macOS. Also run `bun run perf:memory pages-idle 50`. Both commands require accessibility permissions. For older versions, use the independent copy of `9c7e83663` and version 0.8.1 CLI.

Use the local signature application from the [pages scenario](../../../tests/perf/memory.sh) and the same SQLite snapshot. Each process has its own temporary directory. The external auxiliary function alternates between 20 and 200 messages in the session, with a minimum interval of 50 ms. It confirms that the selected session has been written to SQLite. There is no test-driven mechanism within the process. MB is in decimal form, and the physical footprint is taken as the median of the last 5 seconds. The peak value of the process is the highest value throughout the entire lifecycle. After each batch is completed, it returns to the long session, followed by a 30-second pause before another 60-second sampling.

Each version has two complete runs, with 12,000 runs each. The second run is taken as the unit, in MB. The two versions run simultaneously, with the two runs starting in a different order. The second run is conducted after the compilation of this project is completed. During certain periods, independent native window testing is also carried out. The comparison data is used to determine trends, without deducting the idle group.

| Total switches | Process 0.8.1 | Process 0.11.1 | Heap 0.8.1 | Heap 0.11.1 | Fragment 0.8.1 | Fragment 0.11.1 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 39.14 | 34.78 | 16.24 | 14.88 | 7.49 | 7.89 |
| 600 | 62.49 | 62.33 | 23.67 | 25.52 | 22.86 | 23.70 |
| 1,200 | 63.88 | 64.78 | 24.66 | 28.55 | 23.38 | 23.17 |
| 1,800 | 64.69 | 66.34 | 25.69 | 30.03 | 23.28 | 23.17 |
| 2,400 | 65.96 | 67.62 | 26.62 | 30.91 | 23.28 | 23.49 |
| 3,600 | 67.50 | 69.55 | 28.06 | 32.91 | 23.49 | 23.49 |
| 4,800 | 71.01 | 75.42 | 30.03 | 35.07 | 25.06 | 26.42 |
| 6,000 | 72.50 | 77.01 | 31.00 | 36.50 | 25.59 | 26.84 |
| After another 60 seconds | 72.24 | 76.94 | 30.99 | 36.50 | 25.59 | 26.84 |

- **The peak has decreased, but the continuous growth continues.** The peak value of this round has decreased from 94.68 MB to 82.95 MB, a decrease of −12.4%. The memory usage for the 600th to 6,000th processes has increased by 10.01 MB and 14.68 MB, respectively. The allocated heap sizes have increased by 7.324 MB and 10.977 MB, with a total increase of 3.65 MB. The increments are calculated based on the unrounded heap byte values.
- **Five categories of objects still increase by approximately 1.17 MB per thousand times.** The increase in the old version compared to the same period of the previous version is 6.299 MB, while the new version adds 6.308 MB. Each update in the new version has approximately 14 `NSKeyValueDependency` properties and 5 `NSKeyValueDependencyContext` properties. The other three categories are `__NSMallocBlock__`, `__NSExactBlockVariable__`, and `Swift._SetStorage<Gestures.RelationDefinition>`. Calculated based on 600 → 3,600 and 3,600 → 6,000, the increase per thousand occurrences in the new version is approximately 1.168 MB, indicating no slowdown.
- **The additional differences mainly lie in the unclassified allocations.** The `non-object` values in the `heap` range from the 600th to the 6,000th position. For the old version, this corresponds to a size of 16.21 MB to 16.17 MB. For the new version, it corresponds to a size of 18.55 MB to 21.80 MB. This item can explain approximately 3.29 MB out of the 3.65 MB difference. The new version has reached a size of 20.67 MB after 1,200 downloads. The last 1,200 downloads only added a small additional size of approximately 0.016 MB. The growth rate in the latter period has slowed down, but this does not allow us to determine an upper limit based on this. The allocation stack is not recorded, so it cannot be attributed to a specific NSH, Kavo, or system object.

The external observation process temporarily records the time from the moment of the `AXPress` call until the first occurrence of the target session. There are 6,000 samples per version; the p50 value ranges from 9.115 to 9.090 ms, and the p95 value ranges from 21.255 to 18.525 ms. This includes the time spent on auxiliary function calls and SQLite polling. When no hit occurs, a wait of 7 ms is recorded. It is not possible to infer any improvement of several tens of microseconds or the timing of image display.

The first round of upgrades includes parallel compilation. After an additional pause, the size increases from 71.58 MB to 75.40 MB, with a peak of 100.37 MB to 88.57 MB. At the 3,600th iteration, both versions of `CFString (Storage)` remained above 8.5 MB, and at the 4,800th iteration, the size dropped below 0.02 MB. The old version experienced a 4.50-second wait time once, and the first-round delay is not used to determine the speed of the version. The new version’s idle time was lost after the 1,200th sample, and it was rerun independently from the beginning. The complete idle group size increased from 600 to 6,000 samples, from 32.64 MB to 32.57 MB. Meanwhile, the heap size decreased from 14.79 MB to 14.79 MB. The five types of objects increased by approximately 0.001 MB.

After the second round of final settling, both versions of `leaks` reported 19,856 bytes, with the idle group reporting 20,016 bytes. However, the allocated memory that is still referenced is not included in this number, so leaks cannot be ruled out based on this figure.

## Native window

Press `bun run perf:native desktop`. The [macOS examples](../../../tests/perf/desktop.ts) and [statistical rules](../../../tests/perf/native.mjs) are listed in order of priority; each uses a new Release host, with a frequency of 120 Hz. There is a 50% chance of switching between cycles, with a pause of 60 seconds between cycles. The frame duration is a rolling statistics of NSH updates to the main thread. The highest p95 value is taken from each cycle in the table. The window process includes a test driver, and should be considered separately from the packaged application mentioned above.

| Version | Triple-Rank Highest Frame p95 (ms) | Three-run mounting operation mid-range | Start → 150 intervals of standing (MB) | Static JS Heap (MB) | Nodes |
| --- | --- | --- | --- | ---: | ---: |
| 0.8.1 | 7.03 / 7.15 / 5.10 | 74 / 74 / 73 | 48.2 → 57.4 | 2.3 | 319 |
| 0.11.1 | 6.10 / 13.67 / 11.40 | 50 / 54 / 53 | 40.8 → 51.8 | 2.4 | 319 |

**Mounting operations have decreased, and the frame time has improved significantly.** There are other measurement processes for the full test. The old version was tested once during the compilation process, with the highest frame p95 being 13.42 ms. After stopping other benchmarks, each version was re-tested 150 times, with only the three-frame transitions being preserved. Each segment was shortened to 4 seconds. The highest frame p95 for each frame in the old version was 11.74 / 10.95 / 9.91 ms, while for the new version it was 8.15 / 5.40 / 12.20 ms. The first two frames decreased, while the third frame increased. Both versions had frames with a duration of 8.33 ms, with frames occurring at a frequency exceeding 120 Hz. The frame duration is not equal to the end-to-end latency of a single transition.

The same process then scrolled up and down alternately for three rounds of 30 seconds each. Median frame p95 values across the three rounds changed from 0.23 / 0.22 / 0.21 → 0.32 / 0.41 / 0.49 ms. The longest frame went from 3.03 → 4.31 ms. Over-budget readings were 0% in every round of both builds. These figures exclude actual screen presentation time.

## Workspace and SQLite

After warming the toolchain, run `bun run perf` in old/new, new/old, old/new order. Use 3 warmups and 20 samples per item per round. The table shows median percentiles across three rounds and the maximum across all three rounds' samples. Times are in ms. Positive values mean slower. With simulated storage, switching starts on submitting search results and opens a session with 200 messages. It excludes actual SQLite persistence and rendering.

| ID | Operation | 0.11.1 p50 | 0.11.1 p95 | 0.11.1 Maximum | 0.8.1 p50 | 0.8.1 p95 | Δp50 | Δp95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| load1 | Load 1 session | 0.152 | 0.219 | 0.230 | 0.151 | 0.171 | +0.7% | +28.1% |
| save1 | Edit a draft and save 1 session | 0.351 | 0.434 | 0.529 | 0.341 | 0.512 | +2.9% | -15.2% |
| load200 | Load 200 sessions | 11.170 | 11.701 | 13.099 | 11.307 | 11.639 | -1.2% | +0.5% |
| save200 | Edit one draft and save 200 sessions | 12.892 | 14.022 | 16.646 | 12.434 | 13.375 | +3.7% | +4.8% |
| empty | Open an empty workspace | 5.093 | 8.269 | 19.645 | 4.437 | 5.109 | +14.8% | +61.9% |
| restore | Open a workspace with 101 sessions | 19.976 | 27.754 | 50.832 | 19.015 | 20.501 | +5.1% | +35.4% |
| search | Open search with ⌘K | 8.875 | 15.149 | 23.644 | 7.524 | 8.686 | +18.0% | +74.4% |
| filter | Paste a keyword to filter down to 1 session | 4.061 | 5.609 | 11.786 | 3.263 | 3.958 | +24.5% | +41.7% |
| switch | Press Enter to switch to a session with 200 messages | 10.624 | 13.775 | 37.558 | 9.808 | 10.795 | +8.3% | +27.6% |
| scroll | Scroll up 480 points in a long session | 7.419 | 19.286 | 112.205 | 1.217 | 1.422 | +509.6% | +1256.3% |
| input | Type one character in a long session | 0.605 | 1.129 | 1.542 | 0.463 | 0.588 | +30.7% | +92.0% |
| flush | Commit a snapshot when the draft timer fires | 6.101 | 9.592 | 13.922 | 6.148 | 6.314 | -0.8% | +51.9% |

Switch p50 increased in all three runs, from 9.632–10.014 → 10.553–10.813 ms. The new version's p95 readings varied widely at 12.791, 13.775, and 24.196 ms. In three other pairs run alongside native tests, switching p50 changed from 9.768 → 10.595 ms and p95 from 10.756 → 11.944 ms. Scrolling up also rose from 1.293 to 7.278 ms at p50. The table above uses three pairs run independently after native measurements finished.

Both versions use the same [workspace script](../../../tests/perf/workspace.ts). After module import, the [new test host](https://github.com/longbridge/nsh/blob/9b9260cd8ce04e797729e424c6188f79715bce85/crates/nsh-testing/src/run.rs#L648-L653) switches the driver's `performance.now()` to the app's simulated clock. The script retains the system timer at module load and still uses the simulated clock to advance the draft timer. Initial runs with negative, zero, or fixed frame interval readings were discarded. Both versions received `--release`. Cargo logged `dev` for both headless hosts and Release for SQLite tests.

When using `--trace`, each test was executed 44 times, with 11 mounting operations. The new version has slower window scrolling; the difference cannot be explained solely by the number of operations. The debugging host also reported warnings about signals being written in the [Transcript](../../../components/workspace/Transcript.tsx#L164) section within the effect section. The overhead of these operations was not measured separately.

## Local sending and isolation checks

`bun run perf:native send` uses the [local backend test double](BASELINE-87B2300E4.md#send-path). Each backend and each version is subjected to 30 rounds of testing. The top 20 rounds after warmup are recorded in milliseconds. Each cell in the table represents the transition from **0.8.1 to 0.11.1**. The two sections at the end of the table are related to the preparation and saving steps of Kavo. The test double process can be independently timed within the external intervals. The mixed sections include adapters, pipelines, and scheduling. The data for each column is calculated independently and cannot be added together. There is no real model or network latency involved.

| Next round | Two local sections | Test double processing | Mixed sections | To the first paragraph of the text | Save completed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Codex p50 | 1.140 → 1.279 | 0.023 → 0.035 | 1.024 → 1.208 | 1.617 → 1.891 | 2.177 → 2.523 |
| Codex p95 | 1.382 → 1.761 | 0.037 → 0.046 | 1.641 → 2.214 | 2.528 → 3.341 | 3.168 → 4.023 |
| OpenCode p50 | 1.637 → 1.687 | 0.816 → 0.796 | 60.422 → 59.266 | 60.035 → 58.992 | 62.821 → 61.846 |
| OpenCode p95 | 2.436 → 2.424 | 1.439 → 1.120 | 79.774 → 71.947 | 80.283 → 69.652 | 83.932 → 74.725 |

- Both versions passed the draft, undo, redo, selection, and character group checks using `bun run perf:native editor`. When the new version was run using `bun run perf:memory editor`, there was one instance of `NshTextView` and one instance of [`NshTextScrollView`](https://github.com/longbridge/nsh/blob/9b9260cd8ce04e797729e424c6188f79715bce85/crates/nsh-platform-macos/src/text_input.rs#L3573-L3577) for each of the 600th, 1,200th, and 1,800th samples. The addresses were different from those at the start of the process.
- In the 0.11.1 desktop test, the `import.meta.url` property is set to `file:`. This fix ensures that after parsing the test directory, the `bun run check` command works correctly. A total of 298 items passed the test. The two performance test cases that were skipped by default were executed in this benchmark. The number of unexpected CLI starts is zero.
