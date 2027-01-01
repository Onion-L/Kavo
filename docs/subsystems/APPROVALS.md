# Permissions, approvals, and stopping

## Permission choices

Default to asking every time on first use. Distinguish a one-time approval from permissions for subsequent tasks. Changing permissions leaves dispatched actions and pending approvals unchanged. Block the action if authorization is uncertain.

When the user creates a session with the same backend and source, carry over the current permissions, even across projects. When switching backends, using an unknown source, opening an external prompt, or forking, preserve read-only mode and reduce automatic editing or full access to asking every time. Never restore full access automatically on relaunch. Require read-only mode for new sessions with a [write conflict](../ARCHITECTURE.md#workspace-writes).

| User choice | Minimum acceptance criteria |
| --- | --- |
| Read-only | Available when already read-only or when the workspace has concurrent tasks. Restrictions must be enforceable. Approval cannot grant higher privileges or permit writes. |
| Ask every time | Check each sensitive action separately. Consent applies only to that action. |
| Automatic editing | Show where writes are allowed, whether commands can still run, and what network restrictions apply. State the guarantees for the specific backend. |
| Full access | Explain the risks of access outside the project, network use, and command execution. Require explicit confirmation on first use and again after reducing privileges. |

Before expanding permissions, show the backend, scope, effective time, and additional risks. Focus the safe choice by default. Accepting the default, closing the dialog, or clicking outside it must never increase permissions. Preserve the draft and original permissions after failure or cancellation.

A backend's access to a model service is independent of network access by tools. Verify what the tool policy actually protects. Never describe a behavioral agreement as system isolation.

### Other local assistants

GLM Agent accepts only verifiable one-time approval options. Reject writes whose target cannot be reconstructed. Pi offers only read tools by default. In ask-every-time mode, both commands and writes require approval. Automatic editing permits only workspace writes whose original text and target can be verified. If approval is unavailable, never fall back to direct execution. Neither backend may present tool restrictions as an operating system sandbox.

Kimi Code, Antigravity, and Grok Build may run tools directly according to local configuration. When per-action approval and read-only boundaries cannot be verified, require confirmation of local CLI permissions before sending and treat the task as write-capable. Confirm again after a backend switch or app relaunch. If the backend still requests individual approval, deny it when a trustworthy target or one-time option is missing.

## One response per request

Trace every approval to the requesting session, executor, operation, and time. Before allowing it, check the original command, working directory, write target, or diff. Deny execution if required information is missing. Never infer authorization scope from a summary.

- For changes, recheck the original content and target identity at confirmation. Stop and verify again if a proposed new target already exists or a link, path, or replacement range is ambiguous.
- For background commands, explain that work may continue after the conversation ends. State separately what stopping will cover. Keep risks visible outside the task title.
- Switching sessions preserves ownership. Old actions expire on reconnection, ID reuse, withdrawal, or completion of the tool or turn. Repeated clicks must never send another response.
- Approval authorizes an attempt only. Check the tool result, overall turn outcome, and file changes independently.

## Answering Codex questions

Distinguish answers required by the current turn from optional follow-ups after completion. Questions and answers belong solely to the original session. Keep them separate from the message draft. Support selecting, undoing, adding text, and skipping. Skipping grants no permission.

Stop accepting answers once the current request expires. Only the user may initiate follow-ups in the original thread. Preserve the current draft, attachments, and queue. Dismissing a follow-up clears only the local reminder. After a backend switch or rollback, prevent submission to the wrong recipient.

Allow the user to continue answering when dispatch is known to have failed before sending. If an answer may already have been sent, keep a way to check. Restoring the UI must never resend it. Unsubmitted answers should stay out of history.

## Claude Code and ACP questions

Before answering, verify that the question came from the active executor and the answer meets the allowed choices and types. Reject forms that request secrets, impersonate approvals, steer users to external logins, or cannot be displayed clearly. Text in a question cannot authorize file access or commands. A read-only task that allows questions must remain read-only.

## Stopping

| When the user stops | Expected outcome |
| --- | --- |
| Confirmed unsent | Preserve the draft and make no external calls. |
| Waiting for authorization or an answer | Expire the old request immediately without choosing on the user's behalf. |
| Request may have arrived | Direct the stop request only to the original task. Keep received content and verify the final outcome. |
| No reliable final state | Follow the rules for [unknown outcomes](APP-SERVER.md#unknown-outcomes). |

Acknowledgment of a stop request, a responsive UI, or process exit alone cannot establish that a task has stopped. Attribute late results to the original task. Stopping a conversation leaves file changes and independent background jobs in place.

## Verification

Interleave two tasks in one project. Simulate ID reuse, delayed replies, and reconnection. Test allowing, denying, skipping, stopping, and exiting without a reply. Verify what the original executor received, how often, and which files changed. Risks and the deny action must remain clear in a narrow window. Background approvals must leave focus intact.
