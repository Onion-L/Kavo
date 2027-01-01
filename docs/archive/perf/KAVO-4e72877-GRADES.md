# Kavo performance retest and analysis of eight metrics

Tested on Apple M5, 32 GiB memory, macOS 27.0, ARM64 architecture, and with a refresh rate of 120 Hz. Date: 2026-12-31. NSH 0.11.1 (9b9260c), Rust 1.100.1, Bun 1.3.11. Based on the same workspace as 4e72877b2, any changes made before this round are retained. Compared with the previous complete evaluation, the number of items for grade A has increased from 72 to 75. The existing grades A remain unchanged. The total score has increased from 94.85 to 96.68. It remains at level A. The memory dimension remains B, while the other nine dimensions are all A.

## Official scores

Run the following command on the unlocked macOS desktop, according to the [Evaluation Rules](../../perf/EVALUATION.md). The fixed baseline remains 7becbc0. The median of the three specified values for each item is used. The program, thresholds, weights, input scale, and timing boundaries remain unchanged.

```sh
RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score --rolling target/ratings/2026-12-31T02-16-14.362Z/snapshot.json
```

The last snapshot time was 02:16:14.362 UTC, and this time it is 03:50:17.978 UTC. The complete report and snapshot of this machine are located at `target/ratings/2026-12-31T03-50-17.978Z/`. Perform the following commands on the product files: `git diff HEAD -- App.tsx UiPreview.tsx components ext assets tools nsh.json nsh.lock bun.lock tsconfig.json package.json | git hash-object --stdin`. The previous value before the change was `f50415bb77892c45d247d2c4e22bf8659bfc976d`, and this time it is `3a53507e7bcecc0851a6b8d836e68a95a86f1664`.

| Metric | A: Upper limit | Last time | This time | This time, three rounds |
| --- | ---: | ---: | ---: | ---: |
| Open empty workspace p95 | 10 ms | 18.11 B | 8.80 A | 9.23 / 8.80 / 8.49 |
| Open 101 conversations in the workspace p95 | 30 ms | 31.88 B | 21.49 A | 21.97 / 21.49 / 20.45 |
| Native input p95 | 50 ms | 185.53 C | 184.99 C | 191.21 / 184.99 / 184.18 |
| Enable search natively at p95 | 50 ms | 224.76 D | 239.73 D | 239.73 / 248.47 / 217.52 |
| Native click-to-switch p95 | 50 ms | 476.73 D | 252.45 D | 258.06 / 249.46 / 252.45 |
| Packaged Version: Idle Physical Resource Usage | 30 MB | 51.97 C | 51.99 C | 52.53 / 51.99 / 51.94 |
| JS heap at end of idle period | 4 MB | 5.30 B | 5.10 B | 5.10 / 5.10 / 5.10 |
| Maximum idle node growth | 5 items | 31.00 C | 0.00 A | 0.00 / 0.00 / 0.00 |

- The main reasons for empty work areas, session restoration, and additional nodes are within the project. The changes in topic calculation and empty input areas are independently compared before and after the changes. All three formal results are rated as A. After all the switches, a total of 427 nodes were checked.
- Input, search, and switching are constrained by the test-driven lower limit. The native search takes 14.97 ms, while the switching takes 224.28 ms. However, the changes in these metrics when switching between machines did not reach such a significant level, and these differences cannot be entirely attributed to product modifications.
- The JavaScript heap is primarily influenced by the amount of application code, the status of the workspace, and interface objects. The idle physical resources include native windows, runtime, extensions, and full application load. Both factors are cost-related on the project side. There are no provisions for deleting elements that do not meet standards, hiding content, or adjusting sampling.
- This packaged version took 1108.03 ms to start for the first time, and 796.61 ms for the last time. The median time for three separate scoring processes during cold starts has decreased from 268.94 ms to 261.04 ms. The slow samples during the first startup need to be retained, as the current data cannot determine the cause of this phenomenon.

## Scope of verification

A comprehensive check includes type verification, static analysis, source code constraints, resource management, testing, and native extension checks. The application testing passed with 864 items, and 14 items were skipped. Rust has ignored 14 items and kept 252 items. The number of failures is 0 for all cases. Also, run `bun run perf:native editor`. In macOS, features such as text drafting, clearing, selection, undo/redo, quick switching, and proper handling of Chinese characters are also available. Regression testing also covers the period before and after the empty input fields are cleared, as well as the continuous input operations and the saving of draft documents.

Local protocol test double and real CLI groups. All 8 local adapters have an official score of A. Among the 9 independent CLI entry points, the Grok SDK bridge requires authentication three times in the isolated environment. The native grokCli is ready three times, and all other entry points are ready. The handshake and process tree memory of the real CLI are not included in the total score. No online model was called, no other platforms were tested, and the completion time of real user tasks and the final screen display were not measured. No unexpected CLI startup was found. The limited observation period cannot prove long-term absence of leaks.

## App changes

- The built-in themes include light and dark versions that are calculated as needed and reused. When calculating contrast, the background brightness is fixed, and each candidate color is rounded to an integer channel according to the original rules, with a 24-bit two-color encoding retained. This result is consistent with 35 themes, 480 color palettes, 864 conventional color combinations, and 800 boundary input scenarios compared to the previous method. Further testing revealed that extreme OKLCH input can cause the intermediate colors to fail to be parsed. The original rollback behavior has been restored, and the issue has been included in the testing process.
- When switching between macOS sessions quickly, a reusable empty input area is retained. It is released after a 1-second pause from the switching. Sessions containing a draft or those that are returning to the draft state continue to follow the original policy. The isolation checks for groups, content changes, and expired sessions remain as before.
- The solution adopted is to avoid immediately terminating the previous input area every time a switch is made. The time taken for the click-to-frame callback has increased from 11.34, 11.43, and 11.59 milliseconds to 24.47, 16.72, and 17.12 milliseconds, respectively. A comparison of the same items in the final solution is shown in the table below.

## Sources of native interaction latency

Test mode for NSH 0.11.1 in the same machine and the same project. The minimum window includes only the switch button, the switchable text, the editable input area, and the shortcut key search box. No Kavo services or database is called. The same native extension is retained. Each round lasts for 15 seconds, with 13 inputs and searches each. The first 3 inputs are excluded, and 50 clicks are included in the total count. The median times for p95 in each round are 177.23 ms, 208.75 ms, and 239.81 ms, respectively. The minimum single-time durations are 172.03 ms, 204.25 ms, and 205.30 ms, respectively.

The line 87 in the src/agent.rs file of nsh-testing 0.11.1 sets the value of QUIET to 100 ms. The native paths for press_keys, press, and type_text are all settled, as indicated in lines 2556, 3377, and 3454. Starting from line 3743, the system waits for at least 100 ms after the engine has processed the input. This wait time may be extended due to new batches, animations, or window events. According to the existing interfaces and original scoring criteria, none of the three items can reach 50 ms. The processing of the application, window response, and the test driver all interact with each other. Therefore, it is not possible to directly subtract the results of two experiments to calculate the Kavo time.

The independent diagnostic copy is processed at the entry point of the editing, shortcut key, and session selection handling functions. It uses the performance.now of the same process to measure the time until the first confirmed draft, the search window status, or the requestAnimationFrame callback when the target session and its 20/40 messages are ready. The timing is carried out according to the original interaction steps, and the scoring script is not modified. The callback includes the time taken to wait for the frame, and it is not possible to determine the moment when the user sees the first frame. Each pair of runs alternately before and after the current iteration, for a total of three pairs. Each window is left idle for 6.5 seconds, followed by 50 clicks, followed by another 16.5 seconds of idle time. Then, the input and search operations are performed 13 times each, with the first 3 times being excluded from the calculation. This set of tests is completed before the final color value retraction protection. After the protection is applied, another test run is performed for the reverse comparison and formal scoring.

The unit is in milliseconds. The values in parentheses represent the range for the third quartile (p50), and both p50 and p95 are taken as the medians of the third quartile. The maximum value is taken from all retained samples. All 6 windows have been completed, with no missed hits and no unexpected CLI starts.

| Observation boundary | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum |
| --- | ---: | ---: | ---: | ---: |
| Input to Frame Callback | 5.21（2.65–5.43） | 7.03（4.93–7.19） | 8.08 / 9.18 | 8.68 / 9.27 |
| Found frame callback | 6.76（6.33–6.91） | 7.02（5.95–9.71） | 11.81 / 11.14 | 12.20 / 11.72 |
| Switch to frame callback | 11.92（11.54–12.53） | 11.72（11.67–12.00） | 15.98 / 15.84 | 25.59 / 24.61 |
| Driver input | 178.48（177.17–179.34） | 177.49（166.17–177.67） | 183.89 / 183.34 | 184.41 / 183.51 |
| Driver Search | 214.23（213.91–215.41） | 214.36（211.68–215.13） | 228.14 / 231.82 | 231.04 / 232.19 |
| Driver switching | 232.37（231.80–233.74） | 231.70（231.18–231.80） | 252.90 / 252.01 | 381.64 / 364.90 |

The median of the three pairs in the frame callback is increasing, with an increment of 1.82 ms, which is less than the extreme difference of the previous three rounds, which was 2.78 ms. There is no evidence that the user input has improved the performance. The delay caused by immediate termination is not replicated in the fast switching scenario. Samples with a drive switch time exceeding 250 ms include automated waits, and thus cannot be considered as evidence of main thread blocking.

## Memory breakdown

- The test host in the same release mode has a minimum window JS heap of approximately 0.5 MB. The diagnostic copies retain the complete modules, with only the minimum window and initialization workspace data displayed. The remaining interface, excluding the dialog area, occupies 3.5, 3.8, and 4.5 MB respectively. The complete interface initially occupies approximately 5.1 MB. Each split window is observed for 5 seconds. These values should not be used to determine the exact cost of each module. In the default release build, the dynamic imports are still included in the main package. There is no replacement of the runtime or changes to the release process.
- The real window alternation starts from node 427. After switching, the previous state becomes 458, and after switching again, it returns to 427. The JS heap sizes are 5.3 MB and 5.1 MB respectively. After the timer expires, some nodes will disappear only after the host has cleaned them up. A delay of 1 second is the time when the cache is released.
- Launch the packaged app in a separate isolated process with synthetic sessions of 100 and 10 turns. Starting 3 seconds after launch, measure 8 seconds idle. Switch 50 times at least 100 ms apart, verifying the selected record each time. Idle another 15 seconds. Use the median of one sample per second over the last 5 seconds. All three pairs passed. No heap snapshots were taken before measurement. After switching, counts of NshTextView and NshTextScrollView both fell from 2 to 1. This is a short comparison. Formal scoring uses 60 seconds idle initially and after each of three switching rounds.

| Before the change / After the change (MB) | Pair 1 | Pair 2 | Pair 3 |
| --- | ---: | ---: | ---: |
| Before switching, remain still | 49.05 / 49.30 | 47.74 / 48.50 | 48.06 / 48.51 |
| After switching, let it stand | 52.41 / 51.41 | 51.32 / 48.69 | 51.69 / 48.66 |
| Cumulative peak of the process | 53.10 / 52.45 | 51.99 / 52.40 | 52.32 / 52.23 |

Under the same native extension, window size, packaging options, and accessibility check settings, the minimum package for the regular input field and two switchable texts occupies 28.46 MB during the first startup. After three idle periods, the physical memory usage drops to 28.53 MB and 28.67 MB. The previous complete package, which was tested in conjunction with these changes, occupied 51.81 MB, 51.95 MB, and 52.04 MB respectively. The minimum package serves as a reference point and does not represent a hard limit for the system. The memory usage of the complete interface, including data, fonts, layout, code, and host resources, cannot be attributed entirely to external factors.

Compare the complete package with the independent cold start. Each time a new isolated directory is used, wait for 10 seconds before taking samples for 5 seconds. The first sample is listed separately; the time before the change is 296.85 ms, and the time after the change is 1430.68 ms. The package before the change has already been compared in previous tests, so the system cache and signature check status cannot be guaranteed to be the same. Both types of packages reported macOS sandbox_extension_issue_file_to_process logs, and both window readiness and sampling were successful. It is not possible to determine whether the logs are related to the slow start.

| Before the change / After the change | Pair 1 | Pair 2 | Pair 3 |
| --- | ---: | ---: | ---: |
| Cold start ready | 273.14 / 229.03 | 280.54 / 264.12 | 265.24 / 238.81 |
| Idle MB after cold start | 51.50 / 53.40 | 52.13 / 52.22 | 51.84 / 52.43 |

After a cold start, the idle physical memory usage increased slightly in all cases. The median value rose from 51.84 MB to 52.43 MB. The release of the old input area mainly affected the memory usage after the switch. This issue cannot be resolved by simply reducing the initial interface memory usage to 30 MB.

## Workspace and streaming updates

Run workspace and streaming cases separately in release mode on the same machine with fixed data and offline doubles. In the three pairs with the old build first, empty workspace and 101-session recovery p95 values were 18.325 / 8.474 ms and 30.779 / 20.997 ms respectively. The following three pairs ran the new build first after adding fallback for extreme colors. Discard the first 3 of 23 trials each round. Times are in ms. Each of six runs passed 47 tests with no unexpected CLI launches. Workspace opening ends when the host completes open, distinct from process cold start. Streaming timing ends at layout.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 17.530（17.358–17.558） | 8.172（8.108–8.213） | 18.593 / 8.821 | 24.782 / 9.629 | 2.15× |
| restore | 30.006（29.592–30.063） | 20.676（20.281–20.886） | 30.926 / 22.534 | 44.663 / 26.135 | 1.45× |
| search | 2.777（2.749–2.798） | 2.771（2.731–2.788） | 3.062 / 3.096 | 4.527 / 3.934 | 1.00× |
| filter | 1.058（1.010–1.058） | 0.967（0.967–1.016） | 1.240 / 1.351 | 1.643 / 1.823 | 1.09× |
| switch | 8.644（8.607–8.887） | 8.482（8.452–8.689） | 9.779 / 9.552 | 17.163 / 12.470 | 1.02× |
| scroll | 3.765（3.729–3.797） | 3.759（3.724–3.807） | 4.061 / 4.116 | 8.070 / 6.654 | 1.00× |
| input | 0.530（0.528–0.541） | 0.534（0.524–0.534） | 0.670 / 0.776 | 1.289 / 1.256 | 0.99× |
| flush | 0.049（0.046–0.049） | 0.047（0.046–0.048） | 0.075 / 0.082 | 0.119 / 0.105 | 1.04× |
| prose | 1.070（1.058–1.081） | 0.648（0.624–0.674） | 1.141 / 0.729 | 1.226 / 0.943 | 1.65× |
| code | 1.010（1.008–1.038） | 0.595（0.593–0.613） | 1.093 / 0.644 | 1.165 / 0.899 | 1.70× |
| long | 2.182（2.176–2.196） | 1.769（1.745–1.775） | 2.326 / 1.922 | 3.488 / 2.041 | 1.23× |
| tool | 2.435（2.418–2.472） | 1.183（1.169–1.213） | 2.578 / 1.292 | 2.687 / 1.364 | 2.06× |

## Regression warnings in the official report

The last complete score and this time have four consecutive rounds of slowdowns, which exceed the original fluctuation range. Both scores remain at A. The retest does not replace the official score.

| Project | Last time → This time | Alternating re-testing on the same machine |
| --- | ---: | --- |
| Claude: Local test, double resume, continue the conversation to the main text, p95 | 28.98 → 33.98 ms | 29.75 → 28.52 ms; there was no continuous slowdown. |
| This machine’s PTY to prompt p95 | 16.39 → 19.65 ms | Two sets of the same Rust test results: 22.20 / 19.51 ms; there is a fluctuation across rounds. |
| The packaged version occupies the maximum additional space in physics. | 0.45 → 3.60 MB | The median of the three pairs of short measurements: 4.18 → 3.74 MB |
| Packaged Version Peak CPU | 21.34% → 25.03% | Median of peak values for each process in the three short measurements: 25.36% → 23.37% |

In formal packaged tests initial idle footprint fell from 48.56 to 45.78 MB. After three switching rounds, idle values changed from 48.91, 49.01, 48.81 to 49.20, 49.38, 46.71 MB. The lower starting point amplified relative growth, which had receded by the final reading. In short tests each new process waited 3 seconds, idled for 8 seconds, and ran three sets of 50 switches at least 100 ms apart, checking SQLite each time. Each set ended with 10 seconds idle, using the median of the last 5 seconds. Sample CPU every second and take the maximum across three intervals in one process. The first pre-change attempt in pair 3 failed to find both accessibility buttons initially. The whole pair was discarded and restarted. Three valid pairs follow.

| Before the changes / After the changes | Pair 1 | Pair 2 | Pair 3 |
| --- | ---: | ---: | ---: |
| Initial Standstill MB | 48.51 / 48.48 | 48.68 / 49.10 | 46.73 / 46.11 |
| Maximum increment in MB | 4.18 / 3.74 | 4.24 / 4.13 | 3.21 / 3.14 |
| Process peak CPU % | 25.36 / 26.03 | 26.89 / 23.37 | 19.44 / 19.55 |

The terminal ran the same copy of perf_score_terminal six times, with 23 runs per cycle, and the first 3 runs were excluded. Claude and GLM used the corresponding Adapters.tsx files from their respective work areas, along with local proxies, to test each new thread. They also had 13 attempts at continuing the conversation and 10 attempts to cancel it; the first 3 attempts at continuing the conversation were excluded. None of the three pairs experienced any failures or unexpected CLI starts. The unit is measured in milliseconds.

| Resume the conversation or terminal | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum |
| --- | ---: | ---: | ---: | ---: |
| PTY and similar products | 14.01（13.87–14.13） | 14.17（13.60–14.26） | 22.20 / 19.51 | 22.92 / 22.43 |
| Claude | 28.83（27.72–30.27） | 27.33（27.08–29.26） | 29.75 / 28.52 | 33.97 / 31.00 |
| GLM | 26.85（26.01–27.01） | 27.13（26.88–28.27） | 28.76 / 29.45 | 41.73 / 29.99 |

Compared to the earlier fixed baseline, there are additional rolling frames, switching frames, and GLM long-tailed alerts. The p95 values of the current rolling frames and switching frames account for 0.19 and 0.77 of the budget per frame, respectively. All three items still rank as A. The above comparative experiment is aimed at this round of changes, and no re-measurement of the fixed baseline has been conducted. The existing evidence is insufficient to attribute the changes since the fixed baseline to any single modification.
