# Full scores and retests of tool output, history search, and batch I/O

December 31, 2026 UTC. **Total score: 94.85/100, Grade A; the speed has not reached 100 times the original value.** Compared with the original score of 95.17 before optimization, the score has decreased by 0.32 points. Out of the 69 scoring items measured in milliseconds, 3 items saw a reduction of at least 10%, 19 items saw an increase of at least 10%, and the remaining 47 items showed a change of less than 10%. None of the items was reduced by more than one percent. The items contain different p50, p95 values, and overlapping time periods. Therefore, the scores cannot be added together, and the scores cannot be used as multiples of the speed.

When measuring the output of a 64 KiB tool individually, the time taken for status updates decreased from 135.834 ms to 0.884 ms when there were 1,024 additional executions. When there was one hit per batch in 10,000 sessions, the merge time decreased from 1,250.644 ms to 30.204 ms. Neither of these metrics is included in the scoring. For other details, please refer to [Automatic Saving and Storage](KAVO-4e72877-AUTOSAVE.md), [Sending, Switching, and Streaming Display](KAVO-4e72877-STREAM.md), and [Workbench and Change Review](KAVO-4e72877-WORKSPACE.md).

## Full scores

Run `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score` on the same machine. The final run used `--rolling target/ratings/2026-12-30T12-01-28.354Z/snapshot.json` against unchanged `4e72877b2`. The fixed baseline remained `7becbc0` with supplementary packaged measurements at the same revision. The original commit and two workspace snapshots were measured at 12-30 12:01:28, 12-31 00:53:09 and 02:16:14 UTC. The first unlocked run included earlier workspace optimizations. The final run added tool output, search, and SQLite query reuse. The original scorer weighted ten dimensions.

| Dimension | Weight | Fixed baseline | Original commit | First unlocked run | Final run |
| --- | ---: | ---: | ---: | ---: | ---: |
| App startup | 10% | 90.00 | 95.00 | 86.67 | 90.00 |
| UI responsiveness | 15% | 91.43 | 89.29 | 91.43 | 91.43 |
| Session management | 10% | 93.00 | 93.00 | 93.00 | 93.00 |
| Execution path | 15% | 100.00 | 100.00 | 100.00 | 100.00 |
| Streaming rendering | 10% | 100.00 | 100.00 | 100.00 | 100.00 |
| Persistence | 10% | 100.00 | 100.00 | 98.13 | 100.00 |
| Memory usage | 10% | 86.67 | 90.00 | 90.00 | 86.67 |
| Long-term stability | 10% | 91.67 | 91.67 | 91.67 | 91.67 |
| Workspace operations | 5% | 100.00 | 96.25 | 100.00 | 100.00 |
| CPU and energy | 5% | 100.00 | 100.00 | 100.00 | 100.00 |
| Weighted Total Score | 100% | 94.85 | 95.17 | 94.66 | 94.85 |

### Key measurements

First, select the specified statistics for each round based on the scoring criteria, and then take the median of the three rounds. The last column shows the intervals for the last three rounds. The initial startup of the new process takes 796.61 ms, and this time is not included in the subsequent three process startups. The time spent on native automation includes the round-trip of instructions and status confirmation. The p95 of the highest frame switch is 7.78 ms, and the duration of the main loop blockage, which can be inferred from the 476.73 ms of click round-trip, cannot be used as a reference.

| Metric | Original commit | First unlocked run | Final run | Last Test Range |
| --- | ---: | ---: | ---: | ---: |
| Packaged version process startup: p50 ms | 168.569 | 190.062 | 268.944 | 237.855–269.224 |
| Native input: p95 ms | 196.859 | 191.967 | 185.528 | 176.920–190.385 |
| Enable search natively at p95 | 234.568 | 225.555 | 224.758 | 223.601–241.967 |
| Native click-switching, p95 ms | 256.476 | 262.944 | 476.726 | 462.886–491.679 |
| Windowless empty workspace p95 ms | 16.928 | 22.372 | 18.107 | 17.454–19.273 |
| Windowless recovery: 101 sessions, p95 ms | 28.799 | 39.436 | 31.882 | 30.696–32.263 |
| Open a search window for p95 ms. | 5.088 | 4.387 | 3.415 | 3.144–3.794 |
| Paste search term: p95 ms | 1.069 | 1.591 | 1.268 | 1.173–1.445 |
| Open the target session p95 ms | 9.255 | 11.846 | 9.800 | 9.097–9.848 |
| Long conversation input p95 ms | 0.527 | 0.669 | 0.651 | 0.582–0.675 |
| Long conversation scrolling, p95 ms | 3.953 | 7.978 | 4.080 | 3.851–4.615 |
| The interface for tool output has been updated to line 410. The time stamp is 95 milliseconds. | 2.502 | 2.988 | 2.931 | 2.883–2.940 |
| Read 200 sessions completely, p95 ms | 8.716 | 14.185 | 7.863 | 7.804–8.373 |
| Save 200 sessions completely, p95 ms. | 12.353 | 20.826 | 12.050 | 11.707–12.500 |
| 200 sessions only update draft text on p95 ms | 0.580 | 0.616 | 0.670 | 0.652–0.710 |
| Timer followed by submission of draft p95 ms | 0.050 | 0.087 | 0.063 | 0.062–0.067 |
| 200 sessions; upgrade to the old library; p95 ms | 92.466 | 81.829 | 74.493 | 74.190–75.073 |
| List 200 files, p95 ms | 2.271 | 2.506 | 2.612 | 2.530–2.839 |
| Git Single File Difference p95 ms | 25.755 | 26.778 | 30.383 | 28.062–31.596 |
| Create a worktree with the file name p95 ms. | 64.131 | 66.038 | 74.436 | 73.692–75.172 |
| This machine’s PTY to prompt p95 ms | 27.652 | 22.273 | 16.394 | 16.254–16.504 |
| Packaged version idle MB | 49.25 | 49.66 | 51.97 | 51.69–52.02 |
| Switching and static sampling peak MB | 47.45 | 46.63 | 49.43 | 49.42–49.51 |
| Package version: Maximum incremental physical memory: MB | 3.38 | 0.00 | 0.45 | 0.45–0.45 |
| Switching period and peak CPU utilization | 25.16 | 14.90 | 21.34 | 20.28–23.12 |
| Last segment remains stationary; CPU % | 0.00 | 0.00 | 0.00 | 0.00–0.01 |
| Idle Interrupt Wake-up Frequency/Seconds | 0.00 | 0.00 | 0.00 | 0.00–0.00 |
| Idle JS heap (MB) | 5.30 | 5.30 | 5.30 | 5.30–5.30 |
| Maximum increment of JavaScript heap in MB | 0.20 | 0.20 | 0.20 | 0.20–0.20 |
| Maximum increment of the quiescent node | 31 | 31 | 31 | 31–31 |

### Client and backends

The final test involved 50 switches between different windows, 30 seconds of scrolling across three sections, 30 times of using native input, and 30 times of opening the search function. The packaged version also tested new features such as initial process startup and three-time process cold start. Independent processes were subjected to 150 iterations of verification. The initial state and each subsequent state were left unchanged for 60 seconds each. The final verification ensured that there were no changes in the entire history. The maximum increase in physical memory for the packaged version was 0.446 MB. The number of nodes in the NSH host remained unchanged from 427 to 458. The limited observation period did not provide evidence of long-term leakage.

All 8 local backend doubles completed first send, resumption of the original thread, and cancellation. Across 9 real CLI offline probes, 24 of 27 runs succeeded with 0 forced cleanups. Grok 1.7.0 required authentication in all three runs and was ungraded. The separately listed grokCli 1.0.122 succeeded in all three. No personal logins or online models were used. Real inference, latency to online results, physical screen presentation, whole-machine energy consumption, and other platforms were untested.

### Functional checks and aborted runs

- The `bun run check` test was successfully executed. 862 items passed, 14 items were skipped, and there were 0 failures and unexpected starts. Running `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml` resulted in 252 items passing and 14 items being ignored. The two sets of checks overlap. Additionally, running `bun run perf:native editor` revealed that macOS draft-related checks, undo/redo/select/paragraphing checks all passed. The `bun run perf:storage` test also passed all 12 groups, covering empty libraries, up to 10,000 sessions, 10,000 rounds of dialogue, attachments, concurrent read/write operations, and recovery points.
- The startup check for the standalone package after unlocking was successful. During this period, no two session buttons were simultaneously displayed before the third group of the package was switched. The first two groups have been completed. This aborting did not result in any scoring, and no samples from the middle were used. A synthetic test was performed using two incomplete scans, which replicated the situation where the first read attempt failed. The observation program was changed to only allow a limited reread before the operation; two buttons must be displayed in the same iteration. Continued absence of the buttons still led to a failure. The original test failed, but it was corrected and passed. The test was run from scratch again. The system reasons for the absence of the buttons have not been determined.
- A prompt appears indicating that there is permission to expand the sandbox during the macOS startup process. Both of the two completed evaluations passed the checks for input fields of actual packaged products, final replies, two sessions, each selection, and final historical verification. The validation conditions were not reduced, and the packaged version was not replaced with host samples. All loads used synthetic data, and no manual user task acceptance was performed.

### Regression warnings and controls

The last tests focused on various aspects such as package-based startup, new sessions, native clicks, paste of keywords, OpenCode continuation of conversations, GLM continuation of long-tail conversations, Grok termination, Markdown updates, updates to the tool output interface, writing draft text for 200 sessions, submission after timers, listing files, file difference, and creation of work trees. In addition to the fixed baseline, attention should also be paid to rolling frames, frame switching, GLM continuation of long-tail conversations, and changes in JS heap size. During the initial testing after the release, the alarms included process startup, rolling frames, and changes in physical memory size; the starting point for physical memory changes was zero. The individual scores serve as clues for troubleshooting, and the following measurements are measured separately.

### Alternating launches of packaged builds

Package the original submission and the current state separately. Use the same session library, the same accessibility observation program, and a new isolated root directory. Run the old one first, followed by the new one. Each new process is listed on a separate line. Start time is determined by the moment when the last reply and available input fields appear in the window. Both sides are checked for two sessions. A 10-second wait time and a 5-second standstill period are preserved for sampling.

| Order | Original submission: ms | Current MS | Original submission remains in MB format. | Currently, the MB is stationary. |
| --- | ---: | ---: | ---: | ---: |
| First | 955.03 | 877.47 | 52.04 | 51.71 |
| 1 | 242.84 | 242.00 | 52.61 | 54.00 |
| 2 | 236.11 | 243.03 | 52.64 | 51.94 |
| 3 | 218.23 | 236.72 | 52.43 | 52.18 |

The median times for the three processes during scoring operations are 236.11 ms and 242.00 ms. Currently, the performance is 2.49% slower than normal. The physical resources that occupy these positions are 52.61 MB and 52.18 MB respectively. All sides passed the test 4 times, and no increase in startup time was observed, which is 59.55% lower than the increase observed in two separate tests.

### Retesting native window switching and backends

The interface source codes for the two versions share the same Release native testing host and native extensions. The impact of interface changes on time consumption is isolated. The differences in native storage are tested using a separate Rust program. Each round starts with the older version and then the newer one. A new window is opened for each iteration. After the last reply becomes available, it is left idle for 60 seconds. The switching sequence is repeated 25 times according to the original desktop script, and the visibility of messages is checked. The unit is measured in milliseconds. 50 samples are collected per side and per round. The p95 value is taken as the 48th value after sorting.

| Run | old p50 | New p50 | old p95 | New p95 | Previous maximum | New maximum |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 231.309 | 233.269 | 252.189 | 264.748 | 346.330 | 362.711 |
| 2 | 231.415 | 350.635 | 260.900 | 474.733 | 377.030 | 492.218 |
| 3 | 352.926 | 238.762 | 492.044 | 257.276 | 504.870 | 381.156 |
| Trinary median | 231.415 | 238.762 | 260.900 | 264.748 | 377.030 | 381.156 |

All 6 groups, with a total of 300 clicks, passed the validation. The current p95 median is 1.47% higher than the original submission. Both the second group of new sides and the third group of old sides showed round-trip times of nearly 500 ms. The longest frame recorded by this six-group frame monitor is 85.74 milliseconds. The remaining overhead associated with the driver’s round-trip operations cannot be determined. Neither side has achieved the target of 100 ms for native interactions. No alternate measurements have been taken for the physical screens of the two packaged versions.

8 backend devices use the same local protocol, “test double”. The devices are alternated in order, with 3 pairs totaling 48 groups. Each group is tested once, and the process repeats 13 times, excluding the first 3 tests and the 10 tests that were canceled. Each new session summarizes 8 backend devices. The evaluation process continues to check the order, threads, text content, and stop status. All 48 groups passed the test, and no unexpected backend startups occurred. The following are the execution metrics related to the two evaluations. The units are in milliseconds, and the values are listed in parentheses for the range of three rounds. The maximum value covers all retained samples.

| Metric | old | Previous maximum | New | New maximum | Re-test Trigger Degradation Alerts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Create a new independent session p95 | 0.493（0.466–0.858） | 0.858 | 0.426（0.409–0.462） | 0.462 | No |
| opencode – Original thread; Resume the conversation to the main text; p50 | 2.008（1.999–2.121） | 2.863 | 1.980（1.911–1.987） | 3.000 | No |
| Claude resumes the conversation to the main text. P95: Long tail keywords. | 28.654（28.472–29.613） | 29.613 | 27.328（26.975–28.002） | 28.002 | No |
| glm Resume the conversation to the main text – Long Tail P95 | 29.642（26.296–33.165） | 33.165 | 27.205（26.429–31.993） | 31.993 | No |
| Grok: Cancel to Confirm Save p95 | 2.615（2.435–2.644） | 2.644 | 2.612（2.538–3.008） | 3.008 | No |

## Alternating retest procedure

The device uses an Apple M5 processor with 10 cores, 32 GiB of memory. The operating system is macOS 27.0 arm64; the refresh rate is 120 Hz. The version of NSH is 0.11.1 (9b9260c), Rust version is 1.100.1, and Bun version is 1.3.11. Both parties use the same synthetic data, isolated directories, and local file caching mechanisms. Each side of the three-run contains 23 samples; the first 3 samples are excluded. List the median and range of the third percentile (p50), as well as the median of the fifth percentile (p95), and the maximum value of the 60 retained samples. All values are given in milliseconds. p50 and p95 are respectively the 10th and 19th values after sorting. For the multiples, the unrounded p50 value is used. Results with different statistics cannot be directly subtracted or added together.

Windowless test execution: `sh tests/test.sh <entry-point> --release`. The NSH test host is located at `target/debug/nsh-app-kavo-native-test`. Rust uses a separate release test program. All tests in the following sections have no unexpected CLI startup or assertion failures. Batch searches and tool outputs are run separately according to the [Evaluation Rules](../../perf/EVALUATION.md). The scoring weights, load, and waiting times have not been modified.

### Tool output

The workspace for the first scoring after unlocking will alternate between the old and new changes. Re-test using `bun run perf --output`. Previously, a regular expression was used to check the end of the entire retained text for each segment. Now, only the UTF-16 code units before the truncation point are checked. Check the consistency using empty strings, valid proxies, isolated high and low proxies, line breaks, upper and lower limits, and truncated status. Only the status update is tested; commands, rendering, and saving are not included.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| output8 | 0.029（0.024–0.066） | 0.004（0.004–0.008） | 0.075 / 0.006 | 0.098 / 0.025 | 7.25× |
| output256 | 35.143（34.742–40.041） | 0.230（0.230–0.232） | 37.733 / 0.254 | 45.725 / 0.592 | 152.80× |
| output1024 | 135.834（134.780–141.926） | 0.884（0.874–0.908） | 148.709 / 0.971 | 173.272 / 1.173 | 153.66× |

### Batched history search

The process also involves alternating between old and new results. Use `bun run perf --search` for re-computation. The timing for displaying results per batch should be carefully managed, with priority given to results with matching keywords or those sorted by sidebar order. When query terms or local data change, the local hit count is recalculated. Only the loaded hits and historical results are combined when each batch is returned. The query count includes the number of keywords entered; older results are combined after the timer has elapsed. Each batch can contain up to 256 sessions, and only the matching items from the first session in each batch are returned. The timer does not include actual blocking delays, disk access, or screen rendering time.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| query25 | 0.478（0.457–0.489） | 0.480（0.471–0.539） | 0.549 / 0.622 | 0.656 / 0.899 | 1.00× |
| older25 | 0.292（0.292–0.314） | 0.260（0.242–0.308） | 0.369 / 0.370 | 0.715 / 0.570 | 1.12× |
| query500 | 1.787（1.688–1.791） | 1.658（1.577–1.772） | 1.941 / 2.007 | 2.182 / 2.650 | 1.08× |
| older500 | 3.169（3.003–3.179） | 0.736（0.729–0.829） | 3.398 / 0.885 | 3.751 / 1.330 | 4.31× |
| query3000 | 9.343（9.270–9.466） | 8.291（8.049–8.545） | 10.614 / 9.314 | 13.652 / 10.531 | 1.13× |
| older3000 | 106.215（103.126–107.582） | 6.398（6.336–6.855） | 119.150 / 7.867 | 123.823 / 8.550 | 16.60× |
| query10000 | 30.749（30.329–31.006） | 26.271（25.955–27.060） | 33.788 / 27.303 | 36.082 / 30.933 | 1.17× |
| older10000 | 1250.644（1229.839–1258.346） | 30.204（29.816–30.722） | 1385.375 / 31.124 | 1576.360 / 36.438 | 41.41× |

Use the same test double for each request, ensuring that each request returns a matching result. Maintain the batch order, quantity, and content assertions. This set reflects the additional work that occurs when there are many hits.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| query500 | 1.891（1.855–1.981） | 1.700（1.685–1.820） | 2.598 / 2.089 | 2.943 / 2.591 | 1.11× |
| older500 | 7.847（7.602–7.895） | 4.931（4.849–5.010） | 8.744 / 5.261 | 10.394 / 6.807 | 1.59× |
| query2000 | 6.495（6.327–6.595） | 5.641（5.609–5.736） | 7.122 / 6.813 | 8.181 / 16.360 | 1.15× |
| older2000 | 64.112（62.946–64.300） | 19.482（19.216–19.904） | 71.376 / 23.487 | 81.017 / 71.735 | 3.29× |

### Typical UI load

Compare with the first-scored workspace. It includes empty workspaces, restoration, opening searches, entering keywords, opening target sessions, long session scrolling, entering and pure text submissions. When comparing the old with the new, there are significant differences between the two sets of data. The order was reversed, and then three pairs were run again. The results are presented in two columns.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 17.162（17.026–18.042） | 18.236（17.071–20.441） | 18.685 / 21.054 | 22.507 / 44.144 | 0.94× |
| restore | 29.519（29.020–30.232） | 32.041（28.874–39.976） | 31.642 / 36.322 | 37.726 / 88.877 | 0.92× |
| search | 2.782（2.738–2.909） | 2.934（2.688–5.124） | 3.234 / 4.351 | 5.361 / 18.015 | 0.95× |
| filter | 1.047（1.015–1.113） | 1.118（0.975–1.520） | 1.217 / 1.556 | 2.155 / 7.023 | 0.94× |
| switch | 8.886（8.618–9.329） | 9.290（8.371–12.257） | 9.989 / 12.175 | 12.968 / 34.845 | 0.96× |
| scroll | 3.696（3.690–3.817） | 3.764（3.679–6.152） | 4.257 / 6.246 | 6.885 / 53.922 | 0.98× |
| input | 0.537（0.492–0.544） | 0.578（0.493–0.961） | 0.632 / 0.775 | 1.171 / 7.252 | 0.93× |
| flush | 0.045（0.045–0.050） | 0.050（0.046–0.108） | 0.085 / 0.101 | 0.101 / 2.423 | 0.90× |

The retesting process is as follows: first, the new items are tested, and then the old ones.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 19.572（17.828–20.983） | 18.765（17.723–23.018） | 29.055 / 23.690 | 37.917 / 29.358 | 1.04× |
| restore | 33.140（29.899–39.344） | 31.883（29.983–39.098） | 58.054 / 34.611 | 74.527 / 55.132 | 1.04× |
| search | 3.191（2.745–3.561） | 3.109（2.684–4.361） | 6.648 / 6.190 | 19.526 / 7.308 | 1.03× |
| filter | 1.229（1.038–1.358） | 1.119（0.979–1.529） | 2.464 / 1.342 | 120.709 / 2.827 | 1.10× |
| switch | 10.236（9.009–11.596） | 9.319（8.492–13.233） | 17.713 / 13.410 | 41.528 / 19.433 | 1.10× |
| scroll | 4.134（3.654–5.223） | 3.910（3.618–6.342） | 8.503 / 7.687 | 65.084 / 14.886 | 1.06× |
| input | 0.639（0.492–0.761） | 0.564（0.479–0.811） | 1.066 / 1.052 | 5.540 / 1.988 | 1.13× |
| flush | 0.052（0.044–0.084） | 0.048（0.042–0.087） | 0.107 / 0.105 | 2.845 / 0.315 | 1.08× |

### Reading multiple sessions in one transaction

Only compare the changes in the SQLite iteration and message query statements. The old versions are replaced by the new ones in sequence. Each read operation re-binds the session and range, and query data is not cached. Checks for sequence numbers, number of items, the status of the last iteration, and any redundant messages are retained. The verification for the last session is performed using the data from sessions 1, 0, 23, and 2. Then, the last message in the last session is deleted to verify that the entire data is read without any corruption. Both versions of the program pass the verification. `perf_store`, `perf_selection`, and `perf_score_migration` are used to test the complete snapshot, selection, plain-text incremental, and old database migration.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| migrate | 100.956（98.172–101.249） | 99.305（89.801–99.425） | 122.735 / 107.914 | 161.059 / 124.924 | 1.02× |
| full200 | 13.053（11.887–13.120） | 11.712（11.521–12.064） | 17.893 / 12.895 | 21.451 / 13.995 | 1.11× |
| select200 | 0.422（0.378–0.443） | 0.408（0.392–0.445） | 0.528 / 0.536 | 0.686 / 0.935 | 1.03× |
| save1 | 0.448（0.433–0.478） | 0.451（0.435–0.462） | 0.548 / 0.636 | 1.196 / 0.769 | 0.99× |
| load1 | 0.160（0.155–0.178） | 0.160（0.158–0.161） | 0.219 / 0.212 | 0.253 / 0.274 | 0.99× |
| save200 | 13.618（12.588–17.989） | 11.728（11.648–12.198） | 14.870 / 13.465 | 29.288 / 25.978 | 1.16× |
| load200 | 9.449（8.763–12.120） | 7.953（7.735–8.213） | 10.922 / 8.666 | 18.120 / 9.162 | 1.19× |
| draft1 | 0.367（0.313–0.370） | 0.341（0.323–0.344） | 0.546 / 0.551 | 1.199 / 0.769 | 1.08× |
| draft200 | 0.592（0.566–0.725） | 0.656（0.607–0.766） | 0.703 / 0.795 | 1.739 / 1.151 | 0.90× |

### Original commit and all changes

The source code is exported from `4e72877b2` separately, with the final workspace on the same machine being updated in a sequence of new and old elements. The interface uses the existing `suite(23)` and `streamSuite(23)`, with local storage and backend test double. The native test runs the six Rust loads corresponding to `perf_`, skipping the `perf_desktop` specifically for desktop initialization, and covering real-time SQLite, Git worktree, files, and PTY.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 16.462（16.408–18.110） | 16.786（16.324–29.669） | 17.107 / 20.167 | 21.847 / 37.081 | 0.98× |
| restore | 28.079（28.059–31.864） | 28.256（27.207–52.875） | 29.689 / 32.760 | 35.786 / 80.229 | 0.99× |
| search | 4.534（4.528–5.278） | 2.530（2.504–10.631） | 5.030 / 3.098 | 9.936 / 48.844 | 1.79× |
| filter | 0.962（0.942–1.107） | 0.930（0.915–2.675） | 1.046 / 1.396 | 1.751 / 7.003 | 1.03× |
| switch | 8.663（8.627–10.308） | 8.032（7.688–18.720） | 9.379 / 11.328 | 15.543 / 35.164 | 1.08× |
| scroll | 3.645（3.637–3.855） | 3.615（3.605–16.722） | 3.729 / 5.911 | 7.297 / 65.063 | 1.01× |
| input | 0.459（0.447–0.533） | 0.465（0.442–1.508） | 0.519 / 0.634 | 1.034 / 13.015 | 0.99× |
| flush | 0.041（0.040–0.053） | 0.040（0.040–0.132） | 0.044 / 0.103 | 0.113 / 2.514 | 1.03× |
| prose | 1.036（1.033–1.144） | 1.054（1.036–1.167） | 1.074 / 1.115 | 1.479 / 10.648 | 0.98× |
| code | 1.006（1.004–1.036） | 0.996（0.993–1.081） | 1.049 / 1.023 | 1.194 / 1.948 | 1.01× |
| long | 2.121（2.117–2.243） | 2.124（2.112–2.368） | 2.178 / 2.230 | 2.500 / 3.535 | 1.00× |
| tool | 2.378（2.378–2.569） | 2.584（2.492–3.374） | 2.456 / 2.711 | 3.214 / 7.160 | 0.92× |

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| files | 2.254（2.232–2.308） | 2.276（2.227–2.290） | 2.864 / 3.017 | 3.998 / 3.788 | 0.99× |
| diff | 23.671（23.028–26.740） | 25.238（23.435–26.736） | 25.838 / 36.713 | 40.706 / 42.979 | 0.94× |
| checkout | 60.051（57.879–64.559） | 63.740（58.070–68.356） | 68.335 / 90.258 | 103.830 / 117.096 | 0.94× |
| migrate | 71.830（71.675–71.902） | 70.882（70.847–72.924） | 73.276 / 76.384 | 76.952 / 82.403 | 1.01× |
| full200 | 11.318（11.296–11.443） | 10.803（10.563–11.142） | 11.660 / 11.383 | 12.275 / 11.804 | 1.05× |
| select200 | 0.350（0.338–0.353） | 0.376（0.374–0.382） | 0.373 / 0.458 | 0.426 / 0.617 | 0.93× |
| save1 | 0.401（0.389–0.453） | 0.398（0.393–1.590） | 0.430 / 0.461 | 0.561 / 13.444 | 1.01× |
| load1 | 0.157（0.154–0.162） | 0.158（0.157–0.411） | 0.183 / 0.210 | 0.226 / 4.888 | 0.99× |
| save200 | 11.619（11.564–12.272） | 10.795（10.500–11.705） | 11.753 / 11.090 | 13.008 / 13.452 | 1.08× |
| load200 | 8.297（8.275–8.853） | 7.355（7.099–7.858） | 8.474 / 7.559 | 9.574 / 12.140 | 1.13× |
| draft1 | 0.296（0.282–0.297） | 0.281（0.262–0.328） | 0.327 / 0.312 | 0.346 / 0.486 | 1.05× |
| draft200 | 0.439（0.421–0.465） | 0.469（0.456–0.611） | 0.505 / 0.520 | 0.558 / 0.889 | 0.94× |
| terminal | 15.328（15.074–15.517） | 15.286（14.602–15.342） | 15.704 / 15.618 | 21.816 / 16.383 | 1.00× |

First, run the old version and then the new version three times. Observe the fluctuations under different orderings.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 18.832（17.557–19.492） | 18.163（17.907–30.694） | 21.939 / 19.762 | 25.949 / 50.357 | 1.04× |
| restore | 32.174（30.771–34.053） | 31.590（29.862–54.762） | 39.548 / 34.051 | 46.225 / 108.297 | 1.02× |
| search | 5.461（5.340–5.832） | 3.005（2.695–6.353） | 7.652 / 3.510 | 12.405 / 209.347 | 1.82× |
| filter | 1.173（1.079–1.173） | 1.068（1.010–1.878） | 1.695 / 1.626 | 2.314 / 24.490 | 1.10× |
| switch | 10.505（9.819–10.619） | 9.092（8.429–17.760） | 12.398 / 10.804 | 19.110 / 49.198 | 1.16× |
| scroll | 3.777（3.766–4.295） | 3.862（3.643–9.946） | 7.210 / 4.890 | 12.326 / 50.374 | 0.98× |
| input | 0.568（0.544–0.594） | 0.575（0.504–1.273） | 0.965 / 0.832 | 1.211 / 8.898 | 0.99× |
| flush | 0.049（0.048–0.050） | 0.050（0.042–0.113） | 0.119 / 0.081 | 0.148 / 0.520 | 0.98× |
| prose | 1.091（1.083–1.146） | 1.127（1.118–3.516） | 1.219 / 1.202 | 1.379 / 22.118 | 0.97× |
| code | 1.049（1.016–1.125） | 1.054（1.032–2.620） | 1.198 / 1.118 | 1.257 / 4.603 | 1.00× |
| long | 2.200（2.093–2.318） | 2.255（2.208–7.019） | 2.451 / 2.384 | 2.618 / 10.392 | 0.98× |
| tool | 2.677（2.650–2.678） | 2.898（2.600–4.641） | 2.867 / 3.254 | 3.027 / 11.570 | 0.92× |

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| files | 2.800（2.440–3.043） | 2.721（2.263–3.195） | 4.363 / 4.638 | 6.194 / 6.796 | 1.03× |
| diff | 29.605（28.317–36.731） | 38.268（24.964–41.000） | 62.316 / 45.846 | 93.053 / 65.555 | 0.77× |
| checkout | 77.284（72.504–93.515） | 99.567（60.747–106.502） | 130.065 / 113.701 | 165.393 / 288.066 | 0.78× |
| migrate | 96.203（83.749–129.573） | 120.533（71.901–135.418） | 122.418 / 150.584 | 298.078 / 446.308 | 0.80× |
| full200 | 16.035（14.860–16.249） | 13.527（11.461–19.984） | 20.198 / 25.469 | 22.552 / 32.210 | 1.19× |
| select200 | 0.544（0.519–0.546） | 0.484（0.438–0.568） | 0.821 / 0.952 | 0.923 / 6.073 | 1.12× |
| save1 | 0.645（0.556–0.789） | 0.458（0.407–0.634） | 1.230 / 0.606 | 11.265 / 1.398 | 1.41× |
| load1 | 0.226（0.223–0.236） | 0.185（0.158–0.280） | 0.568 / 0.240 | 1.971 / 1.178 | 1.22× |
| save200 | 15.086（13.730–15.156） | 12.810（11.261–14.438） | 17.799 / 16.473 | 26.095 / 19.461 | 1.18× |
| load200 | 10.584（9.777–11.008） | 8.448（7.604–9.457） | 13.302 / 10.860 | 17.194 / 14.260 | 1.25× |
| draft1 | 0.319（0.295–0.362） | 0.329（0.274–0.419） | 0.433 / 0.380 | 0.833 / 1.022 | 0.97× |
| draft200 | 0.636（0.497–0.706） | 0.501（0.489–0.689） | 0.794 / 0.687 | 1.012 / 4.115 | 1.27× |
| terminal | 15.180（15.054–15.206） | 14.823（14.678–15.047） | 15.629 / 15.570 | 25.159 / 16.567 | 1.02× |

Neither of the two sequences meets the combined criteria: both pairs become slower, the p50 increase is at least 10%, and the difference is greater than the original median. The median for both groups improved after the search, but the second group had a longer tail with a duration of 209.347 ms. The interface output from the 410 lines of tools shows that the median is about 8% slower for both groups, which is different from the results obtained from testing only the additional output. The medians for Git differences and creating worktrees in the second group are 8.663 ms and 22.283 ms higher, respectively, with a range overlap. The maximum time for creating a worktree is 288.066 ms. This includes the timing of subprocesses and file system operations in the Rust tests. No duration of main loop blocking was observed. These changes are not considered to be a definite gain.
