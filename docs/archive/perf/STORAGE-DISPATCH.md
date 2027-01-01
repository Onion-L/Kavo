# Validating history before dispatch in a 10,000-turn session

## Main results

With a reused connection in a 10,000-turn session, validation p50 fell **from 42.942 to 5.173 ms**, down 88.0%. On reconnection it fell **from 44.103 to 30.905 ms**, down 29.9%. Both improved across all three pairs. The slowest samples changed from 68.536 → 17.161 ms and 110.527 → 69.763 ms respectively. Concurrent Rust compilation was observed during the main evaluation. The baseline was slower than in the previous report, so absolute times are incomparable across reports.

- The final database size for 10,000 sessions, 100,000 rounds, and 300,000 messages increased from 138.84 MiB to 143.31 MiB, a difference of 4.47 MiB (3.2%). The final database size for each session and each round of writing increased from 13.60 MiB to 14.05 MiB. The round index does not store the actual text of the replies. The additional data for the start of each round, the first paragraph, and the completed writing page increased by 4 KiB, 16 KiB, and 4 KiB respectively. The continuous addition of data for the same reply remained at 20 KiB.
- There were 12 scenarios, with a total of 72 executions. There was 0 failure cases, and 0 instances where the execution endpoint was started unexpectedly. Additionally, the v17 composite library with 10,000 sessions was upgraded separately, taking 7.14 seconds. Comparing the complete snapshot, the number of messages, the latest selection, and the draft files, it was confirmed that reopening the original backup was successful.
- Initial writes to the database, continuous appends of short-lived sessions, initial writes and saving of drafts in attachment scenarios all meet the requirements for project validation. Initial writes require the creation of additional indexes. Continuous appends and individual changes to drafts do not update the index cycle. The following items are listed in reverse order for validation purposes, while all data from the main evaluation process is retained.

## Changes and limitations

Previously, every distribution would restore all rounds and messages of the entire session, and a history reply table would be generated. When reusing the Codex connection, this table is only used to intercept duplicate round numbers. In the previous 1,024 rounds of regression testing, this step read from page 359 out of 368 pages. After optimization, this step only reads from less than one-third of the total pages.

- Reuse the Codex connection under the same model and permissions. Verify the round number, status, and binding during the connection process. Collect all currently bound non-empty round numbers. There is no need to load historical messages. This path cannot be reused when creating a new connection, model, or changing permissions.
- When restoring the Codex thread, it is necessary to read the messages in order, and check the round number, message sequence, number of messages, and message identifiers. Extract complete and comparable replies from each round, and skip the object construction of historical tool call details. Repeats of round numbers, replies without a stable identifier, and unfinished rounds are still retained to avoid duplicates. The logic for verifying each message individually and intercepting pagination conflicts remains unchanged after restoration. After the restoration is completed, the text of the reply is released.
- Other backends fetch only the required context and keep their own source and history checks. Forks, retention checks, and pending questions that depend on earlier context require a full read. Legacy split-table databases without an index still support read-only verification. The first append transaction that needs the index creates it. Steady-state samples exclude this one-time cost.
- Distribution targets, threads, request permissions, references, attachments, skills, pending status, and existing receipts will still be verified as usual. When reusing connections, the content of old messages is not checked, and when reconnecting, the historical tool parameters are not verified item by item. The complete restoration will still be decoded in the original format.

## Retest conditions

2026-12-30, Apple M5, 10 cores, 32 GiB, macOS 27.0 arm64, SQLite 3.54.0, Rust 1.101.0, Bun 1.3.11. The baseline is the program completed after the [last round of saved optimizations](STORAGE-TURN-WRITES.md) in the 7becbc0ba workspace. Two versions of the release program use the same set of synthetic data and assertions, with independent temporary libraries and a hot file cache. To perform a retest of the two historical lengths, use `bun run perf:storage stream10 stream10000`, and for all scenarios, use `bun run perf:storage`.

- The main evaluation covers 12 scenarios. First, there is the baseline version, followed by the optimized version. The order of these two versions is alternated. Each item is tested 3 times, with 20 samples taken. The results are obtained independently from the database, excluding input construction, database closure, and result assertion. The time consumption in the table is based on the median of the p50 and p95 values for each round. The values in parentheses represent the p50 range. The number of write operations per page is estimated based on the SQLite cache write operations per page, excluding additional overhead from the log and file system. The peak RSS values for the first write, final database size, and reopening of the independent process are taken once per round. The median and range of values are also included. The original volume output is rounded to two decimal places.
- Starting with a single session of 10 rounds and 10,000 rounds, each round involves submitting 23 new requests in succession. The initial rounds include user input, tool output, and responses. After the requests are written for submission, they are tested in both `live` and `verify` modes. These are optional paths; only one of them will be used for each actual request. The baseline requires the execution of the original full verification process twice. The number of historical IDs, the first and last IDs, the earliest and completed responses during reconnection, as well as the context and branching status, are all checked.
- Subsequently, perform registration and binding, and possibly execute the receipt process. Save the first 256-byte response and the round number identifier. Then update the final text, duration, completion status, and receipt. The first request is additionally appended 23 times, with 256 bytes per time. After writing each segment, open a new connection to verify the text. Finally, reopen the connection to compare the snapshot with the receipt.
- Only tested the local storage interface. The backend is simulated as read-only. No real models or accounts are connected. The backend startup, remote historical pagination and comparison, network, windows, and the delay from sending data to the first readable segment have not been tested. The verification still requires traversing the corresponding history. The measured time consumption depends on the session directory, the number of historical rounds, the number of messages, and the length of the text content.

## Turn persistence and dispatch validation

| Scenario and operation | Before (ms) | After (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Append after 10,000 turns · Start request | 0.766 / 1.382 （0.680–0.800） | 0.752 / 1.104 （0.737–0.761） | 36 → 40 |
| Append after 10,000 turns · Validate reused connection | 42.942 / 59.398 （33.913–52.797） | 5.173 / 12.469 （5.085–6.176） | — |
| Append after 10,000 turns · Validate reconnection | 44.103 / 60.916 （32.571–54.403） | 30.905 / 50.587 （29.814–32.605） | — |
| Append after 10,000 turns · Record binding receipt | 1.015 / 1.757 （0.717–1.052） | 0.953 / 1.655 （0.828–1.124） | 12 → 12 |
| Append after 10,000 turns · Record possible execution receipt | 0.518 / 0.726 （0.446–0.530） | 0.540 / 0.930 （0.524–0.554） | 8 → 8 |
| Append after 10,000 turns · Write first chunk | 0.795 / 1.301 （0.775–0.814） | 0.785 / 1.117 （0.785–0.847） | 28 → 44 |
| Append after 10,000 turns · Continuous appends | 0.468 / 0.598 （0.443–0.482） | 0.511 / 0.897 （0.465–0.519） | 20 → 20 |
| Append after 10,000 turns · Save completion | 0.703 / 1.008 （0.615–0.758） | 0.728 / 1.322 （0.725–0.732） | 40 → 44 |
| Append to short session · Start request | 0.624 / 1.233 （0.487–0.679） | 0.740 / 1.601 （0.733–0.766） | 36 → 40 |
| Append to short session · Validate reused connection | 0.256 / 0.289 （0.198–0.264） | 0.228 / 0.564 （0.201–0.232） | — |
| Append to short session · Validate reconnection | 0.197 / 0.270 （0.170–0.202） | 0.196 / 0.783 （0.192–0.215） | — |
| Append to short session · Record binding receipt | 0.403 / 0.552 （0.325–0.412） | 0.429 / 1.143 （0.380–0.474） | 12 → 12 |
| Append to short session · Record possible execution receipt | 0.408 / 0.467 （0.302–0.454） | 0.404 / 0.876 （0.380–0.440） | 8 → 8 |
| Append to short session · Write first chunk | 0.634 / 1.214 （0.476–0.654） | 0.657 / 1.477 （0.635–0.661） | 28 → 32 |
| Append to short session · Continuous appends | 0.434 / 0.488 （0.410–0.441） | 0.508 / 1.051 （0.468–0.543） | 20 → 20 |
| Append to short session · Save completion | 0.599 / 0.911 （0.481–0.603） | 0.688 / 2.018 （0.687–0.689） | 40 → 44 |

## Other storage scenarios

| Scenario and operation | Before (ms) | After (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Empty database · Restore | 0.099 / 0.116 （0.096–0.103） | 0.105 / 0.160 （0.102–0.107） | — |
| 1 session · Workspace header | 0.103 / 0.122 （0.101–0.119） | 0.108 / 0.311 （0.103–0.112） | — |
| 1 session · Restore | 0.227 / 0.278 （0.218–0.237） | 0.237 / 0.322 （0.211–0.262） | — |
| 1 session · Save draft via general path | 0.478 / 0.693 （0.411–0.506） | 0.437 / 1.001 （0.418–0.552） | 20 → 20 |
| 1 session · Add one byte to the title | 0.473 / 0.984 （0.425–0.481） | 0.436 / 0.624 （0.424–0.565） | 20 → 20 |
| 1 session · Save text only | 0.374 / 0.434 （0.334–0.421） | 0.351 / 0.830 （0.349–0.397） | 12 → 12 |
| 200 sessions · Workspace header | 0.115 / 0.524 （0.113–0.152） | 0.120 / 0.344 （0.113–0.122） | — |
| 200 sessions · Restore | 0.608 / 1.337 （0.599–0.611） | 0.614 / 1.024 （0.608–0.634） | — |
| 200 sessions · Read one page | 0.506 / 0.709 （0.195–0.531） | 0.202 / 0.631 （0.192–0.255） | — |
| 200 sessions · Save draft via general path | 0.558 / 1.036 （0.505–0.598） | 0.557 / 1.012 （0.503–0.573） | 20 → 20 |
| 200 sessions · Add one byte to the title | 0.510 / 0.747 （0.482–0.546） | 0.524 / 0.885 （0.504–0.530） | 20 → 20 |
| 200 sessions · Save text only | 0.644 / 1.112 （0.417–0.903） | 0.457 / 0.871 （0.400–0.583） | 12 → 12 |
| 200 sessions · Change selection | 0.411 / 0.916 （0.373–0.418） | 0.397 / 0.517 （0.360–0.430） | 8 → 8 |
| 1,000 sessions · Workspace header | 0.199 / 0.543 （0.151–0.220） | 0.183 / 0.431 （0.143–0.189） | — |
| 1,000 sessions · Restore | 2.106 / 4.517 （2.043–2.144） | 2.103 / 4.617 （1.983–2.198） | — |
| 1,000 sessions · Read one page | 0.382 / 0.660 （0.283–0.408） | 0.397 / 0.887 （0.325–0.398） | — |
| 1,000 sessions · Save draft via general path | 0.550 / 0.676 （0.535–0.570） | 0.535 / 0.771 （0.478–0.577） | 20 → 20 |
| 1,000 sessions · Add one byte to the title | 0.539 / 0.841 （0.533–0.563） | 0.525 / 0.660 （0.454–0.535） | 20 → 20 |
| 1,000 sessions · Save text only | 0.543 / 1.156 （0.504–0.619） | 0.559 / 1.083 （0.506–0.864） | 12 → 12 |
| 1,000 sessions · Change selection | 0.429 / 0.669 （0.406–0.445） | 0.432 / 0.869 （0.382–0.486） | 8 → 8 |
| 5,000 sessions · Workspace header | 0.282 / 0.455 （0.241–0.317） | 0.296 / 0.600 （0.281–0.386） | — |
| 5,000 sessions · Restore | 14.151 / 31.469 （13.348–15.207） | 15.628 / 30.957 （11.104–18.492） | — |
| 5,000 sessions · Read one page | 0.513 / 1.235 （0.490–0.609） | 0.678 / 0.835 （0.471–0.681） | — |
| 5,000 sessions · Save draft via general path | 0.616 / 1.195 （0.591–0.715） | 0.576 / 0.922 （0.574–0.587） | 20 → 20 |
| 5,000 sessions · Add one byte to the title | 0.569 / 0.879 （0.551–0.589） | 0.529 / 0.923 （0.525–0.540） | 20 → 20 |
| 5,000 sessions · Save text only | 0.730 / 1.836 （0.631–0.780） | 0.792 / 1.615 （0.642–0.944） | 12 → 12 |
| 5,000 sessions · Change selection | 0.467 / 1.130 （0.446–0.471） | 0.448 / 0.692 （0.433–0.481） | 8 → 8 |
| 10,000 sessions · Workspace header | 0.283 / 0.515 （0.280–0.315） | 0.277 / 0.466 （0.223–0.317） | — |
| 10,000 sessions · Restore | 33.436 / 48.658 （28.308–34.846） | 30.270 / 45.297 （21.382–37.514） | — |
| 10,000 sessions · Read one page | 0.614 / 1.463 （0.560–0.691） | 0.497 / 0.840 （0.414–0.583） | — |
| 10,000 sessions · Save draft via general path | 0.615 / 1.169 （0.565–0.648） | 0.589 / 0.770 （0.489–0.609） | 20 → 20 |
| 10,000 sessions · Add one byte to the title | 0.549 / 1.073 （0.544–0.719） | 0.511 / 0.824 （0.434–0.565） | 20 → 20 |
| 10,000 sessions · Save text only | 0.934 / 1.968 （0.792–1.077） | 0.677 / 1.146 （0.524–0.791） | 12 → 12 |
| 10,000 sessions · Change selection | 0.478 / 0.787 （0.462–0.481） | 0.450 / 0.681 （0.369–0.471） | 8 → 8 |
| One 10,000-turn session · Workspace header | 0.105 / 0.227 （0.089–0.107） | 0.107 / 0.204 （0.091–0.207） | — |
| One 10,000-turn session · Restore | 0.273 / 0.339 （0.222–0.285） | 0.271 / 0.389 （0.212–0.358） | — |
| One 10,000-turn session · Read one page | 0.209 / 0.600 （0.189–0.210） | 0.210 / 0.286 （0.191–0.519） | — |
| One 10,000-turn session · Save draft via general path | 0.478 / 0.706 （0.353–0.570） | 0.509 / 0.973 （0.394–0.625） | 20 → 20 |
| One 10,000-turn session · Add one byte to the title | 0.466 / 0.881 （0.380–0.528） | 0.479 / 1.443 （0.352–0.581） | 20 → 20 |
| One 10,000-turn session · Save text only | 0.385 / 0.891 （0.294–0.405） | 0.397 / 0.873 （0.330–0.778） | 12 → 12 |
| Attachments · Workspace header | 0.181 / 0.388 （0.164–0.229） | 0.227 / 0.488 （0.211–0.403） | — |
| Attachments · Restore | 2.469 / 5.051 （2.440–2.564） | 2.670 / 7.116 （2.560–3.397） | — |
| Attachments · Read one page | 0.327 / 0.803 （0.298–0.610） | 0.624 / 1.172 （0.375–0.640） | — |
| Attachments · Save draft via general path | 0.532 / 0.661 （0.508–0.565） | 0.610 / 1.223 （0.568–0.629） | 20 → 20 |
| Attachments · Add one byte to the title | 0.546 / 0.696 （0.455–0.548） | 0.569 / 1.297 （0.569–0.579） | 20 → 20 |
| Attachments · Save text only | 0.502 / 1.192 （0.460–0.730） | 0.813 / 1.255 （0.570–0.835） | 12 → 12 |
| Attachments · Change selection | 0.404 / 0.521 （0.337–0.444） | 0.461 / 0.826 （0.433–0.485） | 8 → 8 |
| Concurrent · Reader 1 | 3.221 / 5.782 （2.812–3.679） | 3.358 / 5.276 （3.102–4.480） | — |
| Concurrent · Reader 2 | 3.734 / 5.331 （2.866–4.527） | 3.450 / 5.374 （3.067–3.613） | — |
| Concurrent · Writer | 5.143 / 5.963 （4.695–5.695） | 5.168 / 5.719 （5.086–5.440） | 20 → 20 |
| File capture · Capture | 176.148 / 210.448 （126.719–179.054） | 179.968 / 222.081 （174.400–181.585） | 176 → 180 |

## Initial writes and resources on reopen

| Scenario and metric | Before optimization | After optimization |
| --- | ---: | ---: |
| Empty database · Final database (MiB) | 0.060 （0.060–0.060） | 0.060 （0.060–0.060） |
| Empty database · Peak RSS on reopen (MiB) | 3.810 （3.800–3.810） | 3.830 （3.810–3.830） |
| 1 session · Initial write (ms) | 6.170 （5.660–8.440） | 5.870 （5.450–7.580） |
| 1 session · Final database (MiB) | 0.070 （0.070–0.070） | 0.070 （0.070–0.070） |
| 1 session · Peak RSS on reopen (MiB) | 4.660 （4.640–4.660） | 4.670 （4.660–4.670） |
| 200 sessions · Initial write (ms) | 26.410 （23.820–39.100） | 30.680 （27.700–44.880） |
| 200 sessions · Final database (MiB) | 2.860 （2.860–2.860） | 2.950 （2.950–2.950） |
| 200 sessions · Peak RSS on reopen (MiB) | 5.520 （5.500–5.520） | 5.530 （5.520–5.630） |
| 1,000 sessions · Initial write (ms) | 135.640 （134.620–144.300） | 139.510 （122.410–149.690） |
| 1,000 sessions · Final database (MiB) | 13.950 （13.950–13.950） | 14.380 （14.380–14.380） |
| 1,000 sessions · Peak RSS on reopen (MiB) | 8.450 （8.420–8.480） | 8.420 （8.420–8.500） |
| 5,000 sessions · Initial write (ms) | 845.210 （815.890–970.480） | 1147.260 （955.990–1195.210） |
| 5,000 sessions · Final database (MiB) | 69.410 （69.410–69.410） | 71.640 （71.640–71.640） |
| 5,000 sessions · Peak RSS on reopen (MiB) | 23.590 （23.340–24.720） | 24.750 （23.130–24.810） |
| 10,000 sessions · Initial write (ms) | 2109.310 （1865.610–2689.120） | 1865.490 （1347.510–2060.780） |
| 10,000 sessions · Final database (MiB) | 138.840 （138.840–138.840） | 143.310 （143.310–143.310） |
| 10,000 sessions · Peak RSS on reopen (MiB) | 39.980 （38.980–40.020） | 39.080 （39.000–40.060） |
| One 10,000-turn session · Initial write (ms) | 117.280 （114.420–126.010） | 161.810 （98.770–224.760） |
| One 10,000-turn session · Final database (MiB) | 13.570 （13.570–13.570） | 14.020 （14.020–14.020） |
| One 10,000-turn session · Peak RSS on reopen (MiB) | 4.780 （4.780–4.780） | 4.800 （4.780–4.810） |
| Append to short session · Initial write (ms) | 4.130 （2.320–4.130） | 4.600 （4.410–25.670） |
| Append to short session · Final database (MiB) | 0.100 （0.100–0.100） | 0.100 （0.100–0.100） |
| Append to short session · Peak RSS on reopen (MiB) | 4.590 （4.590–4.630） | 4.610 （4.610–4.630） |
| Append after 10,000 turns · Initial write (ms) | 113.240 （103.650–150.770） | 118.130 （113.950–156.320） |
| Append after 10,000 turns · Final database (MiB) | 13.600 （13.600–13.600） | 14.050 （14.050–14.050） |
| Append after 10,000 turns · Peak RSS on reopen (MiB) | 4.630 （4.610–4.640） | 4.630 （4.630–4.640） |
| Attachments · Initial write (ms) | 304.960 （262.140–324.550） | 443.290 （353.100–506.400） |
| Attachments · Final database (MiB) | 45.880 （45.880–45.880） | 46.310 （46.310–46.310） |
| Attachments · Peak RSS on reopen (MiB) | 9.660 （9.640–9.670） | 9.670 （9.020–9.670） |
| Concurrent · Final database (MiB) | 13.950 （13.950–13.950） | 14.380 （14.380–14.380） |
| Concurrent · Peak RSS on reopen (MiB) | 8.450 （8.410–8.910） | 8.450 （8.440–8.550） |
| File capture · Final database (MiB) | 18.870 （18.870–18.870） | 18.870 （18.870–18.870） |
| File capture · Peak RSS on reopen (MiB) | 4.590 （4.580–4.610） | 4.630 （4.610–4.640） |

## Reversing test order and measuring index costs

The optimized version was run first for four scenarios: five thousand sessions, attachments, short sessions, and ten thousand rounds of continuation. There were a total of 24 runs, with 0 failures. There was still parallel compilation. The verification times for reuse connections and reconnection were reduced by 90.1% and 47.5%, respectively. In the third round of optimization, there were samples with unusually slow performance. The slowest reuse connection was 64.115 ms, and the slowest reconnection was 168.385 ms. These instances were not excluded from the statistics.

Increased times for short-session appends and attachments did not recur consistently. Initial writes for 5,000 sessions still took 33.4% longer, slowing in all six pairs. To isolate costs, we wrote the synthetic baseline's 50,000 turns separately to two identical new tables in SQLite 3.54.0, with and without a history index, preserving the turn key index. We used separate files, one warmup, and three alternating rounds including transaction commits. Median time was 43.13 ms (42.77–45.34) without the history index and 93.25 ms (91.89–93.93) with it. Adding the index to existing data took 36.50 ms (35.93–37.28). Index maintenance increases bulk write costs. This small experiment covered turns alone, excluding workspace and message records, so it cannot explain all variation in initial full-database writes.

| Scenario and operation | Before (ms) | After (ms) |
| --- | ---: | ---: |
| Append to short session · Start request | 0.692 / 0.856 （0.661–0.700） | 0.642 / 1.336 （0.604–0.669） |
| Append to short session · Validate reused connection | 0.248 / 0.324 （0.242–0.251） | 0.207 / 0.273 （0.202–0.227） |
| Append to short session · Validate reconnection | 0.203 / 0.250 （0.201–0.205） | 0.203 / 0.265 （0.196–0.207） |
| Append to short session · Record binding receipt | 0.421 / 1.004 （0.411–0.460） | 0.388 / 0.750 （0.370–0.398） |
| Append to short session · Record possible execution receipt | 0.407 / 0.579 （0.360–0.449） | 0.381 / 0.474 （0.349–0.411） |
| Append to short session · Write first chunk | 0.634 / 1.288 （0.630–0.670） | 0.575 / 0.740 （0.566–0.605） |
| Append to short session · Continuous appends | 0.479 / 0.573 （0.477–0.518） | 0.458 / 0.818 （0.420–0.479） |
| Append to short session · Save completion | 0.682 / 1.275 （0.641–0.684） | 0.588 / 0.884 （0.573–0.597） |
| Append after 10,000 turns · Start request | 0.813 / 1.158 （0.721–0.818） | 0.764 / 1.563 （0.711–0.768） |
| Append after 10,000 turns · Validate reused connection | 52.172 / 71.532 （49.131–52.376） | 5.173 / 13.097 （5.030–5.662） |
| Append after 10,000 turns · Validate reconnection | 55.306 / 71.434 （49.572–56.273） | 29.027 / 47.785 （28.078–29.490） |
| Append after 10,000 turns · Record binding receipt | 1.001 / 1.933 （0.973–1.011） | 0.795 / 1.437 （0.769–0.856） |
| Append after 10,000 turns · Record possible execution receipt | 0.563 / 0.761 （0.526–0.576） | 0.522 / 0.722 （0.520–0.533） |
| Append after 10,000 turns · Write first chunk | 0.799 / 1.140 （0.755–0.801） | 0.795 / 1.404 （0.761–0.879） |
| Append after 10,000 turns · Continuous appends | 0.496 / 0.641 （0.471–0.498） | 0.464 / 0.555 （0.448–0.472） |
| Append after 10,000 turns · Save completion | 0.704 / 1.447 （0.693–0.718） | 0.724 / 1.708 （0.704–0.724） |

| Scenario and operation | Before (ms) | After (ms) |
| --- | ---: | ---: |
| 5,000 sessions · Initial write | 760.800 （724.520–859.200） | 1015.000 （899.290–1045.670） |
| 5,000 sessions · Save draft via general path | 0.563 / 0.851 （0.559–0.583） | 0.583 / 1.321 （0.568–0.609） |
| Attachments · Initial write | 371.620 （359.760–421.700） | 355.420 （300.640–408.990） |
| Attachments · Save draft via general path | 0.557 / 0.867 （0.557–0.591） | 0.534 / 0.736 （0.488–0.537） |

## Retesting after slow samples

Due to the single-time latency of 168.385 ms during the reverse re-test, the order of restoring the baseline was maintained. After three rounds and 24 tests, there were 0 failures. During this period, parallel compilation was still observed. The maximum single-time latency for re-connection verification in ten thousand rounds was 50.757 ms, while the latency for reused connections was 19.427 ms. For the three groups, a total of nine pairs, the p50 of the two types of verification in ten thousand rounds was lower than that of their respective baselines. The median latency for the first write operation in five thousand sessions decreased from 890.23 ms to 689.13 ms. The optimized range for three rounds was 534.95–1041.35 ms. The variation in the entire database’s write operations was significantly affected by environmental factors. The results of the three groups retained their respective baselines, and no timing was merged.

| Scenario and operation | Before (ms) | After (ms) |
| --- | ---: | ---: |
| Append to short session · Start request | 0.615 / 1.541 （0.503–0.727） | 0.528 / 0.690 （0.501–0.614） |
| Append to short session · Validate reused connection | 0.246 / 0.358 （0.223–0.282） | 0.160 / 0.209 （0.158–0.199） |
| Append to short session · Validate reconnection | 0.195 / 0.512 （0.180–0.203） | 0.170 / 0.236 （0.168–0.194） |
| Append to short session · Record binding receipt | 0.400 / 1.201 （0.363–0.474） | 0.336 / 0.448 （0.324–0.394） |
| Append to short session · Record possible execution receipt | 0.401 / 1.031 （0.355–0.500） | 0.309 / 0.496 （0.299–0.365） |
| Append to short session · Write first chunk | 0.662 / 1.141 （0.534–0.675） | 0.488 / 0.763 （0.484–0.638） |
| Append to short session · Continuous appends | 0.464 / 0.781 （0.351–0.468） | 0.392 / 0.514 （0.379–0.462） |
| Append to short session · Save completion | 0.589 / 1.637 （0.537–0.664） | 0.518 / 0.706 （0.486–0.568） |
| Append after 10,000 turns · Start request | 0.653 / 0.872 （0.570–0.784） | 0.759 / 1.239 （0.613–0.786） |
| Append after 10,000 turns · Validate reused connection | 50.264 / 69.257 （30.753–54.582） | 4.914 / 7.480 （4.548–5.161） |
| Append after 10,000 turns · Validate reconnection | 48.602 / 61.969 （30.655–54.009） | 26.063 / 29.526 （18.991–26.890） |
| Append after 10,000 turns · Record binding receipt | 0.918 / 1.427 （0.788–0.994） | 0.859 / 1.281 （0.665–1.058） |
| Append after 10,000 turns · Record possible execution receipt | 0.525 / 0.987 （0.426–0.536） | 0.503 / 0.703 （0.407–0.507） |
| Append after 10,000 turns · Write first chunk | 0.712 / 0.814 （0.619–0.835） | 0.734 / 0.926 （0.636–0.763） |
| Append after 10,000 turns · Continuous appends | 0.513 / 1.050 （0.430–0.524） | 0.403 / 0.497 （0.377–0.508） |
| Append after 10,000 turns · Save completion | 0.626 / 0.713 （0.541–0.731） | 0.714 / 1.043 （0.612–0.756） |

| Scenario and operation | Before (ms) | After (ms) |
| --- | ---: | ---: |
| 5,000 sessions · Initial write | 890.230 （584.870–890.830） | 689.130 （534.950–1041.350） |
| 5,000 sessions · Save draft via general path | 0.522 / 0.856 （0.500–0.535） | 0.449 / 1.192 （0.437–0.542） |
| Attachments · Initial write | 335.900 （334.280–345.640） | 253.810 （238.880–401.080） |
| Attachments · Save draft via general path | 0.520 / 1.192 （0.519–0.564） | 0.487 / 0.632 （0.410–0.552） |
