# Verifying two-way handoffs between backends

2026-12-27, macOS arm64, NSH 0.11.1, Codex CLI 0.180.0, OpenCode 1.19.6. Verify in the Kavo window by clicking [H02](../PRODUCT.md#future-collaboration-checks). The workspace has been changed from `76e35be` to `11e3289`, and the handoff implementation has not changed. Both ends switch through the native window’s model menu, using read-only permissions.

## Methods and limitations

- Create new projects and empty libraries in the temporary directory. Start the official entry point using `nsh run --headless`. Access the macOS window through the `nsh test --attach` command. Specify a temporary absolute path for the CLI packaging script. Isolate the Codex HOME, OpenCode XDG, and Kavo data directories. Only send synthetic test content.
- The actual processing is carried out by the Codex app-server and OpenCode ACP. Both systems use the Qwen 3.5 9B model from Ollama 0.40.25. For loopback forwarding, the local model is selected based on the interface. Reasoning and tools are disabled. The Responses only include message items that are supported. The counter only checks the occurrence of synthetic markers in the latest user input and all user history. No fake sessions or replies are created. This feature does not verify cloud account information, tool permissions, or the capabilities of the manufacturer’s model.
- The first two independent adaptation probes explicitly returned a 400 error due to Ollama not supporting additional tools. After fixing the issue, another acceptance session was opened. Failure records are retained in the test database, and no re-sending occurred automatically. The following numbers only count the acceptance sessions.

## Actions and results

| Operation | Actual measurements/results |
| --- | --- |
| Leave isolation markers in independent dialogues. In the Codex within the project, remember to distinguish between public and private values. | First round completed, only “READY” answers are accepted. Independent markers never appear in model requests. |
| Select “OpenCode”, preview the result, then cancel the selection. Manually, only the public summary and the original reply should be retained. | After cancellation, no distribution will occur. The target program will be temporarily removed before being sent. Only one round of Codex will be retained, along with the original version, the draft, and the edited excerpts. |
| Restore the target program as it was before, send it manually once, and then ask it to write the public value as a JavaScript declaration. | OpenCode received the public value and the new value; no private value was received. The first response was a refusal of memory, and after clarifying the code task, the statement was confirmed as correct. The first transmission involved two HTTP requests for the corresponding model; Kavo only processed one round. |
| Switch back to Codex. After previewing, a combination of the original private value and the second value is required. | Preview only includes two rounds of OpenCode. The latest input does not have any original private values. Codex answered two values correctly from the original thread. |
| Re-cut the OpenCode; the preview only includes one round. Remove the answers that reference private values. Enter a new summary and retain the parts that were not mentioned in the message. Completely stop the host and start again. | Handoff: Keep the editing and draft states unchanged, and re-open the model that was not requested. When sending manually, the latest input will only include new markers. The original thread will retain the original public value and the new value. The deleted paragraphs will not be restored. |
| Switch back to Codex, check for increments, execute long tasks, stop after the model has received requests, and restart. | Received interrupted; some answers are retained, no further issuance. The original thread IDs before and after are the same. 5 out of 6 rounds were completed, with 1 round interrupted. The pending receipt is 0. Database integrity is confirmed. The project directory remains empty. |

The scope of handoff is determined by the user. Subsequent responses may actively repeat certain values; therefore, it is necessary to check the newly extracted values before each transmission. To re-verify, use the same random markers as shown in the table above. To deactivate, simply cancel the pending handoff. Completed rounds will still be kept in the original thread. For more information on test double regression, see [Cross-device handoff](../subsystems/APP-SERVER.md#cross-backend-handoffs).

## Post-merge verification

Open the v4 acceptance database using the merged macOS official interface, while keeping the model service disabled. Compare the automatically retained v4 backup with the new v5 database. Both have the same native thread ID, 6 rounds of records, and OpenCode program binding. There are no unresolved receipts in either database, and the SQLite integrity check is passed.

Open a new independent session, paste the synthesized image into a PNG file. Preview, archive, and restart the process. After that, check the image and text. Use the built-in terminal to run `pwd` to verify the project directory and the independent working directory. Try to delete the file after it is closed; the application will prevent this operation, but the draft will remain. Clearly terminate the terminal and confirm the deletion. After that, the independent session and the image content will be removed from the new library. The 6 rounds of records from the original session remain consistent with the backup.

## Handoffs and image recognition across three cloud models

2026-12-27, macOS arm64, NSH 0.11.1. The official entry point is executed using the `nsh run --headless` and `nsh test --attach` commands, with the independent Kavo data directory. The CLI on this machine uses the original cloud configuration. Codex uses GPT-6.3-Astra, OpenCode uses opencode/mimo-v2.6-flash-free, and Claude Code uses Haiku 5.5. All resources are read-only. Each PNG file contains a unique alphanumeric code; there are no answers in the file names or prompts.

| Rounds | backend | Actual measurements/results |
| --- | --- | --- |
| 1 | Codex | Pasted the first image; recognition is correct. |
| 2 | OpenCode | Retrieve the first group of code from handoff, identify the newly pasted second image, and return the two groups of code in sequence. |
| 3 | Codex | No diagram attached. Retrieved from OpenCode's response, second set of code |
| 4 | Claude Code | Retrieve the second set of code from Codex’s response, and then identify the third image. Both sets of code are correct. |
| 5 | OpenCode | Retrieve the third set of code from Claude's reply, with the specified word appended. |
| 6 | Claude Code | Preserve the words added by OpenCode, and add new words as required. |
| 7 | Codex | Please accurately reproduce Claude’s latest reply, including the two additional words. |

Before each submission, check the handoff preview and verify the answers from the previous round. The SQLite read-only review shows that all 7 rounds of single-session interactions are completed. Each of the three backends has a native binding, and the original bindings are reused when returning to each end. A total of 3 attachments have been saved. There is 0 pending receipt, and the integrity check is passed. This time, the coverage involves two-way interactions between three ends. The OpenCode Go MiniMax M3 is not included in this successful sample.

### Separate Skydive verification

Open a new session using the independent acceptance package, and select the same set of Codex and OpenCode cloud models. Use ⇧⌘O to select the different PNG images in two steps on the macOS file panel. Codex correctly identifies the first image, and after transferring it to OpenCode, it correctly reproduces the first set of code. The second image also contains code. Before returning the image, check the preview; no additional images are attached. Codex accurately returns the second set of code. Two native bindings, three rounds of completion, two images, and a pending receipt of 0. After exiting, the SQLite integrity check passes.
