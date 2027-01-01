# Saving and searching history in large session lists

On December 30, 2026 UTC, the value `4e72877b2` was compared with the changes in the working directory on the same Mac. **In 5,000 sessions, the median time taken to save a background title after a timer trigger decreased from 93.570 ms to 0.681 ms.** This reduction is approximately 1/137 of the original time. In 200 sessions, this reduction was approximately 1/6.9. A 120 ms buffer was retained. However, this reduction cannot be applied to the total time from key input to disk storage, nor can it be used to claim that the overall project speed has increased by 100 times.

## Conditions and measurement definitions

- Apple M5, 10 cores, 32 GiB, macOS 27.0 arm64, NSH 0.11.1 (9b9260c), Bun 1.3.11, Rust 1.100.1, SQLite 3.54.0.
- Export the old source code from the same submission, and both parties use the same measurement code. The independent Rust tests are run using the Release configuration, while NSH runs the windowless tests using the command `sh tests/test.sh <test-file> --release`. When reviewing the same command, the native test program launched by NSH is located in `target/debug`. The windowless data should not be considered as the packaged version of the data. Synthetic data, isolated directories, local hot file caches, and the benchmark process run serially. No model requests, personal accounts, or real projects are involved. The UI’s clock acceleration only controls the timer, and the timing uses the monotonic clock of the test process.
- Each group has three cycles of changes, with 23 cycles per cycle. The first 3 cycles are excluded. In each cycle, the 10th and 19th retained samples after sorting are used as p50 and p95. The median of each cycle’s samples is taken. The time unit is in milliseconds. The values in parentheses represent the range of p50 for each cycle; the maximum value is the maximum value among the last 60 retained samples on each side. The multiples are calculated based on the unrounded p50 values.
- All scenarios in the table have been completed, and there were no assertion failures or unexpected backend starts. Additionally, there were failures in other columns, as well as discrepancies during the comparison and untested items. The inputs for the segmented tests, clocking, and call boundaries differ, making it impossible to calculate the remaining time by adding or subtracting them.

## Single-session autosave including SQLite

Keep the first item selected, and change the title of the last item each time. The session does not include historical rounds; the writing and opening of the initial directory are not counted. Each scale uses a separate test process and an empty library. From the progress timer to the test interface, the return of `LocalStore.saveChanges` is confirmed, including storage bridging, SQLite submission, and automated confirmation. After reopening, check the current session, number of sessions, order, and all titles. The exploratory run of the first multi-scale shared test library was intercepted by the empty library check, and has been isolated per scale and sampled from the beginning.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| renameDisk1 | 0.578（0.558–0.582） | 0.562（0.539–0.608） | 0.825 / 0.861 | 0.968 / 0.987 | 1.03× |
| renameDisk200 | 4.218（4.089–4.499） | 0.613（0.599–0.645） | 4.536 / 0.849 | 4.989 / 1.177 | 6.88× |
| renameDisk5000 | 93.570（91.244–94.872） | 0.681（0.641–0.716） | 100.070 / 0.956 | 150.906 / 1.094 | 137.40× |

When there are 10,000 sessions, the older version exceeded the 256 MB heap limit during the recovery phase, making it impossible to obtain a baseline. This issue was resolved by delaying the creation of the model directory, execution state, and terminal control logic until the actual usage time. A full application with no windows confirmed that 10,000 bound idle sessions could be recovered, switched, saved, and reverted. Another test with 10,000 empty sessions using an isolated SQLite environment showed that the p50 and p95 values were 0.676 ms and 0.777 ms, respectively. This scale only records the results after the modification.

## Preparing incremental updates in the client

From the progress timer to the storage of test doubles, the incremental data received does not include SQLite. The first item is kept selected, and other sessions are represented by paginated metadata, with 10 rounds of history for each session. The “rename” operation modifies the current title, and the “update” operation adds 256 ASCII bytes to each simulated response within the same request. The versions, sessions, and content are checked one by one, and the final check confirms that the responses are complete. The first round shows a difference of 0.012 ms in the title of a single session; the original path of a single session is retained, and comparisons are performed in order of newer to older. The streaming samples of a single session show significant fluctuations.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| rename1 | 0.056（0.056–0.059） | 0.058（0.057–0.059） | 0.072 / 0.083 | 0.177 / 0.143 | 0.97× |
| update1 | 0.577（0.331–0.597） | 0.531（0.191–0.568） | 0.987 / 1.009 | 1.034 / 1.094 | 1.09× |
| rename200 | 1.675（1.612–1.689） | 0.068（0.059–0.068） | 1.891 / 0.096 | 2.054 / 0.157 | 24.63× |
| update200 | 5.727（5.288–5.995） | 0.664（0.266–0.668） | 8.534 / 0.968 | 9.589 / 1.185 | 8.62× |
| rename1000 | 8.399（8.326–9.026） | 0.057（0.053–0.058） | 9.287 / 0.067 | 10.865 / 0.147 | 147.35× |
| update1000 | 9.911（8.907–10.177） | 0.579（0.500–0.710） | 14.588 / 1.034 | 18.418 / 1.328 | 17.12× |
| rename5000 | 47.778（47.445–47.957） | 0.060（0.058–0.080） | 48.458 / 0.079 | 50.768 / 0.330 | 796.30× |
| update5000 | 48.874（48.603–48.917） | 0.552（0.276–0.752） | 49.973 / 0.968 | 57.364 / 1.142 | 88.54× |

## Updating background sessions in storage

Each session consists of 10 rounds. The first item remains selected, and only the title of the last item needs to be modified. The timing includes opening the database, submitting the changes, and finally reopening to verify the complete snapshot. This test only focuses on the storage layer.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| background2 | 0.427（0.410–0.431） | 0.342（0.320–0.366） | 0.498 / 0.376 | 0.569 / 0.456 | 1.25× |
| background200 | 0.766（0.759–0.803） | 0.358（0.344–0.362） | 0.893 / 0.410 | 0.957 / 0.476 | 2.14× |
| background5000 | 10.902（10.798–10.984） | 0.377（0.376–0.380） | 11.504 / 0.470 | 11.831 / 0.516 | 28.90× |

## Finding candidates in older history

1,000 similar responses are searched in order, with the text that does not exist being found in the first or last round of searches. The number of hits in the last round is reduced from 1,000 queries to 17 queries. The timing includes database queries, SQLite queries, serialization, parsing, and judgment of test strings. The interface still follows the original Markdown format, with hidden summaries and visible text being distinguished. The second round is generally slower, and all samples are retained. A separate regression test is used to verify across sessions, long messages, corrupted records, and the first visible match.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| miss | 1.494（1.485–1.592） | 1.348（1.291–2.305） | 1.810 / 1.401 | 5.399 / 5.383 | 1.11× |
| firstHit | 0.127（0.116–0.137） | 0.117（0.106–0.262） | 0.185 / 0.161 | 2.077 / 1.200 | 1.09× |
| lastHit | 106.334（100.219–119.517） | 3.938（3.776–8.699） | 111.105 / 4.150 | 290.625 / 13.869 | 27.00× |

Due to fluctuations in time consumption during the second round, the order of exchanges was adjusted, and three more rounds were conducted. The final round still resulted in a ratio of approximately 26 times. In each group, each version was tested 138 times in the final round. The old version was tested 1,000 times per call, while the new version was tested 17 times per call.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| miss | 1.397（1.351–1.401） | 1.256（1.255–1.257） | 1.440 / 1.321 | 1.465 / 1.387 | 1.11× |
| firstHit | 0.107（0.106–0.107） | 0.107（0.105–0.107） | 0.117 / 0.121 | 0.139 / 0.208 | 1.00× |
| lastHit | 95.854（95.548–96.967） | 3.681（3.638–3.700） | 96.712 / 3.736 | 101.396 / 3.814 | 26.04× |

## Workspace and message rendering

Store and use a test double for backend operations. There are 101 sessions in the workspace, and the search results are limited to 200 messages. “Empty” refers to an empty workspace; “restore” refers to restoring the previous state; “search” refers to initiating a search; “filter” refers to entering search keywords; “switch” includes the ability to use the Enter key for searching and opening; “scroll” refers to scrolling 480 points; “input” refers to single-character input; “flush” refers to submitting a draft in plain text. Additionally, test the output of regular text, code, long texts, and tool outputs.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| empty | 16.852（16.779–16.892） | 16.920（16.916–17.005） | 17.371 / 17.758 | 17.888 / 17.985 | 1.00× |
| restore | 28.913（28.829–29.129） | 28.298（28.229–28.364） | 29.772 / 31.101 | 32.618 / 33.778 | 1.02× |
| search | 4.682（4.611–4.760） | 2.620（2.616–2.628） | 5.199 / 2.811 | 6.979 / 3.488 | 1.79× |
| filter | 0.985（0.955–0.992） | 0.975（0.971–0.982） | 1.127 / 1.088 | 2.349 / 1.456 | 1.01× |
| switch | 9.078（8.935–9.095） | 9.046（8.997–9.051） | 9.614 / 9.537 | 12.706 / 10.229 | 1.00× |
| scroll | 3.686（3.660–3.705） | 3.689（3.681–3.696） | 3.843 / 3.900 | 6.970 / 4.113 | 1.00× |
| input | 0.476（0.464–0.479） | 0.480（0.471–0.503） | 0.593 / 0.574 | 0.987 / 0.593 | 0.99× |
| flush | 0.043（0.041–0.043） | 0.043（0.043–0.044） | 0.048 / 0.059 | 0.071 / 0.099 | 1.00× |
| prose | 1.044（1.037–1.054） | 1.078（1.073–1.179） | 1.135 / 1.171 | 1.212 / 1.530 | 0.97× |
| code | 1.013（1.013–1.020） | 1.016（1.004–1.058） | 1.085 / 1.084 | 1.281 / 23.249 | 1.00× |
| long | 2.105（2.089–2.124） | 2.169（2.129–2.169） | 2.167 / 2.252 | 2.365 / 3.247 | 0.97× |
| tool | 2.420（2.376–2.422） | 2.603（2.600–2.613） | 2.484 / 2.735 | 2.737 / 2.819 | 0.93× |

The tool’s output time increased from 2.406 ms to 2.630 ms in the initial alternate test. The test for the swapped order increased from 2.437 ms to 2.599 ms. After combining regular text lines, the folding display still took about 0.18 ms longer. The difference is displayed line by line, with original text copying and a display limit of 24/400 lines. There was a long sample during code rendering, lasting 23.249 ms, with the p95 value being 1.084 ms. None of these values represent actual screen display times.

The same 410 lines of output. Measured separately, the first display took 24 lines, expanded to 400 lines, and then collapsed again. The new ones were displayed first, followed by the old ones. The display boundaries and truncation prompts were confirmed one by one. The first display took about 0.17 ms longer. The expansion and collapse processes were accelerated by 4.38 times and 2.21 times respectively.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| collapsed | 2.384（2.338–2.409） | 2.555（2.465–2.585） | 2.427 / 2.660 | 2.503 / 5.782 | 0.93× |
| expand | 0.972（0.952–0.976） | 0.222（0.218–0.231） | 1.018 / 0.249 | 1.076 / 0.454 | 4.38× |
| collapse | 0.431（0.428–0.439） | 0.195（0.188–0.200） | 0.448 / 0.208 | 0.510 / 0.365 | 2.21× |

## Other Rust benchmarks

Continue to use the project’s workspace operations, upgrades, full read-write capabilities, switching functions, drafts, and terminal benchmarks. Each test is run separately, and no incremental results are used to replace the fully saved data.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| files | 2.256（2.243–2.259） | 2.244（2.201–2.248） | 2.881 / 2.877 | 2.916 / 2.975 | 1.01× |
| diff | 21.901（21.652–22.056） | 21.817（21.673–22.415） | 23.176 / 24.105 | 27.971 / 25.043 | 1.00× |
| checkout | 54.111（53.973–54.333） | 54.714（53.152–55.280） | 58.554 / 58.936 | 59.581 / 61.819 | 0.99× |
| migrate | 74.056（73.192–74.166） | 73.425（73.287–73.612） | 75.205 / 75.246 | 81.053 / 90.076 | 1.01× |
| full200 | 11.758（11.752–11.922） | 11.394（11.358–11.396） | 12.356 / 11.889 | 12.916 / 12.599 | 1.03× |
| select200 | 0.374（0.368–0.379） | 0.359（0.358–0.377） | 0.418 / 0.412 | 0.447 / 0.476 | 1.04× |
| save1 | 0.417（0.390–0.448） | 0.398（0.391–0.428） | 0.470 / 0.472 | 0.586 / 0.487 | 1.05× |
| load1 | 0.158（0.152–0.166） | 0.154（0.153–0.155） | 0.170 / 0.177 | 0.220 / 0.197 | 1.02× |
| save200 | 12.216（11.989–12.472） | 11.719（11.666–11.787） | 13.077 / 11.948 | 19.737 / 12.306 | 1.04× |
| load200 | 8.765（8.549–8.982） | 8.357（8.230–8.367） | 9.099 / 8.621 | 9.420 / 8.718 | 1.05× |
| draft1 | 0.269（0.265–0.271） | 0.280（0.273–0.291） | 0.323 / 0.332 | 0.352 / 0.397 | 0.96× |
| draft200 | 0.504（0.491–0.512） | 0.496（0.495–0.558） | 0.586 / 0.577 | 0.638 / 0.704 | 1.02× |
| terminal | 17.676（15.106–17.746） | 18.032（17.888–18.537） | 19.381 / 19.649 | 22.405 / 20.111 | 0.98× |

## Scope of verification

- The main test set for `bun run check` passed 850 items, with 12 items skipped. There were no failures or unexpected starts. The independent Rust test passed 247 items, with 12 items ignored. The two sets of checks have overlapping items. 12 groups of tests for the storage category were completed.
- The full scoring process includes continuous switching between the native window, scrolling, three-run adaptation, and offline CLI sampling. The second launch of the packaged version results in an abort. The accessibility tree shows duplicate nodes, and the observation program’s recursion is too deep. The tree traversal was corrected by adding loop examples; instead of processing each node once, each node is accessed only once. During the retest, macOS was in screen lock mode, and the accessibility tree only had the application menu. It was not possible to compare the history and input fields within the same window. There is no complete total score, and the changes in cold start, stable memory, CPU, and energy consumption of the packaged version have not been confirmed.
- The local synthesis scenario is adopted. The work completed by real people, online models, physical screen rendering, and other platforms or long-term leaks have not been evaluated. During the evaluation period, the machine had other workloads, so the timing comparison and abnormal values are retained.

## Retest

First, set `RUSTUP_TOOLCHAIN=1.100.1`. Use the same dependency locks for synthesis input. For rechecking the old source code, it is necessary to copy the newly added benchmark and test library auxiliary files. The old version of 10,000 sessions cannot be restored. Running `diskSuite(23, count)` independently according to the scale can help compare with other scales.

- `bun run perf --autosave`: Test the automatic saving feature of the client and the standalone SQLite.
- `bun run perf:storage` overrides 12 sets of empty libraries, sessions of varying sizes, long history, attachments, concurrency, and workspace checkpoints.
- `cargo test --locked --release --manifest-path ext/kavo-native/Cargo.toml store::tests::perf:: -- --ignored --nocapture --test-threads=1 --skip perf_` – This command is used to test the backend’s title update and historical candidate query functionality.
- `bun run perf:score` runs a full check and measurements such as those related to the native window, in accordance with the [Project Evaluation Rules](../../perf/EVALUATION.md). The fixed baseline is `7becbc0`, and the scoring and time consumption metrics on this page are measured in different units.
