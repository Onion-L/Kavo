# Claude Code test results

2026-12-27 · macOS arm64 · Claude Code 2.1.358 · [P04](../PRODUCT.md#additional-backends). This section directly launches the real CLI. Independent HOME, CLAUDE_CONFIG_DIR, temporary projects, and synthesized inputs are used. ANTHROPIC_BASE_URL points only to the local loopback service, which returns controllable text or tool calls. No data is sent to the cloud, and no subscription or real model inference is performed.

## Structured input and output

Execute `claude -p --verbose --input-format stream-json --output-format stream-json --include-partial-messages --replay-user-messages --safe-mode --restricted --strict-mcp-config --disable-slash-commands --tools Read,Glob,Grep --permission-mode dontAsk --permission-prompts none`, and start a new process each time. The parameters are given separately, and the text is passed from stdin as JSON messages.

| Operation | Observation |
| --- | --- |
| Just check the model | Add `--no-session-persistence` to initiate the initialize control request. The response includes the version, current permissions, model, parsed ID, and support level. Close the input, exit with 0, and the model service has not received the text. |
| Sending and Recovery | In the first round, `--session-id` and UUID were specified. The model used Sonnet’s parsed ID. Messages received included system/init, text fragments, complete assistant messages, and successful results. The process was closed, and it was reopened with the same ID using `--resume`. The number of messages received by the model increased from 2 to 4. The historical data was not repeated in the standard output. Both rounds resulted in messages with their own user UUID and the same session ID. |
| Missing threads | Random new UUID recovery returns an error before the initialize is successful. Exit code 1 indicates no text has been sent. |
| Read-Only | The CLI only reports Read, Glob, and Grep. The Read request is processed for the project files, and a new session is opened for the Edit request. A clear tool error is reported, and the file remains in its original state. The process can still be successfully completed at the end of this round. |
| Image Input | Send a base64-encoded image block of 32×32 pixels directly to the CLI. The server receives the image. The CLI creates a temporary copy of the image. If the file is corrupted, it will be re-sent for processing. As long as the file is valid, the entire process can proceed successfully. This step only verifies the input format of the CLI. |
| Login failed | After canceling the temporary authentication, the assistant reported authentication_failed. The final state's subtype is success, but is_error is true, and terminal_reason is api_error. |
| Cancel | Send an interrupt when the server responds with a delay. If the control response is successful, the next result will be error_during_execution, with terminal_reason set to aborted_streaming. The process will exit with an exit code of 1. The status cannot be determined solely based on the control response. |

Choose an independent stream-json adapter. This set of tests only covers the read-only mode. Organizational management strategies or hooks are still managed by the CLI. Authentication is handled through the original CLI login or environment configuration. Secrets and credentials do not enter the Kavo model cache.

## Retesting through Kavo

[P05](../PRODUCT.md#additional-backends) · Same version of the CLI, same Mac. Use an empty KAVO_DATA_DIR, temporary HOME, and local message services that only return synthesized content. Start the macOS development host using `nsh run --headless`, and use `nsh test --attach` to drive the interface.

1. Open the model selector in a standalone dialogue, select Claude Code, `claude-sonnet-5-6`, and low. Send the first round, and the window will display a synthesized response. Exit the entire development host, and retain the data directory.
2. Rebooted; the original reply is still visible. A follow-up question not including the previous round of content was sent, and a second reply was received. The third round caused a delay in the local service’s response; click to stop. During the three rounds, 2, 4, and 6 context messages were received, using the same thread.
3. Please temporarily remove the isolated Claude thread directory, and then send another request. The window prompt indicates that the original thread cannot be restored. The input field retains the main text. The service has not received a fourth request.
4. Read-only verification for SQLite. A binding, in the order of completed, completed, interrupted, notSent. No pending receipts, the integrity check passed.

`sh tests/test.sh Daily.test.tsx --filter 'daily Claude:'` Using a substitute to cover issues such as triple-handling, edited excerpts isolation, restarting the conversation, narrow window model caching, read-only permissions, and manual compression failures. The native protocol substitute is covered by `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude`, to cover missing final states, error sequences, login failures, and stops.

## Cloud skill invocation

2026-12-27 · Kavo `be3b67c` · Claude Code 2.1.358. Use a separate Kavo data directory and a temporary project to launch the native window. Directly run Claude Code in the PATH. Follow the [personal configuration](../subsystems/APP-SERVER.md#claude-code-model-sources) on this machine. No additional authentication variables are set, and no changes are made to user configurations. The cached models from the older version are retained when launching the new version. The selector automatically displays the three 5.5 models configured in the settings.

In the project `.agents/skills`, each round generates a unique skill. The random verification value is only written into the corresponding `SKILL.md` file. The model should return in its original form. In each round, only one skill will be selected from the candidates and sent, without any additional prompts.

| Model confirmed by CLI | Session | Verification value | Tool invocation |
| --- | --- | --- | --- |
| `claude-opus-5-5` | Create new | Exact match | 0 |
| `claude-haiku-5-5` | Separately | Exact match | 0 |
| `claude-sonnet-5-5` | Exit and restart Kavo, in Haiku’s original thread switching model | Exact match | 0 |

All three wheels have been completed. The user messages saved by Kavo only contain skill tags. The native thread ID was checked before and after restarting. No plaintext credentials or service addresses were found in the isolated Kavo database or startup logs. The model names are based on CLI reports; no independent verification was conducted for the internal routes of the cloud service.

`sh tests/test.sh Daily.test.tsx --filter 'daily commands: claude'` Use test double to check column models, send messages, and resume the conversation. Read personal configurations, ignore configurations with the same name as other projects, and disregard irrelevant environment variables.

This group only verifies read-only skill calls. For details on writing, see [Step-by-Step Confirmation](#per-action-confirmation-in-a-macos-window); for details on deactivation, see [Trial Instructions](../../README.md#permissions-and-interruptions).

## Cloud image recognition

2026-12-27 · Claude Code 2.1.358. Run the actual CLI in a blank temporary project. Read the existing connections and model aliases according to Kavo’s [Personal Configuration Rules](../subsystems/APP-SERVER.md#claude-code-model-sources). Use read-only parameters, and add `--no-session-persistence`. Each model uses a new session ID. First, check the version, permissions, idle status, and the parsed model ID. Then, send a message using stream-json.

Each round generates a different 620×170 PNG image, with black text on a white background. The random six-digit numbers appear only within the pixels. The text should only return the numbers shown in the image; no tools should be used for this task. If there are no images, the specified marker should be returned. The assistant messages from the first three rounds and the final result both match the respective images precisely. The tool call for each round is 0. The models confirmed by the CLI are `claude-opus-5-5`, `claude-sonnet-5-5`, and `claude-haiku-5-5`. The internal routes of the cloud service were not independently verified. The local transmission verification for `claude-sonnet-5-6` is still retained, and no conclusions regarding cloud-based image recognition have been made for this model.

Use `cargo test --locked --manifest-path ext/kavo-native/Cargo.toml claude` to check the parsed model, duplicate aliases, similar but unverified IDs, outdated cache invalidation, and conversation verification. If there are any changes in capabilities, update [IMAGE_MODELS](../../ext/kavo-native/src/claude.rs) and [List Cache Tags](../../ext/kavo-native/src/claude/settings.rs). Keep the binding source unchanged.

## Per-action confirmation in a macOS window

2026-12-27 · Claude Code 2.1.358 · Sonnet 5.5. Use Skydive to operate the Kavo independent acceptance package. The temporary data directory and the empty Git project follow the cloud configuration of the personal CLI. Select “Confirm Step by Step” from the permissions menu in the input area. After opening ⌥P again, the selected items remain unchanged. The following three rounds use the same session.

| Operation | Actual results |
| --- | --- |
| ⇧⌘O Select a composite PNG file. It is required to identify the image code and create a new file using Write. | The message does not contain any answers. The approval shows the correct path and the ten-character codes in the image. After allowing it, both the reply and the disk content are consistent with the image, without any additional line breaks. |
| After reading, edit and replace the prefix. | Approval preview includes both the complete old lines and new lines. After rejection, there is no reapplication; the model confirmation indicates rejection. The external review file remains unchanged byte by byte. |
| Request execution: pwd. Stop at the approval point. | Display commands and access scope. The button disappears after stopping; the status is marked as stopped. |

The read-only check for this temporary library shows that the status is completed, completed, and interrupted, respectively. The pending receipt is 0, and the integrity check is passed. The completed status in the second round indicates that the conversation has ended normally, but the tool still rejects the request. After archiving and removing items, the conversation number and records will remain consistent. For offline use, use `sh tests/test.sh Daily.test.tsx --filter "daily Claude"` to verify that concurrent requests are responded to according to their original numbers.
