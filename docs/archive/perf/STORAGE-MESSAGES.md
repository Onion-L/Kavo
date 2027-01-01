# Kavo storage before and after separating messages into their own table · 2026-12-30

**With a synthetic database of 10,000 sessions, 100,000 turns, and 300,000 message records, adding one byte to a title reduced page writes from 119.7 MiB to 20 KiB. Peak memory on reopen fell from 632.03 MiB to 38.69 MiB.** Recovery cost increased slightly for small databases. Initial writes now create separate records for sessions, turns, and messages. At 10,000 sessions the initial write took about 45% longer and the initial size grew by about 15%.

## Method

Use the original version of the storage and the same set of synthesis data on the local workspace 7becbc0ba. Save the independent release builds before and after the changes. The machine is an Apple M5, 10-core, 32 GiB, running macOS 27.0 arm64, with SQLite 3.54.0, Rust 1.101.0, and Bun 1.3.11. Separate directories and hot file caches are used, with three rounds of processing, alternating between the changed and unchanged states. Each operation is warmed up 3 times and sampled 20 times per round. The timing includes the opening of the database; input construction and database closure are excluded from the calculation. Two rounds of development trials are not included in the summary.

By default, each session undergoes 10 rounds of processing, with each round including user messages, tool records, and responses. For version upgrades, the entire database is restored; for version updates, only the last 20 rounds of the current session are restored. For simple switching, only the saved options are counted, and the time taken to load one page is also listed. Both fixed-length modifications and title expansion use the common saving interfaces of the corresponding version. Each title is incremented by one ASCII character at a time. After three rounds of processing, if no failures occur, the execution process is considered successful. If 0 failures are encountered during the comparison, the execution process is considered successful as well.

## Main results

The time unit is milliseconds. Each interval represents the median of the third-order P50 values, as well as the median of the fifth-order P95 values. The ranges indicated in parentheses represent the respective P50 values for each interval. The arrow points from the previous position to the subsequent position. For writing pages, the page count is multiplied by the page size for caching purposes, excluding the overhead associated with logging and the file system.

| Scenario and operation | Previous version | After the changes | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| Empty database · Restore | 0.083 / 0.109 （0.081–0.087） | 0.090 / 0.102 （0.089–0.193） | — |
| 1 · Restore | 0.134 / 0.168 （0.128–0.161） | 0.159 / 0.197 （0.155–0.226） | — |
| 1 · Fixed-length edit | 0.374 / 0.446 （0.364–0.494） | 0.334 / 0.452 （0.332–0.471） | 16 → 20 |
| 1 · Extend title | 0.450 / 0.566 （0.394–0.522） | 0.335 / 0.360 （0.334–0.451） | 32 → 20 |
| 200 · Restore | 5.822 / 8.843 （5.649–8.943） | 0.500 / 0.588 （0.477–0.588） | — |
| 200 · Fixed-length edit | 11.383 / 14.040 （10.866–20.222） | 0.404 / 0.481 （0.358–0.520） | 28 → 20 |
| 200 · Extend title | 14.196 / 16.957 （13.572–29.683） | 0.395 / 0.515 （0.367–0.516） | 2464 → 20 |
| 200 · Load one page | — | 0.159 / 0.213 （0.147–0.195） | — |
| 1,000 · Restore | 30.592 / 34.395 （28.900–52.453） | 1.795 / 1.896 （1.728–2.047） | — |
| 1,000 · Fixed-length edit | 57.477 / 66.725 （53.231–92.195） | 0.391 / 0.481 （0.387–0.527） | 44 → 20 |
| 1,000 · Extend title | 69.051 / 76.427 （67.100–121.237） | 0.391 / 0.419 （0.388–0.496） | 12244 → 20 |
| 1,000 · Load one page | — | 0.196 / 0.316 （0.164–0.370） | — |
| 5,000 · Restore | 147.602 / 157.765 （144.250–202.300） | 9.020 / 9.473 （8.777–15.556） | — |
| 5,000 · Fixed-length edit | 271.244 / 303.640 （265.371–403.717） | 0.453 / 0.493 （0.427–0.620） | 148 → 20 |
| 5,000 · Extend title | 339.418 / 362.891 （331.421–426.486） | 0.425 / 0.501 （0.414–0.607） | 61288 → 20 |
| 5,000 · Load one page | — | 0.325 / 0.449 （0.302–0.612） | — |
| 10,000 · Restore | 339.897 / 491.802 （304.599–420.586） | 18.052 / 20.382 （18.047–58.057） | — |
| 10,000 · Fixed-length edit | 603.167 / 950.319 （585.720–897.079） | 0.459 / 0.575 （0.442–0.625） | 276 → 20 |
| 10,000 · Extend title | 771.974 / 1267.264 （706.212–863.963） | 0.444 / 0.560 （0.407–0.686） | 122588 → 20 |
| 10,000 · Load one page | — | 0.362 / 0.421 （0.359–0.616） | — |
| One 10,000-turn session · Restore | 33.104 / 40.480 （27.551–48.712） | 0.194 / 0.252 （0.192–0.273） | — |
| One 10,000-turn session · Fixed-length edit | 61.254 / 73.170 （50.970–89.472） | 0.357 / 0.432 （0.332–0.475） | 16 → 20 |
| One 10,000-turn session · Extend title | 77.067 / 89.151 （66.675–111.032） | 0.348 / 0.389 （0.334–0.457） | 11888 → 20 |
| One 10,000-turn session · Load one page | — | 0.174 / 0.245 （0.172–0.207） | — |
| Attachments · Restore | 33.825 / 40.991 （29.657–47.689） | 2.262 / 2.560 （2.108–2.527） | — |
| Attachments · Fixed-length edit | 67.219 / 76.091 （55.237–99.924） | 0.443 / 0.672 （0.393–0.540） | 44 → 20 |
| Attachments · Extend title | 77.956 / 98.871 （68.923–109.718） | 0.420 / 0.572 （0.392–0.550） | 12368 → 20 |
| Attachments · Load one page | — | 0.294 / 0.573 （0.182–0.501） | — |

## Initial writes and memory on reopen

The initial database and the final database are measured after the first write and after all changes have been completed. The peak value of reopening is the maximum permanent memory that can be read-only for an independent process. The median value is taken from the table, which is the median of three measurements.

| Session | First writing in ms | Initial Library MiB | Final Library MiB | Reopen peak MiB |
| --- | ---: | ---: | ---: | ---: |
| 1 | 2.01 → 3.79 | 0.04 → 0.07 | 0.05 → 0.07 | 4.36 → 4.53 |
| 200 | 14.61 → 18.74 | 2.41 → 2.82 | 4.79 → 2.82 | 19.06 → 5.41 |
| 1,000 | 60.04 → 91.55 | 11.97 → 13.80 | 23.88 → 13.80 | 69.09 → 8.23 |
| 5,000 | 304.59 → 449.66 | 59.85 → 68.64 | 119.50 → 68.64 | 319.23 → 22.88 |
| 10,000 | 756.04 → 1098.98 | 119.71 → 137.30 | 239.04 → 137.30 | 632.03 → 38.69 |
| One 10,000-turn session | 101.03 → 126.88 | 11.61 → 13.40 | 23.19 → 13.40 | 60.98 → 4.72 |
| Attachments | 235.55 → 253.09 | 43.90 → 45.73 | 55.92 → 45.73 | 69.84 → 9.47 |

## Independent writes and stress scenarios

The attachment group uses 1,000 sessions, with each session containing a 32 KiB text file. The concurrent group uses 1,000 sessions, two independent read connections, and one write connection. The file group makes sequential modifications to 1,024 16 KiB files and one of the 3 small files. The timing includes version checking, file reading, and capture.

| Scenario and operation | Previous version | After the changes | Pages written (KiB) |
| --- | ---: | ---: | ---: |
| 1 · Save draft only | 0.292 / 0.402 （0.274–0.333） | 0.288 / 0.348 （0.275–0.373） | 12 → 12 |
| 200 · Save draft only | 0.553 / 1.363 （0.540–1.232） | 0.333 / 0.383 （0.289–0.432） | 12 → 12 |
| 200 · Only select options | 0.354 / 0.428 （0.343–0.489） | 0.294 / 0.334 （0.252–0.343） | 8 → 8 |
| 1,000 · Save draft only | 0.680 / 0.958 （0.652–1.039） | 0.364 / 0.547 （0.334–0.582） | 12 → 12 |
| 1,000 · only select options | 0.382 / 0.439 （0.347–0.545） | 0.278 / 0.327 （0.266–0.397） | 8 → 8 |
| 5,000 · Save draft only | 0.719 / 0.874 （0.679–0.769） | 0.460 / 0.513 （0.444–0.763） | 12 → 12 |
| 5,000 · Only those who make the choice can save | 0.411 / 0.522 （0.378–0.468） | 0.341 / 0.383 （0.325–0.479） | 8 → 8 |
| 10,000 · Save draft only | 0.787 / 1.250 （0.773–0.829） | 0.482 / 0.626 （0.475–0.916） | 12 → 12 |
| 10,000 · Only select those who want to save | 0.427 / 0.651 （0.401–0.458） | 0.341 / 0.393 （0.337–0.517） | 8 → 8 |
| One 10,000-turn session · Save draft only | 0.654 / 1.047 （0.638–1.126） | 0.289 / 0.377 （0.287–0.395） | 12 → 12 |
| Attachments · Save draft only | 0.700 / 1.012 （0.668–0.935） | 0.428 / 0.600 （0.360–0.790） | 12 → 12 |
| Attachments · Only saved the selected ones | 0.415 / 0.521 （0.404–0.474） | 0.313 / 0.583 （0.297–0.431） | 8 → 8 |
| Concurrent · Reader 1 | 46.253 / 54.456 （38.579–50.906） | 2.473 / 2.705 （2.352–3.059） | — |
| Concurrent · Reader 2 | 47.136 / 52.174 （38.565–54.127） | 2.468 / 3.311 （2.424–5.022） | — |
| Concurrent · Writer | 74.628 / 81.939 （60.945–122.935） | 4.493 / 4.747 （4.461–5.171） | 44 → 20 |
| Files · Capture | 86.962 / 94.524 （81.752–178.934） | 84.489 / 92.825 （84.126–167.129） | 160 → 172 |

## Results per run for 10,000 sessions

Each cell represents p50 / p95 / maximum value, with the unit being ms.

| Run | Recovery | Fixed-length modification | Title Length Enhancement | Draft only | Only selectable |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 · Before the changes | 304.599 / 357.311 / 368.804 | 603.167 / 667.498 / 705.632 | 706.212 / 804.988 / 818.430 | 0.787 / 1.250 / 1.320 | 0.401 / 0.651 / 2.281 |
| 1 · After modification | 58.057 / 143.316 / 159.929 | 0.625 / 1.750 / 1.981 | 0.686 / 1.624 / 2.427 | 0.916 / 4.558 / 5.364 | 0.517 / 0.926 / 1.050 |
| 2 · Before the changes | 339.897 / 491.802 / 726.528 | 585.720 / 950.319 / 1101.588 | 771.974 / 1267.264 / 1423.490 | 0.773 / 1.170 / 5.334 | 0.427 / 0.522 / 0.731 |
| 2 · After modification | 18.047 / 18.730 / 18.741 | 0.459 / 0.501 / 0.519 | 0.444 / 0.560 / 3.438 | 0.482 / 0.626 / 0.638 | 0.341 / 0.393 / 0.402 |
| 3 · Before the changes | 420.586 / 753.238 / 939.838 | 897.079 / 1624.594 / 2144.368 | 863.963 / 1666.026 / 2888.152 | 0.829 / 1.947 / 3.060 | 0.458 / 0.920 / 4.241 |
| 3 · After the modification | 18.052 / 20.382 / 24.269 | 0.442 / 0.575 / 0.605 | 0.407 / 0.500 / 0.583 | 0.475 / 0.541 / 0.583 | 0.337 / 0.364 / 0.375 |

## Verifying legacy database migration

Construct a full snapshot of the old version 17 separately, write it into the selected sessions and drafts that are newer than the snapshot, and then open it with the new version. The upgrade of a single session took 7.26 seconds, including the old database check, backup, trial migration of the replica, actual writing, and verification of the complete content. After the upgrade, the main database size became 137.30 MiB, along with additional backups of the old database. The upgrade results and the complete sessions, selections, and drafts from the old backups were checked. All 300,000 message records and backup versions passed the verification. This upgrade was tested only once, and the personal history database was not used.

It can be run individually as `cargo test --locked --release --lib --manifest-path ext/kavo-native/Cargo.toml store::tests::indexed::large_v17_upgrade -- --ignored --exact --nocapture`.

## Interpretation and limitations

- The title length adjustment in the large database only modifies the workspace header, the current session, and related indexes. For empty databases and single sessions, the improvement is approximately 0.007 and 0.025 milliseconds, respectively. The modification of the draft text and the selection of the write page size remain at 12 KiB and 8 KiB, respectively.
- Initial writes slowed in all three runs at 1,000 and 10,000 sessions. The original implementation wrote one snapshot. The new one writes a row per turn and per message item and maintains ordered primary keys in one transaction. The 10,000-session synthetic dataset requires 100,000 turns, 300,000 messages, and 10,000 sessions. Allow time and disk space for database creation and legacy migration. Free page reuse also affects final database size.
- During each round, there were other builds and tests on the machine. The fluctuations were quite large after the first round of modifications, and they were also significant before the third round of modifications. All three rounds are retained. The above only covers the native storage path; other aspects such as cold disks, front-end serialization, first-frame of the window, model services, and other platforms have not been tested.
- The session directory grows as the number of sessions increases. Recovery, rollback, bifurcation, or handover operations may require access to entire sessions. Pagination only limits the number of pages displayed for regular sessions; large outputs in a single page, unfinished requests, bifurcation references, and retained history still incur additional overhead. Searching scans unloaded messages, and a full-text index has not been established.

The re-test uses `bun run perf:storage`. The previous program used the same fixture along with the old storage and retrieval interface. This architecture was built before the refactoring. For a comparison of the original architecture, please refer to [History](STORAGE-7BECBC0BA.md).
