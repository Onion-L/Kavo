# Sending, switching, and streaming in large session lists

December 30, 2026 UTC. The machine, dependencies, sampling, and statistics methods used in the [Automatic Save Evaluation](KAVO-4e72877-AUTOSAVE.md) are retained. Each group of participants undergoes three rounds of testing, with 23 tests per round. The first 3 tests are discarded. The time is measured in milliseconds. For p50 and p95, the median values of the 10th and 19th values in each round are used. The p50 range is indicated by parentheses, and the maximum value covers all 60 values on each side. Each group’s content and status are checked first. There is overlap between the intervals, so they cannot be added together.

The interface group compares `4e72877b2` with the working directory. Both use the same NSH; no windows are present during testing. The host, virtual clock, and synthetic data are all used in the tests. The timing is derived from the monotonic clock used in the test process. Storage and models are handled using proxies. SQLite is tested using two separate Rust Release test programs. There are no wireless requests. None of the following three samples failed or encountered any unexpected issues during execution.

## Sending and saving in the client

The first item remains selected, and the other sessions are represented by pagination metadata for a history of 10 rounds. The “rename” and “update” operations follow the automatic save evaluation mechanism. The “submit” operation sends a short message each time, from the callback of the verification item to the storage of the test double. The final increment includes intermediate saves and fixed responses. The version, prefix, content, response, and draft are checked sequentially. When there are 5,000 sessions, this time interval decreases from 90.341 ms to 0.320 ms, excluding models, SQLite, screen rendering, and user input.

The initial exploration used click time, including the wait time of the test framework. In another round, during 5,000 sessions of the old version, only the first save was observed when clicking to return, and the assertion was intercepted. The modification was made to start with the verification callback, and end with the completion of the increment. Additionally, it waited for the response to be sent before checking the two writes. The exploration data was discarded.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| rename1 | 0.053（0.052–0.055） | 0.078（0.062–0.083） | 0.068 / 0.094 | 0.100 / 0.135 | 0.68× |
| update1 | 0.847（0.847–0.863） | 0.885（0.682–0.917） | 1.044 / 1.097 | 1.145 / 1.169 | 0.96× |
| submit1 | 0.278（0.163–0.280） | 0.301（0.297–0.325） | 0.341 / 0.390 | 0.388 / 0.434 | 0.92× |
| rename200 | 1.603（1.495–1.610） | 0.060（0.059–0.061） | 1.781 / 0.075 | 1.916 / 0.091 | 26.72× |
| update200 | 7.755（7.539–7.824） | 0.868（0.854–0.899） | 8.642 / 1.014 | 9.029 / 1.143 | 8.93× |
| submit200 | 3.463（3.429–3.466） | 0.296（0.293–0.299） | 5.337 / 0.378 | 6.008 / 0.475 | 11.70× |
| rename1000 | 7.530（7.508–7.607） | 0.054（0.052–0.083） | 7.764 / 0.059 | 8.076 / 0.141 | 139.44× |
| update1000 | 15.254（10.869–15.777） | 0.904（0.839–0.915） | 31.119 / 1.040 | 31.799 / 1.195 | 16.87× |
| submit1000 | 15.648（15.406–15.702） | 0.304（0.299–0.318） | 16.188 / 0.367 | 16.538 / 0.415 | 51.47× |
| rename5000 | 43.198（42.580–43.581） | 0.055（0.055–0.056） | 43.377 / 0.069 | 45.769 / 0.078 | 785.42× |
| update5000 | 43.182（42.553–43.569） | 0.907（0.892–0.914） | 56.256 / 1.046 | 59.215 / 1.182 | 47.61× |
| submit5000 | 90.341（90.285–90.893） | 0.320（0.311–0.327） | 92.527 / 0.477 | 161.959 / 0.542 | 282.32× |

Changing the title for a single session is slower in this set of three pairs, with a difference of 0.025 ms at p50. Only running a single session and reversing the order results in overlapping p50 values for the three pairs, which does not lead to a stable reproduction. The complete process for a single session is preserved, but this does not constitute any benefit.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| rename1 | 0.054（0.054–0.055） | 0.054（0.053–0.055） | 0.072 / 0.065 | 0.095 / 0.074 | 1.00× |
| update1 | 0.830（0.823–0.853） | 0.838（0.830–0.883） | 1.036 / 1.128 | 1.214 / 1.172 | 0.99× |
| submit1 | 0.297（0.279–0.322） | 0.299（0.295–0.308） | 0.383 / 0.383 | 0.454 / 0.435 | 0.99× |

## Receiving replies while a command runs

1200 × 840, no window. Each round includes user messages, a completed tool call, and a reply. A final round is added to keep a command running, with short replies being updated in sequence. The dock displays progress components and single-line replies, while the render component displays progress components and the applied dialog component. The new text and running markers are visible at each confirmation step, and the markers disappear after the command is completed.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| dock1 | 0.086（0.083–0.087） | 0.084（0.077–0.085） | 0.099 / 0.096 | 0.118 / 0.135 | 1.02× |
| render1 | 0.247（0.238–0.259） | 0.246（0.234–0.258） | 0.289 / 0.327 | 0.371 / 0.362 | 1.00× |
| dock20 | 0.103（0.101–0.107） | 0.080（0.076–0.081） | 0.119 / 0.093 | 0.139 / 0.129 | 1.29× |
| render20 | 0.582（0.577–0.587） | 0.558（0.556–0.563） | 0.609 / 0.577 | 0.619 / 0.595 | 1.04× |
| dock500 | 0.500（0.496–0.518） | 0.093（0.091–0.095） | 0.529 / 0.106 | 0.543 / 0.121 | 5.38× |
| render500 | 0.990（0.984–1.004） | 0.587（0.581–0.587） | 1.034 / 0.627 | 1.060 / 0.794 | 1.69× |
| dock2000 | 1.768（1.754–1.818） | 0.142（0.136–0.145） | 1.810 / 0.154 | 1.873 / 0.166 | 12.45× |
| render2000 | 2.313（2.312–2.378） | 0.653（0.643–0.654） | 2.391 / 0.677 | 2.435 / 0.689 | 3.54× |

## SQLite draft saves during session switches

The system now supports switching between sessions while keeping the draft intact. Each session has 10 rounds of complete records. The process involves going back and forth between the first and last item, with each modification to the draft being time-tested, including the steps of opening the database, verification, and submission. When reopening, the system checks the complete content and selected items. During the independent reading of 400 sessions, 61 pages out of 68 pages were read before the change, and after the change, the reading volume was less than one-third of the original. Conflicts with archived, missing targets, and draft versions are all preserved in the original selection and draft versions.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| switchDraft2 | 0.457（0.447–0.509） | 0.361（0.320–0.381） | 0.567 / 0.403 | 4.347 / 0.485 | 1.27× |
| switchDraft200 | 0.765（0.757–0.786） | 0.362（0.340–0.438） | 0.892 / 0.399 | 1.195 / 0.595 | 2.11× |
| switchDraft5000 | 9.999（9.630–12.142） | 0.391（0.390–0.411） | 10.327 / 0.502 | 15.900 / 0.697 | 25.60× |

## Headless session switching

1060 × 720. One project, with 2, 200, 1,000, or 5,000 named sessions. Each session has its own model binding, short draft, and no loaded history. The first session is the current item. Keep the clock paused, and alternately click on the first two items in the sidebar. “clean” means no input; “dirty” means inputting one character at a time, and switching before the anti-drag interval expires. The timer starts from the moment the click is triggered until the click operation returns. Verify the increment of the target draft, current ID, and the item leaving. Use a test double for storage.

| Metric | Before p50 (range) | After p50 (range) | Before / after p95 | Before / after maximum | Before ÷ after p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| clean2 | 1.090（1.089–1.118） | 1.094（1.083–1.127） | 1.200 / 1.273 | 1.288 / 1.310 | 1.00× |
| dirty2 | 1.122（1.090–1.135） | 1.094（1.087–1.104） | 1.245 / 1.195 | 1.420 / 1.270 | 1.03× |
| clean200 | 2.774（2.641–2.787） | 2.659（2.645–2.660） | 2.832 / 2.801 | 2.922 / 2.822 | 1.04× |
| dirty200 | 4.504（4.297–4.540） | 2.754（2.747–2.768） | 4.697 / 2.932 | 4.894 / 3.026 | 1.64× |
| clean1000 | 3.358（3.333–3.359） | 2.787（2.785–2.828） | 3.536 / 2.891 | 3.567 / 7.481 | 1.20× |
| dirty1000 | 12.359（12.327–12.536） | 2.842（2.832–2.940） | 12.647 / 2.911 | 13.104 / 7.210 | 4.35× |
| clean5000 | 6.444（6.272–6.834） | 3.449（3.290–3.459） | 6.899 / 3.592 | 7.655 / 4.127 | 1.87× |
| dirty5000 | 53.635（53.311–54.195） | 3.522（3.421–3.617） | 54.071 / 3.754 | 58.103 / 4.185 | 15.23× |

## Retest and limitations

- `bun run check`: The main test set passed 855 items, with 13 items skipped. There were no failures or unexpected starts. The independent Rust check passed 248 items, with 13 items ignored. This result overlaps with the main test set. `bun run perf:storage` completed 12 groups. A total of 4,080 valid samples are retained in the above timing chart.
- When adding the progress demonstration operation, other controls in the same test window were out of the clickable area, resulting in the failure of the four function tests. After restricting the new button within the progress demonstration, the four function tests and progress tests were successfully re-verified, and a full check was completed again.
- Use `RUSTUP_TOOLCHAIN=1.100.1`. Run `bun run perf --autosave` to test the client preparation and SQLite storage. Run `bun run perf --live` to test the progress and dialogue updates. The same test code should be used for older versions.
- `cargo test --locked --release --manifest-path ext/kavo-native/Cargo.toml draft_switch_scale -- --ignored --nocapture --test-threads=1` This command submits the SQLite draft along with the selected items. The re-testing of the application is performed according to the conditions mentioned in the previous section, using the `sh tests/test.sh` script for the Release phase.
- When the screen is locked, it is not possible to verify the input fields of the packaged application and the last historical reply. There is no complete total score. Actual tasks of users, real model delays, other platforms, and long-term leakage have not been tested. Without window results, it is impossible to infer the physical display time. A local value exceeding 100 times does not mean that all items have achieved this goal.
