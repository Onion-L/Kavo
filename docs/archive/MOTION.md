# Workspace animation and long-session measurements

The version before the change is `c12c0fe`. The numbering in the table is used to distinguish the changes made in the long session tests.

| Changes | Submit |
| --- | --- |
| 001 Reuse of already completed dialogue rounds | `87bb7d3` |
| 002 Separate the dragging preview from the saved width. | `5910da7` |
| 003 Handle stream-based following, returning to the bottom, and reading restoration separately. | `f0b970b` |
| 004 Reduce the first-screen workload when entering a long conversation | `f0b970b` |
| 005: Make the keyboard navigation only scroll the candidate options that have just been displayed. | `54aaf62` |
| 006: When refreshing the right column, keep the current content. | `ca9602b` |
| 007: Configuring NSH Animation Follow System | `20bb284` |
| 008: Enable the left and right columns to expand and collapse continuously from the edges. | `4e62f59` |
| 009: Open the Model, Permissions, and Attachments panel from the trigger location | `d3b2929` |
| 010: Connect the welcome page with the first message | `036d78a` |
| 011: Unified feedback and response operations | `5602137`, `47df675` |

## Post-merge acceptance

`rtk proxy bun run check` passed in the local workspace at `47df675`. NSH passed 295 tests with 0 unexpected CLI launches. Separate performance work was underway in that workspace. 4 Bun tests passed and 2 Rust benchmarks were skipped as configured. The benchmark files were outside this commit.

The Skydive desktop control operates macOS native windows, using a separate data directory and a local testing backend. No project launch options are available. A test response was received. Models, attachments, permission pop-ups, and the manual input of `@` are retained after exiting. Long replies can be navigated by scrolling up and down, with the scroll position remaining at 66.28%. In another playback session, line 25 remained visible, and the scrolling stopped at line 31 to line 80. Scrolling to the bottom allows the entire reply to be referenced in the draft. The quick reverse operation of the left and right columns, as well as the dragging of the separator line and the refresh of the right column, did not change the reading position of the long text.

Narrow windows, reduced dynamic effects, expired file reading, and quick hover are covered by NSH tests. The desktop control shows the appearance and disappearance of the reply operation; it is not possible to simulate the mouse movement without keys. There is no recording of frame-by-frame playback at a 0.1x speed, nor has it been tested whether the drag operation is canceled midway. The following table lists the retesting steps.

| Scenario | Operation | Through conditions |
| --- | --- | --- |
| First delivery | In the project-free window, first open the three-column combination, select the reasoning mode, then close and send. | The send button triggers only once. The title disappears when the input field reaches the bottom, allowing immediate input for the next message. |
| Quick switching | Open the left and right columns with the mouse, reverse the direction in the middle, and switch using ⌘B,⌘⌥B, or Esc. | No residual shadows or invisible click areas; no animation required for the keyboard. The draft is still available. |
| narrow window | Switch to 800 × 600 resolution, drag the separator line, and then expand the drawer. | The dialogue area has at least 474 elements. The dragging action does not create a transition; the focus is restored when the area is collapsed. |
| Streaming Reading | Scroll up 600 points, wait for new text to be added, then cut and return; scroll back to the bottom. | The reading position is stable, the following text can be retained at the end, the appearance of copied and quoted text does not change the line height. |
| Selection and Refresh | Use the arrow keys to scroll through the long list, and quickly switch to another file after refreshing the same path. | It can be seen that the candidate does not blink, the refresh does not cause a screen freeze, and the results of expired targets do not overwrite the new targets. |
| Reduce dynamic effects | Re-run the above actions with `reducedMotion: true` | Displacement and scaling have been disabled. However, the focus and button colors, as well as any necessary transparency feedback, remain recognizable. |

## Long conversation comparison

Use NSH debug with a headless window; macOS, Chinese, dark mode, 1512 × 949 pixels. Alternately run the baseline and the dialogue branches that only include responses 001, 003, 004, 007, and 011. Each version is warmed up 3 times, and then 20 times each. In 101 sessions, use ⌘K to search and switch from the 10th round of sessions to the 100th round. Scroll up 480 pixels, and then enter another character. The first-screen mount has been reduced from 100 rounds to 9 rounds.

| Operation | Baseline p50 / p95 (ms) | Dialogue branches: p50 / p95 (ms) |
| --- | ---: | ---: |
| Switch sessions | 19.560 / 20.715 | 10.493 / 11.622 |
| Scroll down | 1.041 / 1.249 | 1.128 / 1.418 |
| Input | 0.546 / 0.654 | 0.400 / 0.526 |

The time taken for switching and input has decreased, while the time taken for single scroll has increased slightly. These numbers measure the operation time in test-driven scenarios. The manual clock will directly complete some of the original animations. The `viewStyle` returns a target value, but this cannot be used to estimate the display frame rate.
