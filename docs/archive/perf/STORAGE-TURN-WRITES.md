# Saving requests and recording receipts in a 10,000-turn session

2026-12-30, Native SQLite storage layer, synthetic data.

## Conclusion

Continuing requests in a single session with 10,000 existing turns, **p50 for request start, first chunk write, and completion save fell from 35.327, 36.116, and 35.590 ms to 0.602, 0.646, and 0.579 ms**, about 98% faster. Median p95 values across three runs were 0.740, 0.790, and 0.710 ms. A few slow samples remained, peaking at 3.736, 3.835, and 0.903 ms respectively. Continuous appends to the same reply had a p50 of 0.404 ms.

In the previous three saves, the entire history of the current session was read, and the saved iterations were copied. The 1,024 regression cases before the change only read 359 pages out of 363 pages, which were saved for new requests. Now, for a regular single iteration, only the last iteration of the session is read, and the data is written in the original sequence. The binding and the possibility of executing the receipt registration twice also avoid duplicate loading. The values for p50 were 0.712 and 0.425 ms, respectively. In cases involving retaining history, pending questions, or switching backends, the full verification process can still be carried out.

**The verification step before distribution still takes 30.060 ms**, which is within the same range as the previous 29.165 ms. To support thread recovery and comparison with historical responses, this step still involves reading historical data and constructing a response table based on the identifier of each execution round. The write path still reads from the session directory; therefore, the results from a single session across thousands of rounds cannot be extrapolated to scenarios where thousands of sessions are active simultaneously.

## Cost and verification

- To prevent the reuse of unloaded turn keys, a unique index for turn keys within a session has been added. The write page size for request starts from 32 KiB, increasing to 36 KiB. The first segment and completion storage are maintained at 28 KiB and 40 KiB, respectively. The final database size for ten thousand sessions and one hundred thousand rounds has increased from 137.30 MiB to 138.84 MiB, a decrease of approximately 1.1%. If the existing sub-table databases lack this index, it will be added during the first transaction that requires index-based verification. This one-time cost is not included in the steady-state sampling.
- The volume of the empty database and the short session database increased by more than 10%. After rerunning the test, the comparison between the original bytes and SQLite `dbstat` showed that the empty database increased from 56 to 60 KiB, and the short session database increased from 96 to 100 KiB. Both cases only had an increase of one 4 KiB page in the index. The volume of the main table, as measured using the benchmark, was rounded to 0.01 MiB.
- Each program ran 12 scenarios for 3 rounds each, totaling 72 runs, 0 failures, and 0 unexpected backend launches. A separate migration of a synthetic legacy v17 database with 10,000 sessions took 6.17 seconds. We verified 300,000 messages, the full snapshot, selection, latest drafts, and backup.
- Regression testing covers historical key conflicts, old drafts, supplementary index construction, the receipt phase, as well as transaction rollback after the save operation fails. Additionally, independent connected cache misses are used to constrain these write operations, to avoid using machine speed as a condition for passing the test.

## How to retest

In addition to the optimization of the dashboard and streaming functions in the workspace 7becbc0ba, we first built a baseline using the updated evaluation tool, and then built the optimized version. The same Apple M5 device was used, with 10 cores, 32 GiB of memory, macOS 27.0 arm64, SQLite 3.54.0, Rust 1.101.0, and Bun 1.3.11. Two versions of the application were run in series. The optimized version was run first in each round of evaluation, followed by the baseline version. A total of three rounds were conducted. Each scenario used separate temporary libraries and synthetic data. The `bun run perf:storage stream10 stream10000` command was used to re-test each stage, and `bun run perf:storage` was used to run all 12 scenarios.

Short sessions start with 10 rounds, while long sessions begin with 10,000 rounds. Each initial round includes user input, tool output, and responses. In each round, 23 new requests are completed within the same session, and each request follows these steps.

1. `start`: Persistently pending a request and update the draft.
2. `verify` – Verify the distribution targets and check the number of previous rounds. This read operation still requires preparing the original records for thread recovery and historical responses.
3. `bound` and `possible` are used to record whether the thread has been bound and whether the request has been executed. The backend is simulated using local test code.
4. `first`: Indicates the first save, with a 256-byte response and identification of the execution session. The first request is executed 23 times for the `stream` function. Each time, 256 bytes are added to the same response. After each write operation, open a new connection and verify the text content.
5. The `settle` function also updates the final text, duration, and completion status. After all requests are completed, the process restarts and a comparison is performed on the entire snapshot and the confirmation message.

For each item, the first three samples are warmed up, followed by 20 samples. Hot file caching is included in the database opening and native storage interfaces. Input processing, database closing, and additional assertions are excluded from this calculation. Perform pre-distribution verification using a unified method for database initialization. The results do not include information on interface complexity, front-end serialization, actual model size, network performance, or execution time of tools. The test project uses read-only mode, and does not include the time taken for file capture from the real repository. The medians of each item cannot be directly added together to represent the latency of a single, complete request.

The time consumption for each table is based on the median of the p50 and p95 values for each round, with the p50 range indicated within parentheses. The page count is calculated by multiplying the SQLite cache write count by the page size, excluding the overhead of logging and the file system. The first write, database size, and reopening of the independent process are measured each round, with the median and range listed. Previously, the [Streaming Write Report](STORAGE-STREAMING.md) only measured continuous sampling for individual replies, with only one measurement taken at the beginning and end of each phase. This time, the measurement is based on the same conditions as before.

## Turn persistence and dispatch validation

| Scenario and operation | Before (ms) | After (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Append after 10,000 turns · Start request | 35.327 / 55.925 （34.349–40.188） | 0.602 / 0.740 （0.541–0.625） | 32 → 36 |
| Append after 10,000 turns · Pre-dispatch validation | 29.165 / 48.057 （28.339–31.413） | 30.060 / 30.341 （29.336–31.684） | — |
| Append after 10,000 turns · Record binding receipt | 28.712 / 32.892 （27.885–30.398） | 0.712 / 0.774 （0.613–0.719） | 12 → 12 |
| Append after 10,000 turns · Record possible execution receipt | 28.637 / 30.989 （27.572–29.863） | 0.425 / 0.508 （0.369–0.442） | 8 → 8 |
| Append after 10,000 turns · Write first chunk | 36.116 / 37.598 （34.430–38.593） | 0.646 / 0.790 （0.599–0.743） | 28 → 28 |
| Append after 10,000 turns · Continuous appends | 0.434 / 0.757 （0.387–0.503） | 0.404 / 0.470 （0.358–0.416） | 20 → 20 |
| Append after 10,000 turns · Save completion | 35.590 / 37.842 （34.325–39.209） | 0.579 / 0.710 （0.544–0.604） | 40 → 40 |
| Short Conversation · Request Begins | 0.523 / 0.637 （0.501–0.611） | 0.521 / 0.615 （0.477–0.601） | 32 → 36 |
| Short Conversation · Pre-distribution Verification | 0.179 / 0.223 （0.177–0.215） | 0.186 / 0.230 （0.176–0.189） | — |
| Short Conversation · Registration Binding Receipt | 0.371 / 0.470 （0.362–0.412） | 0.318 / 0.418 （0.302–0.323） | 12 → 12 |
| Short Conversation · Registration may result in a receipt | 0.363 / 0.414 （0.338–0.426） | 0.297 / 0.444 （0.285–0.313） | 8 → 8 |
| Short Conversations · First Paragraph Writing | 0.545 / 0.716 （0.531–0.630） | 0.470 / 0.599 （0.460–0.615） | 28 → 28 |
| Short Conversations · Continuous Additions | 0.412 / 0.511 （0.368–0.483） | 0.387 / 0.472 （0.371–0.402） | 20 → 20 |
| Short Conversation · Completed Save | 0.529 / 0.607 （0.505–0.626） | 0.494 / 0.557 （0.456–0.571） | 40 → 40 |

## Retesting in reverse order

File capture in the main evaluation rose from 80.828 to 96.577 ms, with overlapping three-run ranges. To check order effects, we repeated appends to a 10,000-turn session and file capture, baseline first each round. Across three rounds there were 12 runs and 0 failures. Concurrent Rust compilation was observed during retesting, so these figures are separate. All three write p50 values remained under 0.8 ms and p95 exceeded 1 ms. The slowest request start was 4.501 ms. The file capture difference was inconsistent and establishes neither improvement nor regression.

| Operation | Before (ms) | After (ms) |
| --- | ---: | ---: |
| Request started | 69.182 / 92.778 （54.729–74.133） | 0.780 / 1.431 （0.735–0.823） |
| Write the first paragraph | 70.051 / 97.218 （63.052–92.225） | 0.767 / 1.310 （0.763–0.811） |
| Complete and save | 66.782 / 100.589 （60.810–69.448） | 0.760 / 1.490 （0.700–0.772） |
| Pre-distribution verification | 53.644 / 89.349 （48.688–64.968） | 50.204 / 74.862 （49.570–58.498） |
| File Capture | 185.233 / 241.786 （181.340–189.149） | 179.578 / 225.260 （176.098–187.624） |

## Other storage scenarios

| Scenario and operation | Before (ms) | After (ms) | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Empty database · Restore | 0.091 / 0.115 （0.091–0.103） | 0.091 / 0.100 （0.089–0.091） | — |
| 1 session · Workspace header | 0.087 / 0.116 （0.084–0.087） | 0.084 / 0.116 （0.083–0.084） | — |
| 1 session · Restore | 0.173 / 0.231 （0.162–0.174） | 0.157 / 0.212 （0.155–0.158） | — |
| 1 session · Save draft via general path | 0.335 / 0.535 （0.329–0.407） | 0.328 / 0.401 （0.314–0.335） | 20 → 20 |
| 1 session · Add one byte to the title | 0.358 / 0.705 （0.335–0.389） | 0.329 / 0.387 （0.311–0.343） | 20 → 20 |
| 1 session · Save text only | 0.272 / 0.355 （0.270–0.313） | 0.275 / 0.330 （0.272–0.287） | 12 → 12 |
| 200 sessions · Workspace header | 0.093 / 0.132 （0.088–0.100） | 0.085 / 0.103 （0.084–0.088） | — |
| 200 sessions · Restore | 0.506 / 0.541 （0.491–0.538） | 0.469 / 0.530 （0.465–0.492） | — |
| 200 sessions · Read one page | 0.171 / 0.263 （0.158–0.174） | 0.147 / 0.183 （0.144–0.156） | — |
| 200 sessions · Save draft via general path | 0.416 / 0.534 （0.412–0.420） | 0.374 / 0.437 （0.369–0.391） | 20 → 20 |
| 200 sessions · Add one byte to the title | 0.401 / 0.472 （0.378–0.414） | 0.378 / 0.431 （0.359–0.382） | 20 → 20 |
| 200 sessions · Save text only | 0.350 / 0.483 （0.329–0.356） | 0.307 / 0.388 （0.289–0.317） | 12 → 12 |
| 200 sessions · Change selection | 0.294 / 0.530 （0.278–0.300） | 0.262 / 0.302 （0.258–0.271） | 8 → 8 |
| 1,000 sessions · Workspace header | 0.133 / 0.178 （0.122–0.137） | 0.096 / 0.141 （0.090–0.117） | — |
| 1,000 sessions · Restore | 1.835 / 2.174 （1.806–1.868） | 1.745 / 1.877 （1.707–1.820） | — |
| 1,000 sessions · Read one page | 0.275 / 0.336 （0.255–0.275） | 0.189 / 0.244 （0.165–0.224） | — |
| 1,000 sessions · Save draft via general path | 0.441 / 0.607 （0.409–0.462） | 0.380 / 0.495 （0.359–0.423） | 20 → 20 |
| 1,000 sessions · Add one byte to the title | 0.416 / 0.530 （0.377–0.433） | 0.360 / 0.441 （0.344–0.385） | 20 → 20 |
| 1,000 sessions · Save text only | 0.419 / 0.488 （0.403–0.449） | 0.354 / 0.393 （0.318–0.383） | 12 → 12 |
| 1,000 sessions · Change selection | 0.320 / 0.435 （0.295–0.333） | 0.278 / 0.329 （0.250–0.286） | 8 → 8 |
| 5,000 sessions · Workspace header | 0.176 / 0.264 （0.172–0.219） | 0.168 / 0.247 （0.163–0.200） | — |
| 5,000 sessions · Restore | 9.239 / 9.795 （8.813–9.532） | 9.072 / 9.270 （8.848–9.282） | — |
| 5,000 sessions · Read one page | 0.387 / 0.459 （0.322–0.400） | 0.315 / 0.384 （0.309–0.354） | — |
| 5,000 sessions · Save draft via general path | 0.474 / 0.639 （0.448–0.512） | 0.437 / 0.518 （0.429–0.449） | 20 → 20 |
| 5,000 sessions · Add one byte to the title | 0.456 / 0.545 （0.435–0.470） | 0.421 / 0.499 （0.414–0.432） | 20 → 20 |
| 5,000 sessions · Save text only | 0.508 / 0.546 （0.455–0.524） | 0.444 / 0.479 （0.433–0.483） | 12 → 12 |
| 5,000 sessions · Change selection | 0.352 / 0.424 （0.347–0.360） | 0.319 / 0.372 （0.312–0.358） | 8 → 8 |
| 10,000 sessions · Workspace header | 0.174 / 0.234 （0.168–0.378） | 0.206 / 0.337 （0.203–0.214） | — |
| 10,000 sessions · Restore | 21.797 / 26.212 （17.450–28.727） | 19.556 / 24.650 （18.630–21.075） | — |
| 10,000 sessions · Read one page | 0.358 / 0.441 （0.336–0.500） | 0.372 / 0.742 （0.351–0.386） | — |
| 10,000 sessions · Save draft via general path | 0.455 / 0.546 （0.435–0.713） | 0.463 / 0.725 （0.454–0.474） | 20 → 20 |
| 10,000 sessions · Add one byte to the title | 0.428 / 0.490 （0.418–0.564） | 0.443 / 0.532 （0.404–0.466） | 20 → 20 |
| 10,000 sessions · Save text only | 0.473 / 0.531 （0.454–0.634） | 0.493 / 0.740 （0.470–0.524） | 12 → 12 |
| 10,000 sessions · Change selection | 0.328 / 0.378 （0.321–0.535） | 0.350 / 0.577 （0.340–0.361） | 8 → 8 |
| One 10,000-turn session · Workspace header | 0.082 / 0.092 （0.082–0.099） | 0.083 / 0.099 （0.082–0.086） | — |
| One 10,000-turn session · Restore | 0.194 / 0.270 （0.192–0.248） | 0.201 / 0.246 （0.190–0.206） | — |
| One 10,000-turn session · Read one page | 0.178 / 0.208 （0.174–0.197） | 0.176 / 0.201 （0.172–0.179） | — |
| One 10,000-turn session · Save draft via general path | 0.354 / 0.447 （0.344–0.416） | 0.360 / 0.432 （0.339–0.385） | 20 → 20 |
| One 10,000-turn session · Add one byte to the title | 0.356 / 0.440 （0.337–0.409） | 0.353 / 0.390 （0.337–0.404） | 20 → 20 |
| One 10,000-turn session · Save text only | 0.304 / 0.408 （0.278–0.345） | 0.294 / 0.362 （0.284–0.315） | 12 → 12 |
| Attachments · Workspace header | 0.093 / 0.120 （0.092–0.126） | 0.113 / 0.170 （0.094–0.119） | — |
| Attachments · Restore | 2.089 / 2.174 （2.035–2.220） | 2.117 / 2.237 （2.070–2.199） | — |
| Attachments · Read one page | 0.199 / 0.277 （0.189–0.259） | 0.246 / 0.354 （0.189–0.311） | — |
| Attachments · Save draft via general path | 0.390 / 0.460 （0.383–0.435） | 0.425 / 0.488 （0.405–0.433） | 20 → 20 |
| Attachments · Add one byte to the title | 0.372 / 0.474 （0.369–0.428） | 0.409 / 0.451 （0.395–0.419） | 20 → 20 |
| Attachments · Save text only | 0.349 / 0.408 （0.340–0.385） | 0.393 / 0.507 （0.361–0.420） | 12 → 12 |
| Attachments · Change selection | 0.280 / 0.305 （0.263–0.311） | 0.302 / 0.366 （0.289–0.317） | 8 → 8 |
| Concurrent · Reader 1 | 2.334 / 3.207 （2.328–2.574） | 2.292 / 2.637 （2.248–2.999） | — |
| Concurrent · Reader 2 | 2.348 / 3.053 （2.337–2.534） | 2.312 / 2.581 （2.254–2.688） | — |
| Concurrent · Writer | 4.426 / 4.704 （4.399–4.485） | 4.457 / 4.774 （4.398–4.723） | 20 → 20 |
| File capture · Capture | 80.828 / 85.012 （80.680–102.803） | 96.577 / 101.241 （85.076–102.173） | 172 → 176 |

## Initial writes and resources on reopen

| Scenario and metric | Before optimization | After optimization |
| --- | ---: | ---: |
| Empty database · Final database (MiB) | 0.050 （0.050–0.050） | 0.060 （0.060–0.060） |
| Empty database · Peak RSS on reopen (MiB) | 3.690 （3.670–3.690） | 3.750 （3.730–3.750） |
| 1 session · Initial write (ms) | 2.450 （2.100–4.230） | 2.230 （2.130–2.540） |
| 1 session · Final database (MiB) | 0.070 （0.070–0.070） | 0.070 （0.070–0.070） |
| 1 session · Peak RSS on reopen (MiB) | 4.560 （4.550–4.630） | 4.590 （4.580–4.590） |
| 200 sessions · Initial write (ms) | 22.110 （21.310–23.440） | 20.170 （19.330–20.700） |
| 200 sessions · Final database (MiB) | 2.820 （2.820–2.820） | 2.860 （2.860–2.860） |
| 200 sessions · Peak RSS on reopen (MiB) | 5.450 （5.420–5.450） | 5.450 （5.450–5.450） |
| 1,000 sessions · Initial write (ms) | 95.680 （91.280–102.010） | 91.250 （85.880–95.610） |
| 1,000 sessions · Final database (MiB) | 13.800 （13.800–13.800） | 13.950 （13.950–13.950） |
| 1,000 sessions · Peak RSS on reopen (MiB) | 8.330 （8.310–8.330） | 8.310 （8.310–8.330） |
| 5,000 sessions · Initial write (ms) | 460.730 （456.620–534.370） | 524.270 （478.160–543.630） |
| 5,000 sessions · Final database (MiB) | 68.640 （68.640–68.640） | 69.410 （69.410–69.410） |
| 5,000 sessions · Peak RSS on reopen (MiB) | 22.920 （22.890–24.610） | 22.890 （22.880–22.890） |
| 10,000 sessions · Initial write (ms) | 1152.430 （990.830–1477.010） | 1117.000 （1064.750–1211.960） |
| 10,000 sessions · Final database (MiB) | 137.300 （137.300–137.300） | 138.840 （138.840–138.840） |
| 10,000 sessions · Peak RSS on reopen (MiB) | 38.780 （38.770–39.280） | 38.860 （38.840–38.890） |
| One 10,000-turn session · Initial write (ms) | 95.440 （93.850–111.930） | 87.000 （85.720–89.640） |
| One 10,000-turn session · Final database (MiB) | 13.400 （13.400–13.400） | 13.570 （13.570–13.570） |
| One 10,000-turn session · Peak RSS on reopen (MiB) | 4.750 （4.730–4.750） | 4.770 （4.750–4.780） |
| Short Conversation · First Write ms | 3.040 （2.610–3.840） | 2.660 （2.410–3.300） |
| Short Conversations · Final Database MiB | 0.090 （0.090–0.090） | 0.100 （0.100–0.100） |
| Short Conversation · Reopen Peak RSS MiB | 4.500 （4.480–4.530） | 4.550 （4.550–4.580） |
| Append after 10,000 turns · Initial write (ms) | 83.640 （75.420–93.890） | 85.940 （84.680–87.940） |
| Append after 10,000 turns · Final database (MiB) | 13.430 （13.430–13.430） | 13.600 （13.600–13.600） |
| Append after 10,000 turns · Peak RSS on reopen (MiB) | 4.560 （4.530–4.580） | 4.580 （4.580–4.590） |
| Attachments · Initial write (ms) | 233.890 （227.200–261.170） | 243.530 （241.260–244.420） |
| Attachments · Final database (MiB) | 45.730 （45.730–45.730） | 45.880 （45.880–45.880） |
| Attachments · Peak RSS on reopen (MiB) | 9.550 （9.550–9.560） | 9.630 （9.610–9.640） |
| Concurrent · Final database (MiB) | 13.800 （13.800–13.800） | 13.950 （13.950–13.950） |
| Concurrent · Peak RSS on reopen (MiB) | 8.280 （8.270–8.300） | 8.390 （8.390–8.910） |
| File capture · Final database (MiB) | 18.860 （18.860–18.860） | 18.870 （18.870–18.870） |
| File capture · Peak RSS on reopen (MiB) | 4.530 （4.520–4.530） | 4.580 （4.560–4.660） |
