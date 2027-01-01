# Performance evaluation rules

When optimizing performance, investigating stalls or memory growth, or making a change likely to affect speed or memory significantly, identify the affected tasks or resources and compare under the same conditions. Claim improvements only against a baseline. Routine maintenance requires no benchmarks.

## Separate three kinds of results

| Subject | Question | What the result cannot establish |
| --- | --- | --- |
| Client | Are launch, input, reading, and exit responsive? Are resources released? | Live model response speed |
| Execution path | How long do startup, recovery, tool interaction, and stopping take? | Whether a native window has displayed the result |
| User task | How long from sending a request to seeing a usable result or finishing the work? | The precise cause of one slow request |

## Isolating external effects

Start with fixed data and offline test doubles. Then combine real backends with fixed local responses as needed. Finally, verify against authorized live services. Record the network, account, model, history length, cache, cold or warm start, and concurrency conditions separately. Subtracting total times across different environments cannot isolate one stage's cost.

## Choosing measurements by risk

Use the current benchmark program to check entry points, samples, and statistical definitions. Mark unmeasured items. Historical data is comparable only under its original conditions.

- For persistence changes, measure reading, saving, switching, and reopening separately with empty, typical, and long histories.
- For interaction changes, cover first usability, continuous typing, search, scrolling through long conversations, and repeated switching. Headless timing cannot replace real window tests.
- For execution changes, measure first request, original thread resumption, tool waits, first readable reply text, stopping, and final outcome separately.
- For resource changes, measure what remains idle, under sustained work, and after exit. Compare against an idle run of the same duration and record the app and child processes separately.

### Composer reuse and draft isolation

First confirm that undo and redo work within a session. With two identical drafts, test switching during text composition, selecting all, clearing, rapid round trips, and late input. Any leakage between drafts fails the check.

## Measurement standards

### 1. Send to first reply text

Start at user confirmation and end at the first readable part of the actual reply. Record placeholders, tool status, and internal events separately. Define in advance how to count approval waits, retries, cancellations, timeouts, and failures. Never mix clock origins across processes or double-count nested intervals.

For stopping, record visible feedback, backend acknowledgment, final outcome, and process cleanup separately. Compare tasks at the same stage. Group active generation, waiting for approval, and lost contact with an external program separately.

### 2. Real windows and resources

Hold hardware, OS, display, scale, refresh rate, content, and window size constant. Separate cold starts from reopening windows, and foreground generation from sustained background output. Time first visibility and readiness for input separately.

- Repeat typing, sending, stopping, and opening search at least 30 times each. Target a 95th percentile of at most 100 ms for visible feedback. Investigate any single main loop stall over 250 ms.
- Scroll continuously back and forth through a long conversation. Calculate excess delay over active scrolling time. Target less than 5 ms per second. Record long frames, the worst interval, and any unobservable presentation stages.
- Repeat the same workload and compare footprint after equal idle periods, peak usage, and allocated memory. For persistent growth, distinguish retained objects, caches, and fragmentation. After fully quitting, check for remaining managed child processes started during the run. The target is zero.

### 3. Stress and correctness

Before increasing concurrency, history length, or output volume, verify slow consumers, limits, cancellation, recovery, and abnormal exit. Check the target, actual invocation count, approval ownership, final outcome, and saved content for each case. Stress must never cause authorization bypasses, silent data loss, or duplicate execution.

## Interpreting an evaluation

1. Verify correct task completion first. Block the affected change for misdirected sends, excess privileges, cross-session interference, lost confirmed content, or unknown outcomes reported as successful.
2. Alternate three runs each of the before and after versions on one machine with identical warmup and sample sizes. Compare the median of the run medians. Also report high percentiles, ranges, outliers, and failure counts.
3. Investigate further when all three pairs slow down, the overall median rises by at least 10%, and the increase exceeds the range of the three pre-change medians. Retest isolated anomalies first. Reverse the order or use the same artifact as a control if needed.
4. Use the same synthetic project to check whether practical tasks run more smoothly. Note assistance counts, mistakes, unfinished tasks, and untested platforms. Keep redacted conclusions and retest conditions. Archived evidence must never override current requirements.

## Automated scoring

The fixed baseline is 7becbc0, the main branch revision at the start of this evaluation. Keep the [initial measurements](../archive/perf/KAVO-7becbc0.md). Later changes to main leave the baseline fixed. On the same Mac, use `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score` for a full evaluation. Use `--show` to view only the fixed baseline or `--rolling` followed by the last exported snapshot to compare both references. A full run checks functionality first, samples serially, and produces a timestamped report and snapshot. Abort if functional checks fail, critical data is missing, or sample order is abnormal. Version changes to workloads, measurement definitions, or grading thresholds separately. Preserve original records.

- Weight startup at 10%, UI responsiveness at 15%, session management at 10%, execution at 15%, streaming rendering at 10%, persistence at 10%, memory at 10%, long-term stability at 10%, workspace operations at 5%, and CPU and energy at 5%. Give every supported backend equal weight within execution.
- Absolute grades use project budgets. Apply the report's upper limits in ascending order for A, B, C, and D. Values beyond the last threshold receive E. The grades score 100, 85, 75, 65, and 50 respectively. Average equally within each dimension and sum weighted dimension scores. Grade unrounded overall and dimension scores at 90, 80, 70, and 60 for A through D respectively. Scores below 60 receive E.
- Relative gain equals the baseline minus the measurement, divided by the baseline. Reductions of at least 50%, 25%, and 10% earn A, B, and C respectively. Other changes earn D unless regression reaches 10%, which earns E. Omit gains for first records, zero denominators, insufficient samples, or different environments. Use fixed snapshots for screening. Confirm regressions with alternating runs on the same machine.
- Normally take 23 measurements per run and discard the first 3. Keep 10 each for native input, search, and resumption per backend, and 10 cancellations per backend. Measure first launch once per run. For each metric, calculate the specified percentile per run, then take the median of three runs. Sustained workloads use three segments in one process. Measure growth as the largest nonnegative difference from initial idle usage. A finite observation period cannot rule out long-term leaks.
- Score controlled local workloads with the real client. For real backends, isolate home directories, disable external networking, and probe initialization and idle footprint separately. Allow OpenCode only local loopback traffic. Grade each backend only after three successful runs. Accounts, online models, real inference, physical display presentation, and whole-machine power consumption were untested. Separate automation round trips, headless layout, and native frame time. CPU and interrupt wakeups are only energy indicators.

### Packaged app scoring and fixed baseline

Version 2 moved three CPU and energy metrics to the packaged macOS app with the frame monitor disabled. Version 3 also moved process cold start, idle physical footprint, sampled peak during switching, and maximum increase in idle physical footprint. Grades and weights stayed unchanged. The NSH automation host retains diagnostic data for these seven metrics and still measures internal frame time, JS heap, node count, and related metrics. Stop scoring if packaged sampling fails. Never fall back to host data.

Replay the original fixed snapshot with version 1. Supplementary runs of the same commit supply comparable references only for these seven metrics. Use `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score --packaged-baseline` to export 7becbc0 from Git and rebuild the packaged app. Save a separate record and preserve existing results. If the supplementary environment differs or a rolling snapshot uses different definitions, skip gains and regression warnings for affected metrics. A trial calculation using host data replaces only the indicated metrics. Score differences cannot quantify speedups or energy savings.

### Startup and idle physical footprint

Use synthetic long and short sessions of 100 and 10 turns. Report the first launch of a newly packaged build separately. Score three additional processes, each with a fresh isolated directory. Time from process launch until the same window's accessibility tree contains both the unique marker of the long session's last reply and an enabled message composer. Verify that both sessions are present. Idle for 10 seconds, then take the median of 5 physical footprint samples at one-second intervals. A process cold start assumes no system file cache flush and excludes download and installation.

### Sustained switching, physical memory, and CPU

Start a separate packaged process and idle for 60 seconds. Run three consecutive rounds of 50 switches at least 100 ms apart. Verify the selected session after each switch and idle for 60 seconds after each round. Check at the end that history is unchanged. Sample the main process's physical footprint each second. Take each round's sampled peak from the start of switching to the end of idle time. Shorter spikes may go unseen. Use the median of the last 5 seconds of each idle period and assess growth by the largest nonnegative difference from initial idle usage.

Before each group of actions, locate both synthetic session buttons in the target process's accessibility tree. If a read is incomplete, rescan every 50 ms for up to 3 seconds. Both buttons must appear in the same scan. Abort on timeout without replaying clicks. Keep the startup timing endpoint and post-switch selection checks unchanged.

Read cumulative user and kernel CPU time and interrupt wakeups for the main process every second. Calculate deltas over actual elapsed time, with one fully occupied core at 100%. For each round, report peak CPU from switching through the end of idle time, median CPU over the last 5 seconds, and interrupt wakeups per second over the same period.

### Paged recovery and full reads and writes

Use the same long and short sessions for native startup and switching. Require visibility of the last reply on the latest page. For cold starts, also require the composer to appear. Load earlier history on demand. Split headless search into starting a query and opening the matching session with Enter. Retrieval timing can shift time between these stages after pagination changes. Review both together.

Full reads, full saves, and legacy database upgrades retain the original data volumes and absolute budgets for scoring. Upgrade legacy databases from a complete snapshot predating the table split. Verify the backup and migrated content. Check routine recovery, incremental writes, and pagination separately with storage benchmarks. Keep full-operation timings distinct from incremental timings.

### Session autosave

`bun run perf --autosave` measures headless saves separately, outside the overall score. Start timing as the 120 ms timer is advanced, excluding that wait. For title changes and appended replies, measure until the storage test double receives the delta. Also measure the last item's title change in an isolated database through successful SQLite commit and acknowledgment by the test UI. Reopen and check all titles, ordering, and the selected session. Compare the two datasets separately because their session contents differ.

Time sending from invocation of the project validation test double until the storage test double receives the completion delta. Check both writes, before sending and after the fixed reply, and the final content each time. This interval excludes the model, real project checks, and disk writes. It cannot substitute for latency to first reply text.

### Streaming updates with tool records

`bun run perf --live` uses history with one tool record per turn. Keep one command running and replace the latest reply repeatedly. Measure headless update time with the progress bar alongside plain text and then the full conversation component. Check text and running state each time. Verify that the indicator disappears after completion. Exclude this metric from the overall score. It does not measure screen presentation time.

### Changed-file navigation

`bun run perf --review` uses a fixed patch and switches between the last two files in sets of 5, 200, and 1,000 changed files. Time from the test host clicking the previous or next file until the next button's availability changes. After each switch, copy the patch and verify the file it belongs to. Timing excludes Git queries, copying, and screen presentation. Exclude this metric from the overall score.

### Tool output and batched search

`bun run perf --output` appends 1 KiB of ASCII output to a running command in 8 chunks or 64 KiB in 256 or 1,024 chunks. Measure state updates only. Verify retained content, limit flags, and completion status at every step. Measure rendering and storage separately.

`bun run perf --search` changes search terms across 25, 500, 3,000, and 10,000 sessions. Time input separately from merging earlier messages in batches. Each session except the first has one unloaded history entry. Batches contain up to 256 sessions. The storage test double returns the match for the first item. Check query scope, order, and current match content. Advance the debounce period on a virtual clock. Timing excludes actual waiting and SQLite queries. Both benchmarks run in a headless host outside the overall score.
