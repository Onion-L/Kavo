# Architecture constraints and decisions

## Runtime

Users authorize a specific action on a specific target. Opening the app, browsing history, restoring a window, and switching sessions never grant permission. Long-running tasks must be independent of the visible page. Changing views must preserve task ownership. Contain failures within the affected operation.

## UI and native interfaces

The UI conveys intent and presents evidence. Immediately before causing a side effect, the executor must recheck the target and permissions, regardless of whether a button is visible or was previously enabled. General-purpose controls must never access projects, storage, or backends on their own. Isolate preview data from production data.

## Storage and recovery

Backend history, local conversations, and files on disk are independent. If one is missing, the other two cannot establish successful execution.

Before any possible side effect, persist enough information to identify the operation. After an interruption, distinguish requests known to be unsent, operations with known outcomes, and those that still need verification. If the outcome cannot be saved safely, block actions that depend on it. Routine records should exclude credentials, private reasoning, and unrelated raw traffic.

### Upgrading from a single binding

Keep legacy records readable in read-only mode when their origin is uncertain. Never guess the backend, permissions, or thread, or infer attachments, skills, or authorization from plain text. Stop migration on incompatible formats or conflicting bindings and preserve the originals. Upgrades must never allow old tasks to execute again.

### Sessions and messages

Store workspace settings, the session index, turns, and messages within turns separately. Editing titles or drafts must leave completed conversations intact. Check the original version and retained range on incremental saves. Apply messages, attachment references, receipts, and selection in one transaction. Unloaded records must never be treated as empty.

Appending or updating one turn may read just the last turn and write it back at its original position. A unique index prevents duplicate turn keys within a session, including unloaded history. Read the full session whenever checking retention, bindings, or pending questions requires historical context. Recording a receipt may use the last turn to verify the request.

Always verify outgoing content, source, permissions, and receipts before dispatch. When reusing a Codex connection, retain all turn IDs used under the current binding to avoid mistaking an old result for a new one. On reconnection, also check all comparable replies, including the earliest records. If the index is missing, read the original records. Stop dispatch if required history is incomplete.

Before upgrading an old database, make an independent backup and merge the latest selection and drafts. Rehearse migration on a copy and verify complete records and receipts. Then apply the same migration to the original. Roll back on failure and keep the original.

Draft text may be saved separately when nothing else changes. Reopening, dispatching, and the next full save must all see the same latest draft. If skill references or other content change, validate and save them together.

Navigation leaves the content version unchanged. Out-of-order saves must never overwrite newer content or selections with older values. Test rapid switching, quitting immediately after editing, and save failures.

## Workspace writes

Detect conflicts by checking whether actual directories overlap, including aliases, identical directories, and ancestor or descendant paths. Two managed tasks that might write must never occupy overlapping scopes concurrently. Read-only work may proceed in parallel and must never gain write access automatically. For unknown outcomes, keep protections in place until the user checks.

Terminals and external editors can change files independently. Check again for conflicts before overwriting files, switching branches, or rolling back. An idle managed task list alone cannot establish that a directory is safe.

## Context across backends

Each backend resumes only its own original thread. It inherits no authorization, approvals, or undisclosed content from another backend. Withdrawing an unsent handoff must preserve the original history.

## Harness

Verify the model source, write permissions, and thread recovery capabilities independently. Recheck after program upgrades, replacements, or configuration changes. Never silently switch programs or billing sources.

### OpenCode configuration and recovery

OpenCode provides evidence of history, compaction, and forks through a local native service. The native layer starts and cleans up the service. Authenticate each process separately, connect directly on the local machine, and never follow redirects. Stop dispatch if the service identity, working directory, or access scope is uncertain. If upstream changes history or permission semantics, revalidate existing sessions before extending compatibility.

Verify configuration isolation during detection, sending, and recovery. Project content must have no power to enable plugins, expand access, or switch identities on its own. The backend may reset selections after recovery. If request conditions cannot be confirmed, stop sending and preserve the draft as described in [Input and attachments](subsystems/WORKSPACE.md#input-and-attachments).

### Additional backends

Define the limits of authorization, stopping, recovery, and deactivation before adding a backend. Users must explicitly select custom programs. Display the actual target and preserve the intended arguments. Saving configuration must never launch a program. Omit conversation content from capability probes.

## Architecture decisions

Keep the original applicability conditions when revisiting a decision. Explain how alternatives meet the same acceptance criteria.

### ADR-001 UI and application logic

Windows can be created and destroyed repeatedly. Correct behavior must be independent of whether a particular control stays mounted.

### ADR-002 Process model

External programs may block or lose contact. Support independent cancellation, explicit cleanup, and bounded backlogs while keeping other sessions responsive.

### ADR-003 Session ownership

Titles, displayed paths, and focus can change. Ownership must remain verifiable across switches, duplicate names, and late events.

### ADR-004 Local persistence

Storage must support offline reading, consistent saves, backup and restore, and long-term migration. Before replacing it, demonstrate equivalent behavior with historical samples and recovery from interruptions.

### ADR-005 Execution protocols

Operations with the same name can differ in authorization and failure behavior. Shared interactions must preserve differences that matter to user decisions.

### ADR-006 Approval ownership

Reconnections can reuse IDs. An approval may answer only its original request.

### ADR-007 Unknown outcomes

An external action may take effect before a reply arrives. Preserve evidence when a receipt is missing and avoid repeating the action.

### ADR-008 Long-term compatibility

External execution services may shut down. Users must still be able to retrieve their work even if they can no longer run tasks.

### ADR-009 Separate sessions and native bindings

Switching backends does not require copying the session. Never present an excerpt shared across backends as native thread resumption.

### ADR-010 OpenCode first

Validate shared boundaries with a second independent backend. Prove that it works without the original backend before extending the approach to other integrations.
