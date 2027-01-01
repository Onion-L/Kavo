# Product requirements and acceptance

<a id="current-support"></a>

## Acceptance scope

Run different local assistants in parallel on the same project. Check each task's authorization, progress, results, and state after reopening. Use the implementation, automated tests, and acceptance checks in the target environment to mark each capability as verified, unverified, blocked, or unimplemented. Prototypes, past demonstrations, and vendor claims are insufficient grounds for enabling a feature.

Prioritize local workflows for individual users. Remote connections, team collaboration, automatic sharing across sessions, and canvases require separate requirements and acceptance checks.

## Interactions and review during execution

- During a run, edit queued messages, switch targets, and reorder messages. Alternate between answering questions, handling approvals, and adding input to the current turn. Check that each action has only its intended effect, exactly once. After pausing, canceling an edit, failing, or restarting, distinguish sent messages, queued messages, and independent drafts.
- Queue annotations from multiple files with message text or attachments. Modify the files, reopen history, and check the original excerpts and warnings about stale references.
- Alternate input across multiple terminals while keeping one continuously producing output. Check the effect on other tasks when switching terminals, collapsing the panel, closing one terminal, and quitting completely.

## Codex regression checks

Verify Codex first, then repeat for each backend. Use independent configuration and disposable projects. Inject faults only in isolation.

| Scenario | Pass criteria |
| --- | --- |
| D01 First use | Start two independent tasks with an empty configuration. Identify each directory, account, and backend. Private material stays separate. |
| D02 Model selection | Choose models with different capabilities. Check the requested selection against actual feedback. Never claim a choice took effect without evidence. |
| D03 Drafting | Combine Chinese text composition, long pasted text, and file references. Preserve drafts through switching, searching, and renaming. |
| D04 Reading | While a long reply streams, scroll up, narrow the window, and switch sessions. Users can still find the original text, copy it, inspect tools, and handle approvals. |
| D05 Editing | Deny and allow verifiable file operations separately. Check the actual files, permission scope, and repeat requests. |
| D06 Isolation | Interleave two tasks. Stop one during generation and, in a separate run, while awaiting approval. The other task remains unaffected. |
| D07 Resuming | Give different threads distinct synthetic facts to remember without using shared files. Quit completely, ask each thread about its fact, and verify attribution. |
| D08 Failures | Cover interruptions before and after dispatch, loss of contact with a program, directory replacement, expired login, and save failures. Preserve drafts and prohibit silent retries. |

For the final trial, a developer completes an authorized change, review, test, and next-day follow-up in a real workflow. Record where switching to another tool was necessary and what impact it had.

## Acceptance across backends

Verify standalone use, detection, permissions, execution, stopping, and recovery for each backend before testing collaboration.

<a id="initial-opencode-checks"></a>

### OpenCode

Repeat shared scenarios with no other backend installed. Also test paths containing spaces, incompatible programs, unavailable models, configuration resets after recovery, and history conflicts. Sensitive operations must follow the current selection. Never reuse approvals across backends. After an upgrade, users must be able to check drafts and unresolved outcomes from the original backend.

<a id="additional-backends"></a>

### Claude Code

Verify managed policies, identity, effective command permissions, background tasks, and missing receipts.

### GLM Agent, Kimi Code, Antigravity, Grok Build, and Pi

For each backend, verify custom paths, independent favorites, model switching, first send, streaming replies, stopping, resuming after reopening, and handoffs. Opening a session must never start an unauthorized backend. When detection fails, approval expires, or the original thread is missing, check messages and drafts against [Input and attachments](subsystems/WORKSPACE.md#input-and-attachments). Count only verifiable local usage. Context occupancy cannot establish billable usage.

### Backends under consideration

Verify identity, billing, isolation, recovery, and deactivation separately for Gemini, Qwen, and custom backends. Enable only permissions that can be demonstrated.

<a id="future-collaboration-checks"></a>

### Collaboration within one session

- Trim shared content when switching backends, interrupt the handoff, and switch back. Removed material must stay out. The original backend continues from its own history.
- Distinguish one-time delegation from a persistent switch and from a file reference. Enable delegation only when users can see in advance what is shared, who receives the result, and what it costs, including repeated calls. Reviews and planning must demonstrably prevent unauthorized reads, writes, and tool calls. Prompts alone are insufficient.
- Verify the return destination using a clue known only to the invited participant. Simulate crashes before and after saving. Never summarize unfinished work automatically. Return completed results at most once.
- Reconfirm the target and write scope before moving from review to implementation. After a stop, concurrent write, or failed return, original results must remain retrievable and other sessions usable.

## Release checks

Test the installed app separately on each target platform. Distinguish local test doubles, live backends, and native windows. Record each check as passed, failed, blocked, or untested, with synthetic inputs and redacted evidence.

| Check | Required evidence |
| --- | --- |
| AC-01 Projects | Removing and adding the same directory restores work. History remains readable if the directory becomes unavailable. |
| AC-02 Backends | Users can distinguish an undetected backend, missing login, insufficient capabilities, and connection failure. Billing methods never change silently. |
| AC-03 Sessions | Creation, archiving, deletion, and restoration affect only the explicitly selected targets. |
| AC-04 Input and output | Input intent is unambiguous. Files that move outside the allowed scope between selection and sending are blocked. |
| AC-05 Concurrency | Content and state belong to the correct tasks. Workspace write conflicts are detectable. |
| AC-06 Permissions | Dangerous actions have explicit authorization. Background requests never take over current input. |
| AC-07 Stopping | Interruptions affect only the original task and preserve existing results. |
| AC-08 Recovery | Records are readable offline. Users can verify the original thread and actual selections after recovery. |
| AC-09 Disconnection | Users can investigate unknown outcomes manually. Operations never repeat automatically. |
| AC-10 Desktop lifecycle | Desktop launch, closing and reopening, quitting with active tasks, and canceling quit all preserve task ownership. |

Block release if permissions expand unexpectedly, tasks interfere with one another, requests are dispatched twice, or data cannot be recovered. Assess performance risks using the [evaluation rules](perf/EVALUATION.md) and retain release evidence under the [maintenance requirements](DEVELOPMENT.md#releases-and-handover).
