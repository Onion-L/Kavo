# Kavo performance score · A · 92.85 / 100

2026-12-30T05:32:38.812Z · 7becbc0ba1600122b2cb4296ab689ba5ad855f3f · Apple M5 · 32 GiB · macOS 27.0 · 120 Hz · nsh 0.11.1 (9b9260c) · rustc 1.100.1 (20ddd0171 2026-11-25) · Bun 1.3.11.

The fixed baseline is 7becbc0ba1600122b2cb4296ab689ba5ad855f3f. The actual CLI only detects offline protocol initialization and memory, and is presented separately. The total score comes from Kavo and the local protocol test double.

Run the full test with `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score` on macOS. Add `--rolling <previous-snapshot>` to the command, and compare the results with the previous one. Use `bun run perf:score --show` to view the fixed baseline.

Items A to E are scored 100, 85, 75, 65, and 50 points respectively. The weights within each dimension are equal, while the weights between dimensions are weighted. A score of 90, 80, 70, and 60 points corresponds to A, B, C, and D respectively. The remaining scores correspond to E.

The relative returns are categorized based on the reduction ratio. A, B, and C represent reductions of at least 50%, 25%, and 10% respectively. A degradation of 10% is classified as E, while the remaining categories are classified as D. No returns are considered for the zero base.

This is the first measurement of the baseline, and there is no relative benefit yet. The [original snapshot](../../perf/baseline-7becbc0.json) retains the three-round statistics and backend detection records. The [testing rules](../../perf/EVALUATION.md) explain the scoring criteria and conditions for retesting.

A total of 792 functions passed, 7 functions skipped. 232 Rust tests were conducted separately, with 7 tests ignored. Performance tests were run independently. A total of 576 adapter requests were checked, including 240 cancellations. No unexpected CLI startup was observed. The Grok SDK failed to initialize in all three attempts due to the isolation environment not being logged in.

During the first round of sampling, there were additional compilation tasks running. The table below lists the operations without a window and the independent retesting after the compilation, with the unit being milliseconds. The supplementary testing followed the same pattern as the initial warm-up phase: 3 tests per item, with 20 tests retained. These tests were not included in the scoring process.

| P95 | First round | Second round | Third round | Independent Re-testing |
| --- | ---: | ---: | ---: | ---: |
| Input | 13.32 | 0.79 | 0.79 | 0.74 |
| Scroll down | 99.84 | 5.45 | 5.80 | 5.51 |
| Switch after search | 25.64 | 8.52 | 8.82 | 8.15 |
| Open 101 conversations | 92.51 | 43.06 | 45.49 | 41.05 |
| Save 200 conversations completely | 28.82 | 11.46 | 13.42 | 11.27 |

## Overall assessment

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
| CPU and energy | 5% | 83.33 | B | Idle interrupt wakeups E |

## Kavo execution with local test doubles

Each round, the process is restarted 1 time, resumes the conversation 13 times, removes the first 3 times, and stops 10 times. The median of the corresponding percentile values for each round is shown in the table, with the unit being milliseconds. The stop occurs from the request cancellation to the completion of saving the interruption result.

| Adapter | Connection p50 | First reply text p50 | Resumption p50 | Resumption p95 | Stop p95 | Score | Grade |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex | 7.12 A | 65.81 A | 1.80 A | 2.52 A | 0.72 A | 100.00 | A |
| opencode | 32.35 A | 33.92 A | 2.01 A | 2.29 A | 3.44 A | 100.00 | A |
| claude | 27.48 A | 27.94 A | 26.87 A | 28.20 A | 2.85 A | 100.00 | A |
| glm | 26.93 A | 27.36 A | 25.50 A | 26.21 A | 2.73 A | 100.00 | A |
| kimi | 26.47 A | 26.91 A | 25.63 A | 27.05 A | 2.66 A | 100.00 | A |
| antigravity | 26.35 A | 26.75 A | 25.49 A | 26.67 A | 2.63 A | 100.00 | A |
| grok | 27.76 A | 28.18 A | 25.71 A | 26.17 A | 2.89 A | 100.00 | A |
| pi | 25.76 A | 26.18 A | 25.56 A | 26.57 A | 2.75 A | 100.00 | A |

## Real backends

Use a separate temporary root directory and disable the external network. OpenCode allows local loopback communication, and does not send model requests. When the versions are inconsistent or unknown, the relative benefits of this end are omitted. A new process is started with each round, and the count continues until the initialization response is received. The Pi count continues until the first state is returned. The memory is the sum of the physical memory occupied by the process tree. A rating is only given after three successful attempts. The number of times it is necessary to terminate after the input is closed for 2 seconds is forced to be recycled.

The maximum duration for handshake A to D is 500/800/1200/2000 milliseconds. The maximum memory usage within 10 seconds is 100/200/400/800 MB.

| Backend | Version | Ready / 3 | Median handshake (ms) | At 1 second (MB) | At 10 seconds (MB) | Forced cleanup | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex | 0.180.0 | 3 | 255.06 A | 17.70 | 17.94 A | 0 | — |
| opencode | 1.19.6 | 3 | 462.77 A | 224.33 | 223.18 C | 0 | — |
| claude | 2.1.358 | 3 | 235.02 A | 34.75 | 33.87 A | 0 | — |
| glm | 1.21.1 | 3 | 160.92 A | 59.74 | 59.74 A | 0 | — |
| kimi | 0.43.1 | 3 | 754.37 B | 437.27 | 433.27 D | 0 | — |
| antigravity | 1.6.5 | 3 | 267.13 A | 86.12 | 86.12 A | 0 | — |
| grok | 1.7.0 | 0 | N/A | N/A | N/A | 0 | auth |
| pi | 1.1.0 | 3 | 197.32 A | 89.46 | 89.45 A | 0 | — |
| grokCli | 1.0.122 | 3 | 429.73 A | 34.77 | 35.41 A | 0 | — |

The default SDK bridge of Grok is documented separately from the native grokCli. “auth” indicates that authentication is required; “exit” indicates early exit; “missing” indicates that it has not been installed; “invalid” indicates that the protocol does not match; “timeout” indicates a timeout; and “rejected” indicates that the request was rejected.

## Sustained native window load

After the initial pause, each cycle of 50 transitions is followed by a 60-second wait, and the subsequent three cycles each last for 30 seconds. The growth item is determined by the maximum non-negative difference relative to the initial pause, and this value is used to cover the observation window for this cycle.

| Total switches | Idle (MB) | JS heap (MB) | Nodes | Idle CPU % | Highest frame p95 during switching (ms) | Median scrolling FPS | Highest frame p95 while scrolling (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 63.5 | 5.4 | 438 | 1 | — | — | — |
| 50 | 67.4 | 5.5 | 469 | 1 | 3.19 | 83 | 1.75 |
| 100 | 54.2 | 5.5 | 469 | 1 | 2.95 | 84 | 2.59 |
| 150 | 54.6 | 5.5 | 469 | 2 | 2.85 | 81 | 1.72 |

## Score breakdown

Native opening, input, search, and click operations include automated driving and status confirmation. These operations should not be used as blocking time for the main thread. Streaming updates are tested in a windowless environment, and screen display time is not included.

Ranges across three runs refer to each run's scoring metric. A single reading per run contributes only to the three-run median. Physical display time and whole-machine power were unmeasured. CPU and interrupt wakeups indicate load.

### App startup

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native window opening to session ready | p50 ms | 1503.00 | 1490.63–1997.21 | 1 | 1997.21 | D | 500 / 800 / 1200 / 2000 |
| Open an empty workspace | p95 ms | 19.42 | 17.99–36.39 | 20 | 37.58 | B | 10 / 20 / 50 / 100 |
| Open a workspace with 101 sessions | p95 ms | 45.49 | 43.06–92.51 | 20 | 102.42 | B | 30 / 60 / 100 / 200 |

### UI responsiveness

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native input | p95 ms | 192.49 | 189.44–218.32 | 10 | 218.32 | C | 50 / 100 / 200 / 500 |
| Open search in native window | p95 ms | 224.42 | 224.20–292.90 | 10 | 292.90 | D | 50 / 100 / 200 / 500 |
| Type one character in a long session | p95 ms | 0.79 | 0.79–13.32 | 20 | 40.28 | A | 8.34 / 16.67 / 33.34 / 50 |
| Open search with ⌘K | p95 ms | 3.94 | 3.50–18.22 | 20 | 29.86 | A | 8.34 / 16.67 / 33.34 / 50 |
| Scroll up 480 points in a long session | p95 ms | 5.80 | 5.45–99.84 | 20 | 103.78 | A | 8.34 / 16.67 / 33.34 / 50 |
| Median scrolling frame p95 / frame budget | × | 0.15 | 0.14–0.17 | — | — | A | 1 / 1.5 / 2 / 3 |
| Highest switching frame p95 / frame budget | × | 0.35 | 0.34–0.38 | — | — | A | 1 / 1.5 / 2 / 3 |

### Session management

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create standalone session | p95 ms | 0.70 | 0.45–0.93 | 8 | 0.93 | A | 50 / 100 / 200 / 500 |
| Click to switch in native window | p95 ms | 478.54 | 464.80–479.29 | 50 | 480.64 | D | 50 / 100 / 200 / 500 |
| Paste a keyword to filter down to 1 session | p95 ms | 3.61 | 3.61–10.09 | 20 | 28.06 | A | 8.34 / 16.67 / 33.34 / 50 |
| Press Enter to switch to a session with 200 messages | p95 ms | 8.82 | 8.52–25.64 | 20 | 38.95 | A | 15 / 30 / 60 / 100 |
| Save only the selection among 200 sessions | p95 ms | 0.45 | 0.44–1.19 | 20 | 1.51 | A | 5 / 10 / 25 / 50 |

### Execution path

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| codex first send to connection | p50 ms | 7.12 | 5.79–7.74 | 1 | 7.74 | A | 100 / 200 / 400 / 800 |
| codex first send to reply text | p50 ms | 65.81 | 64.70–77.55 | 1 | 77.55 | A | 150 / 250 / 500 / 1000 |
| codex resuming original thread to reply text | p50 ms | 1.80 | 1.63–2.31 | 10 | 3.11 | A | 50 / 100 / 200 / 500 |
| codex tail latency to reply text on resumption | p95 ms | 2.52 | 2.15–3.11 | 10 | 3.11 | A | 100 / 200 / 350 / 600 |
| codex cancellation to confirmed save | p95 ms | 0.72 | 0.68–1.23 | 10 | 1.23 | A | 50 / 100 / 200 / 500 |
| opencode first send to connection | p50 ms | 32.35 | 30.19–32.76 | 1 | 32.76 | A | 100 / 200 / 400 / 800 |
| opencode first send to reply text | p50 ms | 33.92 | 31.46–34.03 | 1 | 34.03 | A | 150 / 250 / 500 / 1000 |
| opencode resuming original thread to reply text | p50 ms | 2.01 | 1.88–2.33 | 10 | 2.88 | A | 50 / 100 / 200 / 500 |
| opencode tail latency to reply text on resumption | p95 ms | 2.29 | 2.00–2.88 | 10 | 2.88 | A | 100 / 200 / 350 / 600 |
| opencode cancellation to confirmed save | p95 ms | 3.44 | 2.87–6.01 | 10 | 6.01 | A | 50 / 100 / 200 / 500 |
| claude first send to connection | p50 ms | 27.48 | 25.44–29.45 | 1 | 29.45 | A | 100 / 200 / 400 / 800 |
| claude first send to reply text | p50 ms | 27.94 | 25.93–30.04 | 1 | 30.04 | A | 150 / 250 / 500 / 1000 |
| claude resuming original thread to reply text | p50 ms | 26.87 | 26.17–28.32 | 10 | 30.37 | A | 50 / 100 / 200 / 500 |
| claude tail latency to reply text on resumption | p95 ms | 28.20 | 26.60–30.37 | 10 | 30.37 | A | 100 / 200 / 350 / 600 |
| claude cancellation to confirmed save | p95 ms | 2.85 | 2.80–3.04 | 10 | 3.04 | A | 50 / 100 / 200 / 500 |
| glm first send to connection | p50 ms | 26.93 | 26.84–30.18 | 1 | 30.18 | A | 100 / 200 / 400 / 800 |
| glm first send to reply text | p50 ms | 27.36 | 27.18–30.65 | 1 | 30.65 | A | 150 / 250 / 500 / 1000 |
| glm resuming original thread to reply text | p50 ms | 25.50 | 25.31–29.65 | 10 | 30.76 | A | 50 / 100 / 200 / 500 |
| glm tail latency to reply text on resumption | p95 ms | 26.21 | 25.93–30.76 | 10 | 30.76 | A | 100 / 200 / 350 / 600 |
| glm cancellation to confirmed save | p95 ms | 2.73 | 2.53–3.98 | 10 | 3.98 | A | 50 / 100 / 200 / 500 |
| kimi first send to connection | p50 ms | 26.47 | 25.51–29.61 | 1 | 29.61 | A | 100 / 200 / 400 / 800 |
| kimi first send to reply text | p50 ms | 26.91 | 25.95–30.05 | 1 | 30.05 | A | 150 / 250 / 500 / 1000 |
| kimi resuming original thread to reply text | p50 ms | 25.63 | 25.37–27.74 | 10 | 30.03 | A | 50 / 100 / 200 / 500 |
| kimi tail latency to reply text on resumption | p95 ms | 27.05 | 25.76–30.03 | 10 | 30.03 | A | 100 / 200 / 350 / 600 |
| kimi cancellation to confirmed save | p95 ms | 2.66 | 2.57–2.87 | 10 | 2.87 | A | 50 / 100 / 200 / 500 |
| antigravity first send to connection | p50 ms | 26.35 | 25.80–29.30 | 1 | 29.30 | A | 100 / 200 / 400 / 800 |
| antigravity first send to reply text | p50 ms | 26.75 | 26.26–29.85 | 1 | 29.85 | A | 150 / 250 / 500 / 1000 |
| antigravity resuming original thread to reply text | p50 ms | 25.49 | 25.04–28.45 | 10 | 32.33 | A | 50 / 100 / 200 / 500 |
| antigravity tail latency to reply text on resumption | p95 ms | 26.67 | 26.29–32.33 | 10 | 32.33 | A | 100 / 200 / 350 / 600 |
| antigravity cancellation to confirmed save | p95 ms | 2.63 | 2.31–3.19 | 10 | 3.19 | A | 50 / 100 / 200 / 500 |
| grok first send to connection | p50 ms | 27.76 | 26.05–33.83 | 1 | 33.83 | A | 100 / 200 / 400 / 800 |
| grok first send to reply text | p50 ms | 28.18 | 26.48–34.38 | 1 | 34.38 | A | 150 / 250 / 500 / 1000 |
| grok resuming original thread to reply text | p50 ms | 25.71 | 24.91–28.25 | 10 | 30.61 | A | 50 / 100 / 200 / 500 |
| grok tail latency to reply text on resumption | p95 ms | 26.17 | 25.42–30.61 | 10 | 30.61 | A | 100 / 200 / 350 / 600 |
| grok cancellation to confirmed save | p95 ms | 2.89 | 2.71–2.96 | 10 | 2.96 | A | 50 / 100 / 200 / 500 |
| pi first send to connection | p50 ms | 25.76 | 25.23–30.71 | 1 | 30.71 | A | 100 / 200 / 400 / 800 |
| pi first send to reply text | p50 ms | 26.18 | 25.65–31.27 | 1 | 31.27 | A | 150 / 250 / 500 / 1000 |
| pi resuming original thread to reply text | p50 ms | 25.56 | 25.43–27.98 | 10 | 29.04 | A | 50 / 100 / 200 / 500 |
| pi tail latency to reply text on resumption | p95 ms | 26.57 | 25.82–29.04 | 10 | 29.04 | A | 100 / 200 / 350 / 600 |
| pi cancellation to confirmed save | p95 ms | 2.75 | 2.72–4.87 | 10 | 4.87 | A | 50 / 100 / 200 / 500 |

### Streaming rendering

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Markdown update | p95 ms | 1.21 | 1.12–1.26 | 20 | 1.26 | A | 8.34 / 16.67 / 33.34 / 50 |
| Update 100-line code block | p95 ms | 1.06 | 1.05–1.51 | 20 | 1.52 | A | 8.34 / 16.67 / 33.34 / 50 |
| Long text update | p95 ms | 2.37 | 2.18–2.49 | 20 | 2.96 | A | 16.67 / 33.34 / 50 / 100 |
| 410 lines of tool output | p95 ms | 2.56 | 2.53–9.20 | 20 | 13.98 | A | 8.34 / 16.67 / 33.34 / 50 |

### Persistence

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Load 1 session | p95 ms | 0.21 | 0.18–0.50 | 20 | 0.72 | A | 5 / 10 / 25 / 50 |
| Edit a draft and fully save 1 session | p95 ms | 0.46 | 0.44–1.22 | 20 | 1.27 | A | 5 / 10 / 25 / 50 |
| Update draft text only, 1 session | p95 ms | 0.55 | 0.50–2.14 | 20 | 5.73 | A | 5 / 10 / 25 / 50 |
| Update draft text only, 200 sessions | p95 ms | 0.71 | 0.60–1.83 | 20 | 4.11 | A | 5 / 10 / 25 / 50 |
| Load 200 sessions | p95 ms | 6.12 | 5.82–13.62 | 20 | 17.58 | A | 15 / 30 / 60 / 120 |
| Edit one draft and fully save 200 sessions | p95 ms | 13.42 | 11.46–28.82 | 20 | 29.50 | A | 20 / 40 / 80 / 160 |
| Commit text when draft timer fires | p95 ms | 0.05 | 0.05–6.13 | 20 | 9.12 | A | 5 / 10 / 25 / 50 |
| Back up, rehearse migration, and upgrade a 200-session database | p95 ms | 46.38 | 44.75–98.70 | 20 | 113.88 | A | 150 / 300 / 600 / 1200 |

### Memory usage

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Idle native host footprint | MB | 60.64 | 57.79–63.52 | — | — | C | 30 / 50 / 80 / 150 |
| Peak during switching and subsequent idle time | MB | 67.80 | 54.90–67.90 | — | — | A | 80 / 120 / 180 / 300 |
| JS heap at end of idle period | MB | 5.50 | 5.50–5.50 | — | — | B | 4 / 8 / 16 / 32 |

### Long-term stability

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Maximum memory growth from initial idle | MB | 3.90 | 3.90–3.90 | — | — | A | 5 / 10 / 20 / 40 |
| Maximum idle JS heap growth | MB | 0.10 | 0.10–0.10 | — | — | A | 0.5 / 1 / 2 / 5 |
| Maximum idle node growth | Count | 31.00 | 31.00–31.00 | — | — | C | 5 / 20 / 50 / 100 |

### Workspace operations

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| List 200 files | p95 ms | 2.81 | 2.29–5.86 | 20 | 8.82 | A | 10 / 20 / 50 / 100 |
| Single-file Git diff | p95 ms | 32.38 | 26.42–112.80 | 20 | 145.93 | A | 50 / 100 / 200 / 500 |
| Local PTY to prompt | p95 ms | 16.21 | 16.04–53.02 | 20 | 56.82 | A | 25 / 50 / 100 / 200 |
| Create a separate Git worktree | p95 ms | 83.77 | 63.28–263.71 | 20 | 323.96 | A | 150 / 300 / 600 / 1200 |

### CPU and energy

| Metric | Measure | Median | Range over three runs | Samples per run | Worst sample | Grade | A / B / C / D upper limits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CPU at end of idle period | % | 1.00 | 1.00–2.00 | — | — | A | 1 / 3 / 5 / 10 |
| Peak CPU during switching and subsequent idle time | % | 5.00 | 5.00–5.00 | — | — | A | 50 / 100 / 150 / 200 |
| Idle interrupt wakeups | Per second | 305.41 | 280.12–305.82 | — | — | E | 10 / 30 / 60 / 120 |
