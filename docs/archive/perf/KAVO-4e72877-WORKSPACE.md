# Workspace state, restore points, and change review

December 30, 2026 UTC. Among 1,000 change files, the median time for switching between the last two items has decreased from 123.778 ms to 30.056 ms. There is a 1.303 ms increase for 5 files, and a 0.095 ms increase for 200 files. The ranges for all three scenarios overlap. There is no significant improvement in performance for small lists.

## Conditions

The machines and dependencies used in the [Automatic Save Evaluation](KAVO-4e72877-AUTOSAVE.md) are retained. Starting from `4e72877b2`, each group only compares the corresponding changes. The previous session optimizations and test code are consistent in both sides. Each group works on the same machine in a serial manner, first making changes before and then after, in three alternating rounds. Each round consists of 23 iterations. The first 3 iterations are discarded. After sorting, the 10th and 19th values are taken as p50 and p95, respectively. Then, the medians of the three rounds are taken. The p50 ranges are given in parentheses. The maximum value covers all 60 retention values on each side. The time unit is milliseconds, and the multiples are calculated based on the unrounded p50 values.

Use synthetic files, temporary root directories, and local hot file caches. The Git and SQLite groups use separate Rust release test programs. The interface and patch groups are tested using `sh tests/test.sh <test-file> --release`. Both test hosts running on both sides are `target/debug/nsh-app-kavo-native-test`. No models or online services are involved. There are no assertion failures or unexpected backend starts in the table. The timing boundaries are different and not added together.

## Workspace card

The timing includes checking the directory, listing the editor, querying Git, and counting the number of added lines. "unborn" refers to files that have been saved but not yet committed; "local" refers to files that have been committed locally; "remote" refers to the default branch of the origin branch set locally, which points to "main", and no network access is required. Each time, the repository directory, worktree type, current branch, number of branches, comparison basis, and the number of added or deleted lines are checked. After each group is completed, the temporary storage area is checked byte by byte to ensure it has not been modified.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| unborn | 61.062（60.708–69.724） | 37.618（36.219–37.673） | 74.126 / 39.076 | 129.651 / 44.745 | 1.62× |
| local | 86.603（80.955–96.781） | 58.692（57.496–66.586） | 90.176 / 65.764 | 124.013 / 93.166 | 1.48× |
| remote | 86.614（81.420–89.586） | 49.874（49.590–57.824） | 89.051 / 52.341 | 172.193 / 59.183 | 1.74× |

## Saving a workspace restore point before sending

1,024 files of 16 KiB, and 3 small files. Each file is modified once. The “capture” process includes opening the database, reading the HEAD before and after the operation, verifying the branch and the temporary storage area, reading the files, and committing them. The “captureBytes” is converted to bytes based on the SQLite cache write page, excluding logs. After each independent process is completed, a new process is initiated for verification. Functional examples include switching to another branch for the same commit, only moving the HEAD, and only modifying the temporary storage area.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| capture | 74.309（72.617–74.926） | 57.622（57.017–57.831） | 78.933 / 59.813 | 84.991 / 75.046 | 1.29× |
| captureBytes | 184320（184320–184320） | 184320（184320–184320） | 200704 / 200704 | 200704 / 200704 | 1.00× |

## Navigating changed files

1560 × 680 test without a window, using a fixed patch. Each file has 16 lines. First, select the last item using the file tab and return to the continuous view. Switch between the last two items, and the availability status of the next button changes after each timing. Copy the patch after each timing to verify the corresponding content. The two source codes differ only in the current file and location search in the change panel. The first test failed because the font was referenced outside the directory. Another test used a nested project with a separate build, which was also discarded. The official version uses the same project with two independent source codes and the same host.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| nav5 | 27.416（27.244–28.376） | 28.719（27.266–29.514） | 31.708 / 31.574 | 32.538 / 32.755 | 0.95× |
| nav200 | 31.829（31.499–36.949） | 31.924（27.702–32.561） | 36.319 / 32.657 | 37.704 / 33.202 | 1.00× |
| nav1000 | 123.778（118.812–128.941） | 30.056（26.905–32.998） | 128.464 / 33.071 | 132.537 / 33.321 | 4.12× |

## Counting patch lines

The statistical functions in the interface are called directly. Each patch contains a file header. The numbers “tiny”, “usual”, “lines”, “meg”, and “wide” correspond to 3, 300, 50,000, 20,000, and 1 lines of changes, respectively. The body of each line contains 15, 60, 6, 90, and 1,000,000 ASCII characters. The time taken for 100 calls per batch is used to calculate “tiny”. There are 5,000 independent chunks, each of which replaces one line. Each sample checks the counts of additions, deletions, original text, and new text. Additionally, 5,000 samples are compared, covering various line breakers, incomplete headers, and non-ASCII content. The results are all identical.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| tiny | 0.004（0.004–0.004） | 0.003（0.003–0.003） | 0.004 / 0.003 | 0.004 / 0.004 | 1.10× |
| usual | 0.324（0.318–0.333） | 0.241（0.236–0.242） | 0.340 / 0.259 | 0.347 / 0.276 | 1.34× |
| lines | 18.816（18.741–19.218） | 16.522（16.446–16.545） | 18.978 / 16.851 | 20.529 / 16.957 | 1.14× |
| meg | 28.755（28.354–29.136） | 21.009（20.826–21.379） | 29.097 / 21.574 | 37.907 / 21.714 | 1.37× |
| wide | 12.863（12.514–13.089） | 8.375（8.076–8.458） | 13.305 / 8.571 | 13.364 / 8.741 | 1.54× |
| hunks | 3.042（3.015–3.056） | 2.834（2.830–2.875） | 3.064 / 2.879 | 3.100 / 2.935 | 1.07× |

The experiment to split the entire text using regular expressions timed out and has been abandoned. During reconnection, attempts were made to reduce the copying process. The p50 value after 10,000 rounds of historical verification decreased from 17.074 ms to 16.843 ms. There is a range overlap, and this part of the experiment code has been withdrawn.

## Retest and limitations

First, set `RUSTUP_TOOLCHAIN=1.100.1`. Keep the same measurement programs and inputs as in the old code.

- `cargo test --locked --release --manifest-path ext/kavo-native/Cargo.toml workspace_card_refresh -- --ignored --nocapture --test-threads=1` Testing the card refresh.
- `bun run perf:storage checkpoint` – Tests the recovery point; `bun run perf --review` – Tests the file navigation.
- The `bun run check` main test set passed 859 items, skipped 14 items, and there were zero failures and unexpected starts. The independent Rust tests passed 251 items, with 14 items ignored, and there is overlap with the main test set. The auxiliary feature tree traversal self-test passed, and `git diff --check` also passed.
- The final workspace was rerun with the commands `bun run perf --review`, `bun run perf --live`, `bun run perf --autosave`, and all 12 sets of `bun run perf:storage`. The single-round p50 results were 28.540 ms for the thousand files navigation, 0.664 ms for 2,000 rounds of dialogue updates, 0.677 ms for the 5,000 session item titles, and 57.889 ms for the workspace recovery point. The single-round acceptance values were not included in the multiple calculations for the three rounds of comparison.
- The login session is in a locked screen state, making it impossible to compare the last response with the available input fields from the same packaged version window. There is no complete scoring, and the startup, long-term memory usage, and energy consumption of the packaged version have not been verified. The actual operations of the user, the physical display, online models, or other platforms have not been tested. These partial measurements cannot prove that the overall performance has improved by 100 times.
