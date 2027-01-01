# Retesting split-table storage and streaming writes in long sessions · 2026-12-30

**Keep SQLite and the existing split-table design.** In a session with 10,000 turns, native save time for repeated updates to one reply fell from 34.259 ms to 0.389 ms, roughly 1/88 of the original. The p95 fell from 35.551 ms to 0.469 ms and pages written from 32 KiB to 20 KiB. With the fix, median continuous write times at 10 and 10,000 turns differed by 0.006 ms.

The initial request save, first chunk write, and completion acknowledgment still use the general save path. For 10,000 turns they took 39.842, 36.731, and 35.728 ms respectively. This optimization eliminates repeated history reads and copies only for subsequent continuous writes. Background sessions, concurrent changes to multiple messages, tool steps, or parallel generation across sessions may fall back to the general path. Very long single replies, real window frame rates, and live model latency were untested.

Recovery for 10,000 sessions changed from 18.165 ms to 19.820 ms with overlapping three-run ranges. A general draft save took 0.438 ms, saving draft text alone took 0.481 ms, and adding one byte to a title took 0.419 ms. The final database was 137.30 MiB. Median peak RSS on reopening was 38.77 MiB. The results support keeping the current architecture. If long sessions show noticeable delays, first trace history reads at request start, first chunk, and completion, along with patch construction in the frontend.

## Verification and anomalies

- There are 12 scenarios, with each version alternating in three rounds, totaling 72 times. There were 0 failures, and 0 backend starts. Pre-run and debugging samples were not included in the analysis. The first full check encountered a disk shortage; after cleaning up the working directory and rebuilding the cache, the check was rerun. Formal measurement and full check processes ran concurrently.
- With 10 turns, completion saves slowed in all three pairs by 0.072 ms overall. After reversing the order, 12 of 15 additional pairs were slower. The median rose from 0.494 ms to 0.523 ms, about 5.9%. Completion saves still merge the latest version and validate receipts. Short sessions show a small additional cost. An increase above 10% did not recur consistently.
- For the 10,000-turn streaming group the three-run median for initial database creation changed from 79.49 ms to 98.82 ms. In three reversed pairs, medians were 77.49 ms and 77.60 ms with only one slower pair. Continuous saves in reverse order took 34.925 ms and 0.389 ms. Retest results are separate from the main table.
- Another upgrade using the old database with 10,000 sessions was performed. The single database migration took 4.614 seconds. The verification passed for complete snapshots, message count, active sessions, drafts, and backups from older versions.
- The use of a temporary SQLite library was confirmed, ensuring that automatic saving of text after permission downgrade, subsequent saves, and reopening are functioning properly. The local execution endpoint loaded the first round of output during the 22nd round, verifying the number of 44 messages, historical boundaries, current responses, and final saves. The interface-free workspace was tested 30 times, covering operations such as searching, switching, scrolling, inputting, and automatic saving—all passed successfully. The above function checks do not contribute to performance statistics.

## Measurement definitions and retest

This iteration is based on the existing split-table implementation in the workspace, represented by the code 7becbc0ba. Before making changes, we first added the same streaming evaluation fixtures, saved the independent executable file for the release, and then built the fixed version. Both sides use SQLite separate tables and lazy loading. A comparison of the historical snapshots of the old version and the new version can be found in [Evaluation before and after table separation](STORAGE-MESSAGES.md).

On Apple M5, 10-core, 32 GiB, macOS 27.0 arm64, SQLite 3.54.0, Rust 1.101.0, and Bun 1.3.11, the operations are performed in the order of "fixed" and "before fixing", with three cycles each. Each scenario uses a separate temporary directory. Each operation is warmed up 3 times and sampled 20 times. The hot file cache is included, as well as new connections and native storage interfaces. Input construction, database closure, verification, front-end serialization, window rendering, and model waiting are excluded. The number of pages written to the SQLite cache is multiplied by the page size; this does not include log or file system overhead. The RSS comes from another process, which is re-opened for read-only purposes.

Each regular session consists of 10 rounds, with each round including user input, tool records, and responses. A total of 100,000 sessions are processed, resulting in 300,000 message records. The recovery reads the directory and the last 20 rounds of the current session. The selection and reading of another session’s data are time-separated. General save retains the draft patches submitted for each individual session, while the text is saved separately via the text update interface. The 603.167 ms in the old report corresponds to the entire database saved before the sub-table creation. The text saved in the old version is 0.787 ms.

In a streaming group, when a single session has 10 or 10,000 rounds, a new read-only request is added. A local simulation of the registration process is performed. The same message is repeated 23 times, each time with 256 bytes, totaling 5,888 bytes. Each time the session is re-opened, the text of the message is checked. After verification, a comparison is made between the entire snapshot and the results of the registration process. The first segment is a sample for warmup purposes; it is listed separately to avoid missing the overhead associated with message creation. Only in the last message, when the text and time parameters change, the current round can be read-only, and the message and version can be updated. If conditions such as the session, request, tool, or registration status do not meet the requirements, the process will still proceed with the general saving mechanism.

You can run all scenarios using `bun run perf:storage`, or specifically test streaming write operations with `bun run perf:storage stream10 stream10000`. Special checks include allowing concurrent reads only to see the complete version, checking each attachment individually, capturing and deduplicating files, and re-running comparisons. All times are measured in milliseconds. Continuous operations are listed as the median of the third round / the median of the 95th percentile, with the ranges of the 50th percentile being indicated within parentheses. Single-item operations are listed as the median and ranges of the third round.

## Continuous writes and overhead at start and completion

| Scenario and operation | Before fix (ms) | After fix (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| 10 rounds of follow-up writing · continuous additional replies | 0.489 / 0.569 （0.484–0.516） | 0.383 / 0.431 （0.369–0.411） | 32 → 20 |
| Append after 10,000 turns · Append to reply continuously | 34.259 / 35.551 （34.187–34.608） | 0.389 / 0.469 （0.386–0.409） | 32 → 20 |

For the following three items, one value will be selected per round. “start” refers to saving the new request; the first segment of this value includes information about the first iteration of replies and updates. “settle” refers to confirming the completion and clearing the receipts.

| Scenario and operation | Before fix (ms) | After fix (ms) |
| --- | ---: | ---: |
| 10 rounds of follow-up writing · start | 0.672 （0.605–0.800） | 0.647 （0.642–0.674） |
| 10 rounds of follow-up writing · First paragraph | 0.518 （0.488–0.566） | 0.538 （0.500–0.555） |
| 10 rounds of follow-up writing · settle | 0.446 （0.432–0.484） | 0.518 （0.506–0.531） |
| Append after 10,000 turns · start | 38.397 （38.270–42.634） | 39.842 （39.251–41.263） |
| Append after 10,000 turns · First chunk | 34.697 （34.305–38.378） | 36.731 （35.336–37.133） |
| Append after 10,000 turns · settle | 34.162 （33.980–35.690） | 35.728 （34.902–36.360） |

## Retesting storage scenarios

The attachment group consists of a thousand sessions, each accompanied by 32 KiB of text. The concurrent group also consists of a thousand sessions, with two read connections and one write connection starting simultaneously. The workspace capture group modifies 1,024 16 KiB files and one of the 3 small files each time it processes a change. This includes Git checks and file reading.

| Scenario and operation | Before fix (ms) | After fix (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Empty database · Restore | 0.091 / 0.131 （0.089–0.266） | 0.091 / 0.105 （0.090–0.093） | — |
| 1 session · Workspace header | 0.086 / 0.116 （0.083–0.097） | 0.084 / 0.128 （0.082–0.086） | — |
| 1 session · Restore | 0.169 / 0.228 （0.160–0.184） | 0.159 / 0.199 （0.158–0.163） | — |
| 1 session · Save draft via general path | 0.360 / 0.441 （0.332–0.403） | 0.326 / 0.415 （0.324–0.342） | 20 → 20 |
| 1 session · Add one byte to the title | 0.350 / 0.421 （0.328–0.378） | 0.334 / 0.400 （0.331–0.335） | 20 → 20 |
| 1 session · Save draft text only | 0.294 / 0.362 （0.270–0.304） | 0.271 / 0.318 （0.267–0.280） | 12 → 12 |
| 200 sessions · Workspace header | 0.086 / 0.118 （0.084–0.088） | 0.086 / 0.141 （0.083–0.086） | — |
| 200 sessions · Restore | 0.486 / 0.542 （0.469–0.509） | 0.476 / 0.530 （0.465–0.484） | — |
| 200 sessions · Load one page | 0.151 / 0.193 （0.148–0.159） | 0.150 / 0.170 （0.145–0.152） | — |
| 200 sessions · Save draft via general path | 0.390 / 0.473 （0.358–0.397） | 0.369 / 0.496 （0.368–0.371） | 20 → 20 |
| 200 sessions · Add one byte to the title | 0.373 / 0.488 （0.349–0.396） | 0.372 / 0.462 （0.370–0.374） | 20 → 20 |
| 200 sessions · Save draft text only | 0.324 / 0.369 （0.299–0.339） | 0.303 / 0.358 （0.299–0.309） | 12 → 12 |
| 200 sessions · Change selection | 0.270 / 0.338 （0.254–0.274） | 0.259 / 0.314 （0.254–0.261） | 8 → 8 |
| 1,000 sessions · Workspace header | 0.096 / 0.138 （0.092–0.108） | 0.097 / 0.140 （0.095–0.101） | — |
| 1,000 sessions · Restore | 1.751 / 1.890 （1.747–1.799） | 1.771 / 1.864 （1.757–1.773） | — |
| 1,000 sessions · Load one page | 0.190 / 0.309 （0.181–0.233） | 0.211 / 0.281 （0.191–0.227） | — |
| 1,000 sessions · Save draft via general path | 0.399 / 0.440 （0.384–0.430） | 0.412 / 0.471 （0.403–0.414） | 20 → 20 |
| 1,000 sessions · Add one byte to the title | 0.391 / 0.442 （0.366–0.395） | 0.392 / 0.445 （0.380–0.415） | 20 → 20 |
| 1,000 sessions · Save draft text only | 0.358 / 0.445 （0.344–0.383） | 0.378 / 0.440 （0.351–0.382） | 12 → 12 |
| 1,000 sessions · Change selection | 0.283 / 0.309 （0.267–0.291） | 0.294 / 0.363 （0.284–0.295） | 8 → 8 |
| 5,000 sessions · Workspace header | 0.171 / 0.220 （0.167–0.189） | 0.169 / 0.198 （0.155–0.170） | — |
| 5,000 sessions · Restore | 8.971 / 9.772 （8.918–9.167） | 8.818 / 9.365 （8.653–9.002） | — |
| 5,000 sessions · Load one page | 0.379 / 0.451 （0.349–0.387） | 0.323 / 0.386 （0.316–0.335） | — |
| 5,000 sessions · Save draft via general path | 0.456 / 0.594 （0.450–0.481） | 0.451 / 0.536 （0.443–0.451） | 20 → 20 |
| 5,000 sessions · Add one byte to the title | 0.439 / 0.542 （0.438–0.460） | 0.435 / 0.503 （0.419–0.438） | 20 → 20 |
| 5,000 sessions · Save draft text only | 0.492 / 0.589 （0.467–0.497） | 0.469 / 0.516 （0.460–0.473） | 12 → 12 |
| 5,000 sessions · Change selection | 0.348 / 0.399 （0.335–0.355） | 0.331 / 0.373 （0.318–0.337） | 8 → 8 |
| 10,000 sessions · Workspace header | 0.204 / 0.229 （0.170–0.211） | 0.187 / 0.259 （0.185–0.189） | — |
| 10,000 sessions · Restore | 18.165 / 19.620 （17.816–21.498） | 19.820 / 23.239 （17.852–20.408） | — |
| 10,000 sessions · Load one page | 0.389 / 0.540 （0.359–0.444） | 0.368 / 0.406 （0.363–0.393） | — |
| 10,000 sessions · Save draft via general path | 0.462 / 0.581 （0.460–0.485） | 0.438 / 0.528 （0.426–0.458） | 20 → 20 |
| 10,000 sessions · Add one byte to the title | 0.428 / 0.542 （0.428–0.471） | 0.419 / 0.491 （0.412–0.451） | 20 → 20 |
| 10,000 sessions · Save draft text only | 0.496 / 0.595 （0.480–0.497） | 0.481 / 0.517 （0.475–0.514） | 12 → 12 |
| 10,000 sessions · Change selection | 0.354 / 0.394 （0.352–0.357） | 0.346 / 0.386 （0.324–0.353） | 8 → 8 |
| One 10,000-turn session · Workspace header | 0.083 / 0.092 （0.082–0.086） | 0.083 / 0.098 （0.083–0.085） | — |
| One 10,000-turn session · Restore | 0.192 / 0.242 （0.192–0.200） | 0.196 / 0.237 （0.194–0.200） | — |
| One 10,000-turn session · Load one page | 0.171 / 0.194 （0.171–0.178） | 0.174 / 0.187 （0.172–0.174） | — |
| One 10,000-turn session · Save draft via general path | 0.332 / 0.432 （0.319–0.354） | 0.349 / 0.397 （0.333–0.358） | 20 → 20 |
| One 10,000-turn session · Add one byte to the title | 0.346 / 0.412 （0.323–0.346） | 0.340 / 0.425 （0.329–0.352） | 20 → 20 |
| One 10,000-turn session · Save draft text only | 0.278 / 0.341 （0.274–0.291） | 0.283 / 0.324 （0.281–0.286） | 12 → 12 |
| Attachments · Workspace header | 0.096 / 0.158 （0.095–0.126） | 0.098 / 0.147 （0.096–0.108） | — |
| Attachments · Restore | 2.103 / 2.234 （2.096–2.204） | 2.082 / 2.218 （2.076–2.110） | — |
| Attachments · Load one page | 0.215 / 0.290 （0.199–0.367） | 0.216 / 0.274 （0.181–0.217） | — |
| Attachments · Save draft via general path | 0.403 / 0.478 （0.392–0.450） | 0.414 / 0.457 （0.406–0.440） | 20 → 20 |
| Attachments · Add one byte to the title | 0.388 / 0.566 （0.375–0.435） | 0.399 / 0.465 （0.389–0.417） | 20 → 20 |
| Attachments · Save draft text only | 0.368 / 0.447 （0.365–0.452） | 0.379 / 0.465 （0.369–0.396） | 12 → 12 |
| Attachments · Change selection | 0.290 / 0.323 （0.285–0.320） | 0.288 / 0.336 （0.282–0.310） | 8 → 8 |
| Concurrency · Read Connection One | 2.272 / 2.402 （2.242–2.604） | 2.300 / 2.472 （2.197–2.370） | — |
| Concurrency · Reader Connection Two | 2.272 / 2.367 （2.247–2.597） | 2.292 / 2.466 （2.226–2.369） | — |
| Concurrency · Write Connection | 4.429 / 4.533 （4.427–4.646） | 4.459 / 4.649 （4.419–4.472） | 20 → 20 |
| Work Area Capture · Capture | 84.948 / 88.386 （81.043–88.478） | 83.572 / 88.748 （82.743–89.999） | 172 → 172 |

## Database creation and reopening in a separate process

| Scenario and metric | Before the fix | Fixed |
| --- | ---: | ---: |
| Empty database · Final database (MiB) | 0.050 （0.050–0.050） | 0.050 （0.050–0.050） |
| Empty database · Peak RSS on reopen (MiB) | 3.690 （3.670–3.690） | 3.800 （3.800–3.800） |
| 1 session · Initial write (ms) | 2.620 （2.320–3.470） | 2.210 （2.000–3.210） |
| 1 session · Final database (MiB) | 0.070 （0.070–0.070） | 0.070 （0.070–0.070） |
| 1 session · Peak RSS on reopen (MiB) | 4.440 （4.420–4.470） | 4.590 （4.590–4.610） |
| 200 sessions · Initial write (ms) | 19.810 （18.290–22.660） | 18.820 （18.750–19.210） |
| 200 sessions · Final database (MiB) | 2.820 （2.820–2.820） | 2.820 （2.820–2.820） |
| 200 sessions · Peak RSS on reopen (MiB) | 5.250 （5.250–5.280） | 5.500 （5.480–5.520） |
| 1,000 sessions · Initial write (ms) | 86.020 （84.490–93.560） | 92.370 （90.280–107.360） |
| 1,000 sessions · Final database (MiB) | 13.800 （13.800–13.800） | 13.800 （13.800–13.800） |
| 1,000 sessions · Peak RSS on reopen (MiB) | 8.110 （8.090–8.140） | 8.380 （8.340–8.390） |
| 5,000 sessions · Initial write (ms) | 449.660 （445.400–484.740） | 456.050 （436.080–469.930） |
| 5,000 sessions · Final database (MiB) | 68.640 （68.640–68.640） | 68.640 （68.640–68.640） |
| 5,000 sessions · Peak RSS on reopen (MiB) | 22.660 （22.610–22.720） | 22.950 （22.860–22.980） |
| 10,000 sessions · Initial write (ms) | 1033.130 （988.540–1066.520） | 1025.390 （1023.600–1030.650） |
| 10,000 sessions · Final database (MiB) | 137.300 （137.300–137.300） | 137.300 （137.300–137.300） |
| 10,000 sessions · Peak RSS on reopen (MiB) | 38.530 （38.500–38.550） | 38.770 （38.750–41.640） |
| One 10,000-turn session · Initial write (ms) | 78.690 （75.350–79.560） | 77.160 （77.020–77.590） |
| One 10,000-turn session · Final database (MiB) | 13.400 （13.400–13.400） | 13.400 （13.400–13.400） |
| One 10,000-turn session · Peak RSS on reopen (MiB) | 4.610 （4.580–4.630） | 4.770 （4.750–4.800） |
| 10 rounds of follow-up writing · First write in ms | 2.430 （2.350–2.510） | 2.280 （2.250–2.740） |
| 10 rounds of subsequent writing · Final library MiB | 0.080 （0.080–0.080） | 0.080 （0.080–0.080） |
| 10 rounds of follow-up writing · Reopen peak RSS MiB | 4.470 （4.470–4.520） | 4.670 （4.660–4.690） |
| Append after 10,000 turns · Initial write (ms) | 79.490 （74.770–93.450） | 98.820 （92.960–107.900） |
| Append after 10,000 turns · Final database (MiB) | 13.420 （13.420–13.420） | 13.420 （13.420–13.420） |
| Append after 10,000 turns · Peak RSS on reopen (MiB) | 4.610 （4.580–4.630） | 4.810 （4.810–4.830） |
| Attachments · Initial write (ms) | 238.080 （227.800–239.860） | 237.780 （231.280–239.940） |
| Attachments · Final database (MiB) | 45.730 （45.730–45.730） | 45.730 （45.730–45.730） |
| Attachments · Peak RSS on reopen (MiB) | 9.390 （9.380–9.390） | 9.560 （9.550–9.630） |
| Concurrent · Final database (MiB) | 13.800 （13.800–13.800） | 13.800 （13.800–13.800） |
| Concurrent · Peak RSS on reopen (MiB) | 8.080 （8.060–8.560） | 8.300 （8.300–8.380） |
| Work Area Capture · Final Library MiB | 18.860 （18.860–18.860） | 18.860 （18.860–18.860） |
| Workspace Capture · Reopen Peak RSS MiB | 4.360 （4.360–4.360） | 4.550 （4.530–4.580） |
