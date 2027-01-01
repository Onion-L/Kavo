# Execution, resumption, and handoffs

## Model sources

Install the agent on your Mac and sign in with the account you want to use. Open **Settings → Providers** in Kavo, check the detected program and version, then select a model in a new session.

Get model choices only from backends the user trusts. Separate choices by account, program, and configuration source. Distinguish previous selections, current detection results, and confirmation for this turn. Verify program discovery, the model list, authentication, and available quota independently. Users must be able to check the billing account.

Check the model, reasoning effort, and permissions together. When a choice becomes invalid, explain why, keep the draft, and prompt the user to choose again. Never silently substitute an option with different costs or permissions. Late results must never overwrite information from another source. Detection must neither start tasks nor include conversation content.

When a request is rejected, guide the user based on the explicit reason the backend provides. Distinguish insufficient funds, an expired login, and an unavailable model. Prefer a specific balance error over a general authentication category. When the cause is unclear, avoid claims about it. Show only safe, verifiable guidance and keep raw error bodies private.

### OpenCode model sources

First-time selection must work without any other backend. Recheck the available reasoning levels after switching models. Distinguish the default level from a lack of support.

### Claude Code model sources

Use the same identity and service for model queries, sending, and recovery. Distinguish personal configuration, managed policy, and explicit user choices. For corrupt configuration or uncertain sources, prompt for repair. Never fall back to an account that could incur different charges. Never display or record authentication secrets.

### Other local assistants

GLM Agent uses the community-maintained backend of the same name. Distinguish its Coding Plan login from other Zhipu API accounts. Model detection may create an empty session in an isolated directory but must never send a prompt. Kimi Code, Antigravity, Grok Build, and Pi each use their own local login and model sources. Distinguish identically named models and original threads by backend. When Kimi Code's primary agent explicitly records failure for the current turn, a normal completion signal cannot override it. Handle Antigravity choice questions separately from tool authorization. Pi may retry after an intermediate run ends. Retain the task and write protection until the final completion notice arrives.

### Grok Build

Kavo uses the Grok Build SDK by default. With Bun and Node.js 22.13 or later installed, run `bun run setup:grok` and then `bun run login:grok` from the repository root. Finish signing in through your browser.

You can select the legacy Grok CLI in **Settings → Providers**. The SDK and CLI have independent logins, models, and threads. Changing the default entry point must preserve existing session bindings.

For Grok Build SDK models with multi-parameter variants, adjust context, reasoning effort, and fast or thinking modes independently. Changing one parameter must preserve other selections and produce a complete combination the backend supports. Use the variant reported by the backend for defaults. Verify the actual combination before sending. Never present a flat list of combinations as one reasoning level or silently select another combination.

## Connections and turns

Before sending, verify the directory, backend, model, permissions, references, and attachments. Changes to the material or program invalidate prior authorization. Recheck the target even on a reused connection.

Send each intended request once. Distinguish unsent, possibly sent, running, and final states. Never merge tasks based on duplicate notifications, late content, or matching IDs. Unrelated messages must never extend a wait indefinitely.

### Sending local attachments

The confirmed message and attachments form one request. Before sending, check that the content is intact and the backend can transport the entire request. For both direct and queued sends, pass images to the selected model even when image support is undeclared or marked unsupported. Show the actual response or error. Never send only the text, substitute a local path for the content, or mark a failed attachment as sent. Keep a recoverable draft and explain what blocked the request.

### Adding input to the current Codex turn

Offer this action only for tasks that explicitly support extra input and whose original turn can still be verified. Require clear user intent. Never discard attached material to force the update through. Mark it successful and remove it from pending content only after receiving evidence that the target task accepted it. If the task ends concurrently, never redirect the input to the next turn automatically.

## Unknown outcomes

Once a request may have arrived, a disconnect, timeout, or exit cannot rule out execution. Retain evidence of the task, directory, and outcome. Pause automation and block conflicting writes. Never automatically resend, approve on the user's behalf, or switch threads.

Users must be able to return to the original thread and check files and external tasks. Manually lifting a restriction records only that the user checked. It neither establishes success nor triggers dispatch. The user must initiate any new action separately.

## Resumption and replay

Opening history must leave backends stopped. Before resuming, verify the source, directory, original thread, and all comparable history. Recent fragments, titles, or IDs alone are insufficient. For conflicts, occupied resources, or missing data, preserve readable history and offer recovery options. Never automatically change the thread, recipient, or sending method.

Focus verification on programs replaced at the same path, model resets after recovery, conflicts in early history, and original sessions already in use.

A fork includes the selected reply and earlier messages only. Distinguish native resumption from continuation using an excerpt. A failed fork must leave the original thread unchanged.

A side conversation shares the main session's directory and must be read-only while the main task runs. Even during execution, prefer a native fork from the most recent verifiable completed turn. If the native turn cannot be located, continue from excerpts of completed exchanges. For a turn in progress, include only a short redacted summary captured when the side conversation starts. If the first turn is still running, use only this summary. Exclude drafts, queued messages, raw tool arguments, and logs. The summary grants no execution rights. Replies stay in the side conversation. A side conversation cannot start another one.

## Context and compaction

Show current usage, model capacity, subscription limits, and the source and timestamp of the reading. Allow manual compaction only on a confirmed original thread. Disclose potential model charges in advance. Verify the request, summary, and completion separately. Show completion only after confirming it.

Allow cancellation before starting a new context. After sending, preserve earlier messages and show a divider. Subsequent requests, automatic handoffs, and new forks use only material after the divider. Queue messages that start a new context during execution. Never add them to the active task. Preserve context boundaries when restoring sessions or editing and resending messages.

## Goals

Distinguish viewing, editing, starting, pausing, resuming, and clearing a goal. Viewing or managing a goal must never include a draft or send an ordinary prompt. Only ongoing tasks authorized by the user may continue, with the original goal, thread, and permissions.

Keep approval and stop controls available while a goal progresses. Require confirmation before work continues after a pause, exit, history restoration, or loss of control. Explain any missing capabilities. Never ask a model to simulate goal controls.

## Tool receipts

Verify planning, approval, execution, completion, and actual changes independently. Overall task success does not establish that every tool succeeded. A reported write cannot establish that the file remains in that state. Retain verifiable targets, outcomes, and failure reasons. Identify missing parts of incomplete tool results.

Show the last known state of background work. Record a stop request separately from the final stop. Preserve errors and final states even for long output.

### Flow control

Bound individual inputs, backlog, and memory usage. Test historical recovery separately from live output. Slow consumers, long output, and malformed messages must never crowd out approvals, stop requests, or final results. If data cannot be received in full, identify the extent of the failure. Never present truncated output as complete evidence.

## Cross-backend handoffs

Before a direct or queued handoff, let users check the recipient, permissions, and exact content to be shared. Allow them to edit or remove material, pin key points, clear the preview, or cancel. Require fresh confirmation when the target changes. Share only confirmed material at send time. Never append later content automatically after queuing. A failed handoff must leave the original backend available for resumption.

Prioritize user requirements, confirmed additions, explicit decisions, and necessary results. Never automatically share unsent drafts, unrelated sessions, private reasoning, credentials, or raw logs. Require explicit selection for paths, including paths in messages and replies, original annotation text, attachment content, and unfinished replies.

When switching back to a previously used backend, avoid resending its own history or material already handed over. Regenerating a summary must never restore deliberately excluded content automatically. Never mark a handoff complete without confirmed delivery.

## Skill content

Distinguish selecting a capability from sharing the contents of a file. Before use, let the user assess what the recipient will receive. Recheck trust in the source and whether the content changed. Never present a newly read file as the actual material sent earlier. After a backend switch, discard skill selections that can no longer be verified.

## Sending with OpenCode

Verify the program version first during initial detection. When sending, a program whose source and model have been checked may start while the version is rechecked. Do not write any protocol messages to it until the check succeeds. Terminate the process and keep the draft if the version is incompatible.

After an upgrade, existing sessions keep their original program, data directory, and thread. During recovery, verify the working directory, permissions, and recognizable historical replies. Stop sending on any mismatch. After a project move, check only turns in the new directory. Never resend an existing conversation to the model to reconstruct history.

For manual compaction, verify the new request and corresponding summary in the original thread. The summary must contain text and finish normally without errors. A successful request, an older summary, or an idle notification alone leaves the outcome unverified. Keep internal summaries out of ordinary replies. Clear previous usage after compaction. Wait for the next model usage reading before displaying a percentage so summary output is never counted as context occupancy.

For native forks, verify the selected reply and preceding content. The copy may assign new message IDs. Exclude copied history from usage totals. If the copy boundary is uncertain, stop sending to keep later exchanges and active tool calls out of the side conversation.

Only connections that finished normally and support recovery may be retained briefly. On every send, check the target session, binding, directory, backend source, and permissions. Restore the original thread and reconfirm model configuration. A changed binding or thread within a session invalidates its old connection. To reuse a process for another existing session, the backend source and permissions must match, the thread IDs must differ, and the backend must confirm release of the old working directory. Keep late messages out of the new session and prevent it from granting old approvals. If switching is unsafe, follow the normal startup process. Never resend prompts automatically.

Keep only the most recent idle connection across the app, for at most 10 seconds. Limit cross-session reuse to prevent workspace caches from growing indefinitely. Reclaim the process early if idle memory usage after reuse is excessive or cannot be verified. On a macOS memory warning or critical pressure, immediately start reclaiming idle connections and worker threads. Resume retaining idle connections only once pressure returns to normal. Preserve session bindings during cleanup. Exclude running tasks and those awaiting approval. Release connections on stop, failure, idle expiration, or disconnection.

Send only after confirming that the current configuration matches available capabilities. Verify file and command authorization separately. Permissions with the same name across backends may differ. Preserve any trailing output after cancellation and wait for the original request's final outcome.

## Sending and stopping with Claude Code

Before command approval, explain effective system permissions and possible effects outside the project. Prevent unselected extensions from executing extra instructions. Check background commands separately after the conversation ends. An interruption response alone cannot establish that work has stopped.

## Verification

Use the same synthetic task to test normal sending, editing and resending, double clicks, interrupted dispatch, replay conflicts, and switching back to a backend. Verify recipients, authorization scope, and delivery counts. Test isolation with clues unique to the original thread and to the handoff excerpt.
