# Kavo Large-Scale Local Storage Evaluation · 2026-12-30

**It is recommended to retain SQLite, and reduce the unit for reading/writing of historical records from the entire workspace to a single session.** If the goal is to retain thousands of sessions over the long term, it’s worth scheduling this modification. When there are only a few hundred short sessions, the current implementation still has room for improvement.

## Basis for the decision

1. **The same history, the writing method determines the overhead.** When there are 10,000 sessions, saving a draft alone requires 12 KiB of space, while switching saves 8 KiB. When a fixed-length draft is saved completely, SQLite can skip a large number of unchanged pages. However, the application must handle all historical data. When the title only differs by one ASCII character, the amount of data written increases to approximately 119.7 MiB. It is important not to treat every full save as the same disk write operation.
2. **Reopening also requires reducing the reading range.** Reading about 119 MiB of raw JSON from a warm cache took only about 40 ms. Full recovery approached 300 ms, and a standalone process peaked at about 632 MiB. Recovery also involves parsing, validation, state merging, and response construction. One session of 10,000 turns and 1,000 sessions of 10 turns have similar volumes. Both take longer than short histories. Plan capacity by total history size.
3. **The sent message will be saved completely.** [Before sending](../../../components/workspace/daily.ts#L1294): Wait for the save to succeed before starting the backend. [At the end of the process](../../../components/workspace/daily.ts#L1415): Save again. [Distribution verification and receipt](../../../ext/kavo-native/src/store/records/receipts.rs#L321) also reads the history. The above information comes from code verification; the table does not include the estimated sending time by adding up the various items.

It is recommended to separate the conversation list from the main text. During startup, only the list and the current conversation will be retained. During saving, only the conversations that have changed will be processed. Independent draft files, selected items, attachments, and file versions should be preserved. Offline full-text search, cross-conversation references, write conflicts, receipt, and resume functionality must maintain their original semantics. For migration to the old database, failure rollback, and load-based testing and acceptance, it is necessary to determine whether the long history of a single conversation needs to be split by rounds. No data migration or changes to the product’s storage logic are involved in this process.

## Read and write times

The unit is in milliseconds, and each interval is represented as p50/p95. The median of the respective percentiles of each group is taken.

| Sessions | Read JSON only | Full recovery | Fixed-length full save | Title + 1 byte | Draft only | Selection only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.08 / 0.09 | 0.12 / 0.14 | 0.36 / 0.42 | 0.41 / 0.48 | 0.27 / 0.30 | — |
| 200 | 0.91 / 1.01 | 5.62 / 6.07 | 10.85 / 11.64 | 13.29 / 13.88 | 0.54 / 0.66 | 0.32 / 0.38 |
| 1,000 | 4.25 / 4.58 | 28.88 / 29.97 | 53.18 / 55.22 | 65.50 / 67.08 | 0.87 / 1.00 | 0.41 / 0.48 |
| 5,000 | 20.86 / 22.04 | 145.28 / 147.54 | 264.36 / 283.48 | 330.21 / 336.58 | 0.86 / 1.02 | 0.41 / 0.49 |
| 10,000 | 41.83 / 47.34 | 292.71 / 298.49 | 548.90 / 614.44 | 669.78 / 704.88 | 0.89 / 1.11 | 0.42 / 0.48 |
| One 10,000-turn session | 4.17 / 4.49 | 27.42 / 28.38 | 50.76 / 55.46 | 63.70 / 67.83 | 0.78 / 0.89 | — |
| 1,000 with attachments | 4.33 / 4.65 | 29.48 / 30.59 | 54.97 / 58.07 | 68.05 / 71.59 | 0.87 / 0.99 | 0.41 / 0.53 |

## File size, pages written, and memory on reopen

Snapshots, database files, and peak values are measured in MiB. The write page is the median of KiB per write operation. The initial write is measured only once per round, and the unit is ms.

| Sessions | Snapshot | Initial database | Final database | Peak RSS on reopen | First write | Pages written at fixed length | Pages written for title + 1 byte |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.01 | 0.04 | 0.05 | 4.39 | 2.44 | 16 | 32 |
| 200 | 2.38 | 2.41 | 4.79 | 19.02 | 13.29 | 28 | 2464 |
| 1,000 | 11.90 | 11.97 | 23.88 | 69.06 | 55.27 | 44 | 12244 |
| 5,000 | 59.59 | 59.85 | 119.50 | 319.22 | 308.91 | 148 | 61288 |
| 10,000 | 119.21 | 119.71 | 239.04 | 631.89 | 557.57 | 276 | 122588 |
| One 10,000-turn session | 11.57 | 11.61 | 23.19 | 60.95 | 55.80 | 16 | 11888 |
| 1,000 with attachments | 12.01 | 43.90 | 55.92 | 69.84 | 179.53 | 44 | 12368 |

## Other scenarios and variability

| Operation | Three-run p50 (ms) | p95 Median (ms) | Maximum value (ms) |
| --- | ---: | ---: | ---: |
| 1 · Restore | 0.19 / 0.12 / 0.12 | 0.14 | 0.49 |
| 1 · Fixed-length save | 0.56 / 0.36 / 0.36 | 0.42 | 1.59 |
| 1 · Extend title | 0.59 / 0.40 / 0.41 | 0.48 | 1.23 |
| 200 · Restore | 7.50 / 5.62 / 5.53 | 6.07 | 10.74 |
| 200 · Fixed-length save | 15.31 / 10.85 / 10.56 | 11.64 | 21.78 |
| 200 · Extend title | 18.05 / 13.06 / 13.29 | 13.88 | 29.62 |
| 1,000 · Restore | 56.21 / 28.81 / 28.88 | 29.97 | 88.03 |
| 1,000 · Fixed-length save | 105.44 / 53.18 / 53.11 | 55.22 | 153.94 |
| 1,000 · Extend title | 120.66 / 64.96 / 65.50 | 67.08 | 148.16 |
| 5,000 · Restore | 151.02 / 145.28 / 144.25 | 147.54 | 356.27 |
| 5,000 · Fixed-length save | 291.56 / 264.36 / 264.34 | 283.48 | 655.12 |
| 5,000 · Extend title | 346.88 / 330.21 / 327.01 | 336.58 | 715.79 |
| 10,000 · Restore | 292.80 / 289.27 / 292.71 | 298.49 | 381.86 |
| 10,000 · Fixed-length save | 555.60 / 547.78 / 548.90 | 614.44 | 1279.51 |
| 10,000 · Extend title | 688.12 / 665.46 / 669.78 | 704.88 | 842.53 |
| One 10,000-turn session · Restore | 26.99 / 27.42 / 27.91 | 28.38 | 36.01 |
| One 10,000-turn session · Fixed-length save | 49.53 / 50.76 / 51.09 | 55.46 | 77.05 |
| One 10,000-turn session · Extend title | 62.20 / 66.69 / 63.70 | 67.83 | 103.44 |
| 1,000 plus attachments · Restoration | 29.81 / 29.48 / 29.45 | 30.59 | 34.03 |
| 1,000 plus attachments · Fixed-length storage | 55.78 / 54.48 / 54.97 | 58.07 | 95.03 |
| 1,000 plus attachments · Title increase | 68.05 / 66.50 / 69.18 | 71.59 | 79.94 |
| Reopen of empty library | 0.09 / 0.09 / 0.08 | 0.12 | 0.25 |
| Concurrent Reading A | 41.56 / 38.26 / 39.20 | 43.21 | 78.37 |
| Concurrent Read B | 41.41 / 38.22 / 39.20 | 43.13 | 75.67 |
| Concurrent writing | 67.17 / 60.50 / 62.36 | 71.75 | 106.90 |
| Capture of file version | 86.68 / 85.23 / 85.25 | 96.65 | 127.37 |

- The three rounds are executed in the order of default, reverse, and default. In the first round, there were other Rust compilation tasks running simultaneously. When there were 1,000 sessions, the median time for fixed-length saving reached 105 ms. The subsequent rounds lasted approximately 53 ms each. During the first round with 10,000 sessions, there was also a case where the saving time exceeded 1.2 seconds, but the exact reason remains unknown. All samples were retained. There was no comparison across different versions, and the impact of operating system scheduling was not excluded.
- The attachment group contains a different 32 KiB text in each of the 1,000 sessions, totaling 31.25 MiB. The initial write includes the attachment itself, while subsequent writes only include metadata. Compared to the group without attachments, the library file increases by approximately 32 MiB. Reopening RSS only adds approximately 1 MiB.
- The concurrency group started two full reads and one fixed-length full save in a library of 1,000 sessions. A total of 69 groups were involved, including warm-up phases. Each restart checked the write results to ensure no updates were missed. This load does not reflect the throughput during multi-writer contention.
- The file group adds 1,024 files of 16 KiB each and 3 small files to an isolated Git repository. After changing 1 file, each run follows the actual pre-send save path including Git checks and reading the working directory. The database grew from 0.05 to 16.71 MiB after the first capture and to 18.84 MiB after 23 captures, with 1,049 distinct contents. Deduplication works, though scanning and recording files still have separate costs.
- All scenarios have undergone content checks, and there were no failures during the official timing process. The evaluation process retains synthetic data and performs repeated parsing and verification. In the scenario with ten thousand sessions, it was observed that the process occupies approximately 6 GiB of memory. Please allocate sufficient memory during runtime. The reopening of RSS in the table is measured separately by another process.

## Methods and measurement scope

- Based on `7becbc0ba`, only evaluation tests are performed. Apple M5, 10 cores, 32 GiB memory, macOS 27.0 arm64, SQLite 3.54.0, Rust 1.101.0. The release version is Bun 1.3.11. Run `bun run perf:storage` to re-test all scenarios. A list of scenarios can be added after the command, for example, `bun run perf:storage 200 1000 long`.
- All operations use temporary libraries, synthetic data, and a local Git repository. In typical scenarios, each session consists of 10 rounds, including user input, tool output, and responses. In each round, the first 3 responses are discarded, and the 10th, 19th, and 20th samples from the last 20 responses are used. Each operation starts with a new connection, and the file cache is already hot. The timing includes the opening of the database and transaction processing, but does not include input construction, database closure, and result assertion.
- In each loop, first save the entire path to modify the first session’s fixed-length draft. Then, append an ASCII character to the title of the first session and save it completely. After that, read the entire file, extract the JSON text separately, and verify it. Update the draft independently, then switch to the last session and back. There is no switching between individual sessions. The increment in the version number occasionally changes the number of digits. The operations of taking the original text and restoring it are calculated separately. The time difference between the two operations should not be subtracted to obtain an accurate parsing time.
- The write volume is calculated by multiplying the number of write operations for each new connection with the estimated page size. This does not include rollback logs, file systems, or internal writes to SSDs. The library file size includes reusable space. The peak RSS comes from another native test process, which is read-only and loaded once, including the process itself, but excluding numerical calculations, front-end operations, or interface rendering.
- Compare the recovered content with the synthetic snapshot, the executed receipt, and the original database records. Check the selected session, and finally re-open the draft for verification. Write the attachments and read them back one by one for verification. The concurrency group verifies that each reader only reads the complete old version or new version. The file group checks the number of captures in each round and the total number after deduplication. If there is a failure, stop immediately and clean up the scenario.
- The results only cover local storage. Tests have not been conducted on cold disks, real windows, front-end serialization and recovery, model services, concurrent multi-writing, long-term operation, and other machines. The concurrency group directly initiates read and write operations at the same time through independent connections. There are also serial queues within the application’s conventional storage interfaces. These data alone cannot provide users with visible latency or performance after migration.
