# Kavo startup, idle resources, and full project retest

The final version is based on the [complete score of 7becbc0](KAVO-7becbc0.md). The previous version is 9868c02. The application code remains the same as the baseline. The final changes include the restoration of session recovery and preference settings, reuse of the unchanged theme palette, and rendering of sessions grouped by lines exceeding 32.

## Before and after scores against the fixed baseline

Total score: 92.85 A → 92.60 A. The scores for idle wake-up, native startup, and idle memory do not meet the A grade criteria. The grade for CPU and energy consumption has dropped from B to C, while the score difference is due to the idle CPU.

| Dimension | Fixed baseline | Final actual measurements |
| --- | ---: | ---: |
| App startup | 78.33 C | 78.33 C |
| UI responsiveness | 91.43 A | 91.43 A |
| Session management | 93.00 A | 93.00 A |
| Execution path | 100.00 A | 100.00 A |
| Streaming rendering | 100.00 A | 100.00 A |
| Persistence | 100.00 A | 100.00 A |
| Memory usage | 86.67 B | 86.67 B |
| Long-term stability | 91.67 A | 91.67 A |
| Workspace operations | 100.00 A | 100.00 A |
| CPU and energy | 83.33 B | 78.33 C |

| Metric | Baseline | Final/End | Relative return |
| --- | ---: | ---: | ---: |
| The native window opens until the session is ready (p50 ms) | 1503.00 D | 1527.36 D | -1.62% D |
| Open an empty workspace (p95 ms) | 19.42 B | 17.60 B | 9.37% D |
| Open 101 conversations in the workspace (p95 ms) | 45.49 B | 37.25 B | 18.10% C |
| Native Host Idle Physical Occupancy (MB) | 60.64 C | 61.92 C | -2.11% D |
| Idle interrupt wake-up (seconds/s) | 305.41 E | 303.11 E | 0.75% D |
| Switching period and subsequent peak values (MB) | 67.80 A | 55.50 A | 18.14% C |
| Standby End CPU (%) | 1.00 A | 3.00 B | -200.00% E |
| Switch to highest frame p95 / Single-frame budget (times) | 0.35 A | 0.95 A | -167.12% E |
| Switching period and subsequent peak CPU (%) | 5.00 A | 13.00 A | -160.00% E |

## Test environment and packaged build

The complete score retains the automated driving mechanism and the hidden frame monitor of NSH. The native startup waits for the end message and the input box at the end of a long conversation. When the macOS frame monitor is enabled in NSH 0.11.1, the clock will not pause to display unless there is a rendering task. Using a single-line text window for comparison, the time taken to open and complete two status confirmations is 434.85 milliseconds. After staying idle for 5 seconds, there were 219.85 interruptions per second, occupying 22.40 MB of memory. The single comparison is only for identification purposes and cannot be deducted from the application score.

The packaged version uses the same long and short conversations, isolated directories, and authorized macOS accessibility trees. The timing starts from the creation of the new process until the input box becomes available, followed by confirmation of the two session buttons. After waiting for 10 seconds, continuous sampling is performed for 5 seconds each, recording the median physical occupancy, process peak values, and interruptions per second. After warmup each version once, the two versions are launched alternately with the same local signature application three times each, in the order of front-back, back-front, and front-back. The system file cache has not been cleared. Individual detections are not included in the total score.

| Version | Launch MS | Idle (MB) | Peak process footprint (MB) | Wakeups/s |
| --- | ---: | ---: | ---: | ---: |
| Previous version: 1 | 245.10 | 53.51 | 56.44 | 0.40 |
| Change the previous 2 | 264.92 | 53.30 | 56.26 | 0.40 |
| Change the previous 3 | 246.66 | 52.84 | 55.81 | 0.40 |
| Median before | 246.66 | 53.30 | 56.26 | 0.40 |
| After the changes, it becomes 1 | 254.37 | 53.40 | 56.36 | 0.40 |
| After the changes, it becomes 2. | 231.29 | 52.91 | 55.82 | 0.40 |
| After the changes, 3 | 242.44 | 52.53 | 55.48 | 0.40 |
| Median after | 242.44 | 52.91 | 55.82 | 0.40 |
| Independent Review 1 | 570.93 | 52.59 | 56.03 | 0.20 |
| Independent Review 2 | 250.50 | 52.68 | 55.64 | 0.40 |
| Independent Review 3 | 267.14 | 53.07 | 56.03 | 0.40 |

The median time for the packaging version’s startup and waking-up processes already meets the requirements of 500 ms and 10 occurrences per second. The free memory remains above 30 MB. The startup time for the three processes overlaps, so it’s not possible to confirm whether the startup process is indeed faster.

For independent review, use `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:memory startup`. Repackage the result once, and start three processes in sequence. The first startup took 570.93 ms, while the other two startups were completed within 270 ms. The system issued a sandbox extension warning for the temporary application path. Input field and session verification were completed in all three cases. The accessibility check cannot replace actual typing or physical screen display timing.

## Alternating retests

The fixed native host loads the previous and subsequent interfaces within the same windowless test process. Each version is executed 23 times; the first 3 executions are excluded, and the order of the second round is reversed. The table below shows the P95 values for each round, in milliseconds.

| Operation | Three runs before | Three runs after | Median before | Median after |
| --- | --- | --- | ---: | ---: |
| Empty workspace | 18.45 / 18.70 / 18.33 | 17.23 / 17.27 / 17.28 | 18.45 | 17.27 |
| 101 conversations | 43.45 / 43.30 / 43.07 | 33.93 / 35.02 / 34.74 | 43.30 | 34.74 |
| Input | 0.90 / 0.84 / 0.86 | 0.55 / 0.58 / 0.68 | 0.86 | 0.58 |
| Scrolling | 5.79 / 5.63 / 5.64 | 4.05 / 4.08 / 4.13 | 5.64 | 4.08 |
| Searching | 3.62 / 3.55 / 3.62 | 3.02 / 3.09 / 3.10 | 3.62 | 3.09 |
| Switch after search | 8.51 / 8.60 / 8.66 | 6.41 / 6.54 / 6.42 | 8.60 | 6.42 |

Additionally, compare the three independent windowing operations on the two versions of the interface. Each operation involves a 15-second pause, followed by 50 switching cycles, followed by another 15-second pause, and then a 30-second scrolling period. The same set of frame monitoring and process sampling is used; the scrolling statistics skip the first three sampling points. The short test is used to identify fluctuations, and it is not included in the score for the 150 consecutive switching operations.

| Native window | Three runs before | Three runs after | Median before | Median after |
| --- | --- | --- | ---: | ---: |
| Ready | 577.33 / 568.24 / 557.06 | 551.74 / 565.04 / 573.85 | 568.24 | 565.04 |
| Idle (MB) | 61.92 / 62.36 / 62.59 | 60.46 / 60.70 / 62.47 | 62.36 | 60.70 |
| Wakeups/s | 302.63 / 301.06 / 282.85 | 303.39 / 302.91 / 303.06 | 301.06 | 303.06 |
| Highest frame p95 during switching (ms) | 8.01 / 8.51 / 6.79 | 7.79 / 8.24 / 6.61 | 8.01 | 7.79 |
| Scrolling Frame P95 Mid-Segment ms | 1.27 / 1.46 / 1.43 | 1.31 / 1.46 / 1.45 | 1.43 | 1.45 |
| Idle CPU % | 2.00 / 2.00 / 2.00 | 2.00 / 2.00 / 2.00 | 2.00 | 2.00 |
| Peak CPU % | 13.00 / 14.00 / 13.00 | 14.00 / 14.00 / 14.00 | 13.00 | 14.00 |
| Click to switch to P95 ms | 252.04 / 252.72 / 265.92 | 267.77 / 252.11 / 252.16 | 252.72 | 252.16 |

The fixed scoring triggered four alerts: scrolling frames, frame switching, CPU idling, and peak CPU. In the three groups of alternating tests, none of the four criteria for degradation as defined in the [Evaluation Rules](../../perf/EVALUATION.md) were met. The peak CPU value increased by 1 percentage point, and the median P95 value for scrolling frames increased by 0.02 ms. The sample order, idling duration, and monitoring options in the short test and fixed scoring samples differ, so it cannot be guaranteed that there will be no impact under all loads.

## Verification and limitations

794 features passed, 7 features skipped. 232 independent Rust tests passed, 7 tests ignored. Added tests for coverage-related settings; no recompilation for theme changes, long lists, or draft and menu operations. The initial queue test failed during the connection phase; no changes were made to the assertions. Additional tests were rerun twice, and subsequent checks were passed. The Rust format check report for the entire database showed no differences in file formats; no reformatting was performed on unrelated files. Another evaluation was aborted in the third round due to insufficient disk space. After cleaning up the worktree’s compilation cache, the process was reexecuted, and no historical samples were concatenated.

The code has been tested to request the release of idle pages from the macOS allocator after startup. Two sets of tests were conducted, with idle usage amounts of 52.18 → 52.30 MB and 52.63 → 52.46 MB. No significant improvement was observed, so this method has been removed. Below is the final code with all the automated scoreings completed.

## Full automated scoring · A · 92.60 / 100

2026-12-30T07:30:39.394Z · 9868c026bb88a4a7267b53e64bf3bf36e446ee82 (including workspace changes) · Apple M5 · 32 GiB · macOS 27.0 · 120 Hz · nsh 0.11.1 (9b9260c) · rustc 1.100.1 (20ddd0171 2026-11-25) · Bun 1.3.11.

The fixed baseline is 7becbc0ba1600122b2cb4296ab689ba5ad855f3f. The actual CLI only detects offline protocol initialization and memory, and is presented separately. The total score comes from Kavo and the local protocol test double.

Run the full test with `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score` on macOS. Add `--rolling <previous-snapshot>` to the command, and compare the results with the previous one. Use `bun run perf:score --show` to view the fixed baseline.

Items A to E are scored 100, 85, 75, 65, and 50 points respectively. The weights within each dimension are equal, while the weights between dimensions are weighted. A score of 90, 80, 70, and 60 points corresponds to A, B, C, and D respectively. The remaining scores correspond to E.

The relative returns are categorized based on the reduction ratio. A, B, and C represent reductions of at least 50%, 25%, and 10% respectively. A degradation of 10% is classified as E, while the remaining categories are classified as D. No returns are considered for the zero base.

The fixed reference comes from 7becbc0ba1600122b2cb4296ab689ba5ad855f3f, sampled at 2026-12-30T05:32:38.812Z. Positive values indicate lower time or resource usage.

Compared with the fixed control, if the following indicators show a continuous three-round decline and exceed the original fluctuation range, it is necessary to conduct alternate re-measurements for confirmation.

Median scrolling frame p95 / frame budget, highest switching frame p95 / frame budget, CPU near the end of idle time, and peak CPU during switching and subsequent idle time.

| Dimension | Weight | Score | Grade | Lowest-graded metric |
| --- | ---: | ---: | ---: | ---: |
| App startup | 10% | 78.33 | C | Native window opening to session ready D |
| UI responsiveness | 15% | 91.43 | A | Open search in native window D |
| Session management | 10% | 93.00 | A | Click to switch in native window D |
| Execution path | 15% | 100.00 | A | — |
| Streaming rendering | 10% | 100.00 | A | — |
| Persistence | 10% | 100.00 | A | — |
| Memory usage | 10% | 86.67 | B | Idle native host footprint C |
| Long-term stability | 10% | 91.67 | A | Maximum idle node growth C |
| Workspace operations | 5% | 100.00 | A | — |
| CPU and energy | 5% | 78.33 | C | Idle interrupt wakeups E |

## Kavo execution with local test doubles

Each round, the process is restarted 1 time, resumes the conversation 13 times, removes the first 3 times, and stops 10 times. The median of the corresponding percentile values for each round is shown in the table, with the unit being milliseconds. The stop occurs from the request cancellation to the completion of saving the interruption result.

| Adapter | Connection p50 | First reply text p50 | Resumption p50 | Resumption p95 | Stop p95 | Score | Grade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex | 6.96 A | 62.90 A | 1.78 A | 2.42 A | 0.84 A | 100.00 | A |
| opencode | 31.53 A | 32.87 A | 1.95 A | 2.12 A | 3.33 A | 100.00 | A |
| claude | 27.85 A | 28.34 A | 27.07 A | 28.10 A | 2.95 A | 100.00 | A |
| glm | 27.59 A | 28.07 A | 25.95 A | 27.70 A | 2.59 A | 100.00 | A |
| kimi | 26.62 A | 27.05 A | 27.41 A | 28.70 A | 2.96 A | 100.00 | A |
| antigravity | 27.60 A | 28.14 A | 26.18 A | 27.26 A | 2.85 A | 100.00 | A |
| grok | 27.25 A | 27.70 A | 26.31 A | 27.82 A | 2.76 A | 100.00 | A |
| pi | 25.65 A | 26.12 A | 26.43 A | 27.03 A | 3.09 A | 100.00 | A |

## Real backends

Use a separate temporary root directory and disable the external network. OpenCode allows local loopback communication, and does not send model requests. When the versions are inconsistent or unknown, the relative benefits of this end are omitted. A new process is started with each round, and the count continues until the initialization response is received. The Pi count continues until the first state is returned. The memory is the sum of the physical memory occupied by the process tree. A rating is only given after three successful attempts. The number of times it is necessary to terminate after the input is closed for 2 seconds is forced to be recycled.

The maximum duration for handshake A to D is 500/800/1200/2000 milliseconds. The maximum memory usage within 10 seconds is 100/200/400/800 MB.

| Backend | Version | Ready / 3 | Median handshake (ms) | At 1 second (MB) | At 10 seconds (MB) | Forced cleanup | Errors | Fixed handshake revenue | Fixed Memory Revenue |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex | 0.180.0 | 3 | 183.55 A | 17.68 | 17.94 A | 0 | — | 28.04% B | 0.00% D |
| opencode | 1.19.6 | 3 | 467.77 A | 224.94 | 223.56 C | 0 | — | -1.08% D | -0.17% D |
| claude | 2.1.358 | 3 | 233.97 A | 34.92 | 33.92 A | 0 | — | 0.45% D | -0.15% D |
| glm | 1.21.1 | 3 | 151.78 A | 60.17 | 60.17 A | 0 | — | 5.68% D | -0.71% D |
| kimi | 0.43.1 | 3 | 766.85 B | 446.87 | 446.82 D | 0 | — | -1.65% D | -3.13% D |
| antigravity | 1.6.5 | 3 | 258.01 A | 86.59 | 86.59 A | 0 | — | 3.41% D | -0.55% D |
| grok | 1.7.0 | 0 | N/A | N/A | N/A | 0 | auth | — | — |
| pi | 1.1.0 | 3 | 180.30 A | 89.50 | 89.48 A | 0 | — | 8.63% D | -0.04% D |
| grokCli | 1.0.122 | 3 | 373.17 A | 34.64 | 35.29 A | 0 | — | 13.16% C | 0.32% D |

The default SDK bridge of Grok is documented separately from the native grokCli. “auth” indicates that authentication is required; “exit” indicates early exit; “missing” indicates that it has not been installed; “invalid” indicates that the protocol does not match; “timeout” indicates a timeout; and “rejected” indicates that the request was rejected.

## Sustained native window load

After the initial pause, each cycle of 50 transitions is followed by a 60-second wait, and the subsequent three cycles each last for 30 seconds. The growth item is determined by the maximum non-negative difference relative to the initial pause, and this value is used to cover the observation window for this cycle.

| Total switches | Idle (MB) | JS heap (MB) | Nodes | Idle CPU % | Highest frame p95 during switching (ms) | Median scrolling FPS | Highest frame p95 while scrolling (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 61.5 | 5.4 | 438 | 2 | — | — | — |
| 50 | 61.7 | 5.5 | 469 | 3 | 7.88 | 85 | 2.27 |
| 100 | 55 | 5.5 | 469 | 3 | 8.13 | 84 | 2.4 |
| 150 | 55.1 | 5.5 | 469 | 3 | 6.7 | 83 | 2.47 |

## Score breakdown

Native opening, input, search, and click operations include automated driving and status confirmation. These operations should not be used as blocking time for the main thread. Streaming updates are tested in a windowless environment, and screen display time is not included.

Ranges across three runs refer to each run's scoring metric. A single reading per run contributes only to the three-run median. Physical display time and whole-machine power were unmeasured. CPU and interrupt wakeups indicate load.

### App startup

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native window opening to session ready | p50 ms | 1527.36 | 1477.35–1530.13 | 1 | 1530.13 | D | 500 / 800 / 1200 / 2000 | -1.62% D |
| Open an empty workspace | p95 ms | 17.60 | 16.79–61.98 | 20 | 75.82 | B | 10 / 20 / 50 / 100 | 9.37% D |
| Open a workspace with 101 sessions | p95 ms | 37.25 | 33.51–92.48 | 20 | 111.99 | B | 30 / 60 / 100 / 200 | 18.10% C |

### UI responsiveness

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native input | p95 ms | 192.03 | 181.28–194.62 | 10 | 194.62 | C | 50 / 100 / 200 / 500 | 0.24% D |
| Open search in native window | p95 ms | 224.56 | 220.30–232.07 | 10 | 232.07 | D | 50 / 100 / 200 / 500 | -0.06% D |
| Type one character in a long session | p95 ms | 0.74 | 0.56–3.89 | 20 | 6.52 | A | 8.34 / 16.67 / 33.34 / 50 | 6.81% D |
| Open search with ⌘K | p95 ms | 3.14 | 2.93–18.12 | 20 | 92.78 | A | 8.34 / 16.67 / 33.34 / 50 | 20.36% C |
| Scroll up 480 points in a long session | p95 ms | 4.07 | 4.07–27.30 | 20 | 63.78 | A | 8.34 / 16.67 / 33.34 / 50 | 29.84% B |
| Median scrolling frame p95 / frame budget | × | 0.21 | 0.15–0.21 | — | — | A | 1 / 1.5 / 2 / 3 | -43.44% E |
| Highest switching frame p95 / frame budget | × | 0.95 | 0.80–0.98 | — | — | A | 1 / 1.5 / 2 / 3 | -167.12% E |

### Session management

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create standalone session | p95 ms | 0.48 | 0.47–2.05 | 8 | 2.05 | A | 50 / 100 / 200 / 500 | 31.95% B |
| Click to switch in native window | p95 ms | 479.77 | 475.83–489.03 | 50 | 494.00 | D | 50 / 100 / 200 / 500 | -0.26% D |
| Paste a keyword to filter down to 1 session | p95 ms | 3.54 | 3.31–7.82 | 20 | 8.24 | A | 8.34 / 16.67 / 33.34 / 50 | 2.02% D |
| Press Enter to switch to a session with 200 messages | p95 ms | 6.70 | 5.97–19.68 | 20 | 20.12 | A | 15 / 30 / 60 / 100 | 24.05% C |
| Save only the selection among 200 sessions | p95 ms | 0.48 | 0.41–0.58 | 20 | 0.60 | A | 5 / 10 / 25 / 50 | -6.81% D |

### Execution path

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex first send to connection | p50 ms | 6.96 | 5.69–11.64 | 1 | 11.64 | A | 100 / 200 / 400 / 800 | 2.29% D |
| codex first send to reply text | p50 ms | 62.90 | 62.14–99.57 | 1 | 99.57 | A | 150 / 250 / 500 / 1000 | 4.42% D |
| codex resuming original thread to reply text | p50 ms | 1.78 | 1.74–4.91 | 10 | 5.67 | A | 50 / 100 / 200 / 500 | 0.83% D |
| codex tail latency to reply text on resumption | p95 ms | 2.42 | 1.94–5.67 | 10 | 5.67 | A | 100 / 200 / 350 / 600 | 4.01% D |
| codex cancellation to confirmed save | p95 ms | 0.84 | 0.81–3.11 | 10 | 3.11 | A | 50 / 100 / 200 / 500 | -16.18% E |
| opencode first send to connection | p50 ms | 31.53 | 31.38–53.74 | 1 | 53.74 | A | 100 / 200 / 400 / 800 | 2.52% D |
| opencode first send to reply text | p50 ms | 32.87 | 32.72–56.61 | 1 | 56.61 | A | 150 / 250 / 500 / 1000 | 3.09% D |
| opencode resuming original thread to reply text | p50 ms | 1.95 | 1.92–4.61 | 10 | 6.17 | A | 50 / 100 / 200 / 500 | 2.93% D |
| opencode tail latency to reply text on resumption | p95 ms | 2.12 | 2.00–6.17 | 10 | 6.17 | A | 100 / 200 / 350 / 600 | 7.38% D |
| opencode cancellation to confirmed save | p95 ms | 3.33 | 3.04–6.48 | 10 | 6.48 | A | 50 / 100 / 200 / 500 | 3.20% D |
| claude first send to connection | p50 ms | 27.85 | 27.09–29.37 | 1 | 29.37 | A | 100 / 200 / 400 / 800 | -1.37% D |
| claude first send to reply text | p50 ms | 28.34 | 27.61–29.88 | 1 | 29.88 | A | 150 / 250 / 500 / 1000 | -1.40% D |
| claude resuming original thread to reply text | p50 ms | 27.07 | 26.98–29.74 | 10 | 30.05 | A | 50 / 100 / 200 / 500 | -0.77% D |
| claude tail latency to reply text on resumption | p95 ms | 28.10 | 28.02–30.05 | 10 | 30.05 | A | 100 / 200 / 350 / 600 | 0.35% D |
| claude cancellation to confirmed save | p95 ms | 2.95 | 2.62–12.06 | 10 | 12.06 | A | 50 / 100 / 200 / 500 | -3.55% D |
| glm first send to connection | p50 ms | 27.59 | 26.47–35.46 | 1 | 35.46 | A | 100 / 200 / 400 / 800 | -2.47% D |
| glm first send to reply text | p50 ms | 28.07 | 26.99–36.09 | 1 | 36.09 | A | 150 / 250 / 500 / 1000 | -2.59% D |
| glm resuming original thread to reply text | p50 ms | 25.95 | 25.31–26.19 | 10 | 35.91 | A | 50 / 100 / 200 / 500 | -1.75% D |
| glm tail latency to reply text on resumption | p95 ms | 27.70 | 26.39–35.91 | 10 | 35.91 | A | 100 / 200 / 350 / 600 | -5.67% D |
| glm cancellation to confirmed save | p95 ms | 2.59 | 2.57–2.91 | 10 | 2.91 | A | 50 / 100 / 200 / 500 | 4.95% D |
| kimi first send to connection | p50 ms | 26.62 | 26.58–28.24 | 1 | 28.24 | A | 100 / 200 / 400 / 800 | -0.58% D |
| kimi first send to reply text | p50 ms | 27.05 | 27.02–28.80 | 1 | 28.80 | A | 150 / 250 / 500 / 1000 | -0.51% D |
| kimi resuming original thread to reply text | p50 ms | 27.41 | 26.57–27.53 | 10 | 30.08 | A | 50 / 100 / 200 / 500 | -6.96% D |
| kimi tail latency to reply text on resumption | p95 ms | 28.70 | 27.21–30.08 | 10 | 30.08 | A | 100 / 200 / 350 / 600 | -6.11% D |
| kimi cancellation to confirmed save | p95 ms | 2.96 | 2.85–3.01 | 10 | 3.01 | A | 50 / 100 / 200 / 500 | -11.24% E |
| antigravity first send to connection | p50 ms | 27.60 | 26.17–27.68 | 1 | 27.68 | A | 100 / 200 / 400 / 800 | -4.74% D |
| antigravity first send to reply text | p50 ms | 28.14 | 26.65–28.18 | 1 | 28.18 | A | 150 / 250 / 500 / 1000 | -5.17% D |
| antigravity resuming original thread to reply text | p50 ms | 26.18 | 25.93–26.22 | 10 | 28.60 | A | 50 / 100 / 200 / 500 | -2.70% D |
| antigravity tail latency to reply text on resumption | p95 ms | 27.26 | 26.81–28.60 | 10 | 28.60 | A | 100 / 200 / 350 / 600 | -2.20% D |
| antigravity cancellation to confirmed save | p95 ms | 2.85 | 2.61–3.07 | 10 | 3.07 | A | 50 / 100 / 200 / 500 | -8.25% D |
| grok first send to connection | p50 ms | 27.25 | 25.71–27.81 | 1 | 27.81 | A | 100 / 200 / 400 / 800 | 1.83% D |
| grok first send to reply text | p50 ms | 27.70 | 26.18–28.23 | 1 | 28.23 | A | 150 / 250 / 500 / 1000 | 1.70% D |
| grok resuming original thread to reply text | p50 ms | 26.31 | 25.81–27.36 | 10 | 28.15 | A | 50 / 100 / 200 / 500 | -2.35% D |
| grok tail latency to reply text on resumption | p95 ms | 27.82 | 26.45–28.15 | 10 | 28.15 | A | 100 / 200 / 350 / 600 | -6.31% D |
| grok cancellation to confirmed save | p95 ms | 2.76 | 2.62–3.14 | 10 | 3.14 | A | 50 / 100 / 200 / 500 | 4.53% D |
| pi first send to connection | p50 ms | 25.65 | 25.63–27.25 | 1 | 27.25 | A | 100 / 200 / 400 / 800 | 0.42% D |
| pi first send to reply text | p50 ms | 26.12 | 26.09–27.67 | 1 | 27.67 | A | 150 / 250 / 500 / 1000 | 0.23% D |
| pi resuming original thread to reply text | p50 ms | 26.43 | 26.40–26.48 | 10 | 29.77 | A | 50 / 100 / 200 / 500 | -3.42% D |
| pi tail latency to reply text on resumption | p95 ms | 27.03 | 27.00–29.77 | 10 | 29.77 | A | 100 / 200 / 350 / 600 | -1.73% D |
| pi cancellation to confirmed save | p95 ms | 3.09 | 3.06–3.17 | 10 | 3.17 | A | 50 / 100 / 200 / 500 | -12.34% E |

### Streaming rendering

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Markdown update | p95 ms | 1.21 | 1.09–1.22 | 20 | 1.26 | A | 8.34 / 16.67 / 33.34 / 50 | -0.08% D |
| Update 100-line code block | p95 ms | 1.14 | 1.08–1.16 | 20 | 1.28 | A | 8.34 / 16.67 / 33.34 / 50 | -7.74% D |
| Long text update | p95 ms | 2.39 | 2.18–2.39 | 20 | 2.41 | A | 16.67 / 33.34 / 50 / 100 | -0.59% D |
| 410 lines of tool output | p95 ms | 2.62 | 2.54–9.45 | 20 | 24.47 | A | 8.34 / 16.67 / 33.34 / 50 | -2.03% D |

### Persistence

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Load 1 session | p95 ms | 0.17 | 0.17–0.19 | 20 | 0.21 | A | 5 / 10 / 25 / 50 | 17.81% C |
| Edit a draft and fully save 1 session | p95 ms | 0.47 | 0.42–0.50 | 20 | 0.54 | A | 5 / 10 / 25 / 50 | -2.18% D |
| Update draft text only, 1 session | p95 ms | 0.33 | 0.32–0.34 | 20 | 0.36 | A | 5 / 10 / 25 / 50 | 40.54% B |
| Update draft text only, 200 sessions | p95 ms | 0.62 | 0.60–0.79 | 20 | 0.90 | A | 5 / 10 / 25 / 50 | 12.35% C |
| Load 200 sessions | p95 ms | 5.86 | 5.72–6.08 | 20 | 6.09 | A | 15 / 30 / 60 / 120 | 4.29% D |
| Edit one draft and fully save 200 sessions | p95 ms | 11.94 | 11.64–13.69 | 20 | 14.41 | A | 20 / 40 / 80 / 160 | 11.01% C |
| Commit text when draft timer fires | p95 ms | 0.06 | 0.05–1.96 | 20 | 2.06 | A | 5 / 10 / 25 / 50 | -5.56% D |
| Back up, rehearse migration, and upgrade a 200-session database | p95 ms | 43.86 | 41.16–48.31 | 20 | 48.95 | A | 150 / 300 / 600 / 1200 | 5.45% D |

### Memory usage

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle native host footprint | MB | 61.92 | 61.51–63.41 | — | — | C | 30 / 50 / 80 / 150 | -2.11% D |
| Peak during switching and subsequent idle time | MB | 55.50 | 55.50–65.60 | — | — | A | 80 / 120 / 180 / 300 | 18.14% C |
| JS heap at end of idle period | MB | 5.50 | 5.50–5.50 | — | — | B | 4 / 8 / 16 / 32 | 0.00% D |

### Long-term stability

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Maximum memory growth from initial idle | MB | 0.20 | 0.20–0.20 | — | — | A | 5 / 10 / 20 / 40 | 94.87% A |
| Maximum idle JS heap growth | MB | 0.10 | 0.10–0.10 | — | — | A | 0.5 / 1 / 2 / 5 | 0.00% D |
| Maximum idle node growth | Count | 31.00 | 31.00–31.00 | — | — | C | 5 / 20 / 50 / 100 | 0.00% D |

### Workspace operations

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| List 200 files | p95 ms | 2.38 | 2.30–2.74 | 20 | 2.87 | A | 10 / 20 / 50 / 100 | 15.30% C |
| Single-file Git diff | p95 ms | 29.08 | 25.77–31.09 | 20 | 36.21 | A | 50 / 100 / 200 / 500 | 10.18% C |
| Local PTY to prompt | p95 ms | 15.70 | 15.51–18.82 | 20 | 19.01 | A | 25 / 50 / 100 / 200 | 3.13% D |
| Create a separate Git worktree | p95 ms | 71.96 | 62.35–75.37 | 20 | 77.74 | A | 150 / 300 / 600 / 1200 | 14.10% C |

### CPU and energy

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits | Gain vs. fixed baseline |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CPU at end of idle period | % | 3.00 | 3.00–3.00 | — | — | B | 1 / 3 / 5 / 10 | -200.00% E |
| Peak CPU during switching and subsequent idle time | % | 13.00 | 12.00–13.00 | — | — | A | 50 / 100 / 150 / 200 | -160.00% E |
| Idle interrupt wakeups | Per second | 303.11 | 302.95–305.33 | — | — | E | 10 / 30 / 60 / 120 | 0.75% D |
