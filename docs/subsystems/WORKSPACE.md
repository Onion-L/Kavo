# Workspace interaction requirements

## Main workspace

Users can read, draft, and handle other tasks during execution. Navigation, input, approvals, and reading each retain their own target. Resizing or collapsing panes must preserve work. Make the input destination clear and distinguish sent content from content the user can still edit.

### Creating and finding sessions

Distinguish project sessions from standalone conversations. Keep session creation and target verification available with the sidebar collapsed. Explain the scope of filters, archives, and search. Filtering leaves project totals unchanged. Support search by project, title, body, draft, and references, including file and attachment names in queued messages.

Selecting a text excerpt in ⌘K shows and highlights that exact occurrence. ⌘F searches the current session, file preview, or loaded diff using the displayed text, ignoring case. Allow navigation to separate matches in one message. Enter and Shift+Enter cycle forward and backward. Esc exits search and restores the reading position without changing the draft or stopping execution.

Diff search must indicate the loaded range. Search additions and deletions, counting shared context once. Expand a collapsed file to the matching line without adding an annotation or marking the file reviewed. Preserve line numbers, columns, and line ranges in project code links such as `example.ts:529:12` and `example.ts#L529-L532`. Restore the previous reading position on return to the session.

Show the same project icon in the sidebar, title bar, project card, and project picker. By default, generate the icon from the first character of the project name. Standalone conversations keep the dashed folder icon. Open the project image picker from the project menu or Settings → Projects. Search by name or path and preview PNG, JPEG, WebP, SVG, or ICNS images within the project. Skip dependency and build directories and symbolic links. Indicate when the result limit cuts off the list. Let users choose an external image through the system picker at the bottom or restore the default at any time. Accept only pure vector SVGs without scripts, entity declarations, or external references. Extract only safely decodable PNGs from ICNS files. For invalid or oversized images and load or save failures, retain the previous display or fall back to the default. Explain the reason in the current view.

The inbox at the top of the sidebar shows no count. When items need attention, show an accent-colored dot at the top right of its icon. With the sidebar collapsed, ⌘⇧I opens the inbox. Across projects, list pending approvals, unanswered questions, outcomes to verify, failures, and unread sessions in that order. List each session once. Direct switching preserves drafts and reading positions. Viewing, marking read, and pinning never count as approval, an answer, or verification. Allow dismissing failures individually while retaining their records. Alert again on a new failure.

Leave the right side of ordinary session rows empty. Omit draft indicators, dates, and times. Show a spinning ring during execution and a stationary one with Reduce Motion. Use distinct static icons for pending approvals, unanswered questions, outcomes to verify, failures, and active terminals. Retain status text in tooltips and screen reader descriptions. On hover, keyboard focus, or menu opening, show only the ellipsis button on the right. Keep the title's position and width stable.

Opening a session dismisses only the current failure or verification alert in the sidebar. Keep records, filter results, and inbox items. Alert again for new events.

Project sessions and standalone conversations share a Pinned section above the project list. Display a pinned session once, with its source available on hover. Opening it leaves its original project collapsed. Unpinning returns it to its original group. Apply the current filter to Pinned and hide the section when empty.

While dragging a session in the sidebar, show an insertion line before or after the target row. Allow reordering within Pinned, standalone conversations, and each project. Retain the order on reopening. When “Running sessions first” is enabled, continue grouping by running state. Dragging leaves the current session selected. Cancel on Esc or release over an invalid area.

“Move to project…” in the session menu lets users find other projects by name or path. Dropping on a session in another project preselects that project and remembers the insertion position. Dropping on a project heading places the session first in the group. Empty and collapsed projects can also receive sessions. After confirming a [move between projects](PROJECTS.md#moving-between-projects), expand the destination project. Unpin sessions moved into the project list.

Mark a session unread when it finishes or fails outside the foreground view. Opening it clears the unread state. Support manual marking as well. Preserve unread and pinned states on reopening. Exclude archived sessions and removed projects from the inbox, unread list, and pinned list. Marking everything read leaves hidden sessions unchanged.

For new project sessions, standalone conversations, and reused empty sessions, prefer the designated default provider. Otherwise use the current composer's provider or the last one used. Choose only enabled providers. If the previous selection is disabled, use the first enabled provider in list order. Retain valid model and reasoning effort choices from the same source. Recheck before sending and prompt for a new choice if invalid. Follow the [permission inheritance and reduction rules](APPROVALS.md#permission-choices).

New sessions start without existing drafts, attachments, history, queued messages, or approvals. Later adjustments remain independent.

### Settings and notifications

Make settings searchable and allow users to cancel or revert changes. Distinguish preferences saved immediately, backend paths that can be canceled before applying, and temporary previews. Reset only the indicated scope. Preserve logins, model choices, scripts, drafts, and custom creations. Identify unapplied changes after insufficient permissions or save failure.

Show local paths and the default provider for new sessions in the provider list. Opening the list or detecting again looks only for program files. Allow configuration even when the program is missing. Expand an entry to edit its path, refresh models, or manage favorites. Preserve pending paths when changing rows or searching. Require an explicit refresh per provider. Distinguish the current session binding from the new configuration and follow the [model source checks](APP-SERVER.md#model-sources).

When models fail to load, offer retry and a link to the provider's settings beside the composer. When local CLI permissions are missing, let users inspect them directly. Keep the notice on cancellation and dismiss the corresponding notice after confirmation. Both actions preserve the draft without sending.

Save provider toggles immediately and keep at least one enabled. Disabling the designated default restores “Last used.” Remove disabled providers as new targets from menus and shortcuts. Existing bindings, drafts, queued messages, and handoffs awaiting confirmation keep their original target to prevent unintended recipient changes.

Notifications require opt-in. Reveal only essential status for background tasks. Keep questions, commands, and message content off the lock screen. Check that the original item still exists when opening a notification. Privacy masking must cover search, previews, goals, tasks, output, and message content.

### Appearance and themes

Offer light, dark, system, and custom appearances. Label color mode thumbnails and clearly indicate the single current selection. Make the scope of preview, apply, undo, and reset clear. Preserve originals when editing built-in styles. Before importing, check readability, compatibility, and naming conflicts. An import failure must preserve the selected theme.

Chinese and English text, code, and terminal symbols must remain legible if fonts fail or lack glyphs. Make previews comparable with the actual workspace. When high contrast, reduced motion, and transparency conflict, prioritize the legibility of text, focus indicators, and warnings.

### Usage statistics

Break down usage, estimated costs, and limits by time and backend. Indicate scope, last update, and missing sources. Avoid double counting. Never label unknown prices, missing records, or failed reads as free. Estimates are distinct from bills, and historical quotas cannot establish a live balance.

Allow one reporting period and multiple providers. Keep the filters and close button in place when switching metrics. Prioritize dates and totals in the time breakdown. Allow horizontal scrolling when some provider columns do not fit.

Viewing local statistics must never start a new model task or read login secrets. After filters change, keep previous results distinct from the new scope. Distinguish errors from partial results.

### Input and attachments

By default, preserve capitalization, spelling, and punctuation. Apply system autocorrection to the message composer only after explicit opt-in, including after inserting a skill. This setting leaves handoff content, diff annotations, theme JSON, commands, paths, and search terms unchanged.

Preserve indentation and trailing newlines when sending ordinary messages immediately, queuing them, or adding them to the current turn. Also preserve the original text of saved diff annotations and project script commands. Whitespace alone cannot be sent as a message. Control commands may still have surrounding whitespace.

Once a message enters the conversation, retain its original text, references, attachments, and annotations even if unsent, execution fails, or a handoff is rejected. Show delivery status and known errors, including after reopening. Never repopulate the composer automatically or overwrite a newer draft. If validation or saving fails before the message enters the conversation, keep the draft in the composer.

Keep undo, redo, selection, and input method composition isolated by session.

Before sending, let users distinguish path references, attachment content, quoted selections, and diff annotations. Each can be inspected, replaced, or removed independently. Never interpret pasted plain text as permission to access files or run commands. If the user switches sessions during import, attach the result only to the original draft.

Use neutral colors for reference cards in the composer. Show comments on a separate line from the excerpt or source. On hover or keyboard focus, show a close button only on the active card. The ellipsis menu lists numbered excerpts and comments. Allow individual editing and removal, or removal of all references. Removing a reference preserves draft text and the message being replied to.

Allow multiple selections from terminals, source files, and Markdown previews in the current draft. Show each source. Include line numbers at selection time for source and terminal text. Never present preview text as having source line numbers. Before sending, let users review the original, narrow the selection, comment, or remove it. Allow queuing alongside diff annotations. Send only retained excerpts, sources, and user additions. Never fetch the text again because the terminal scrolled, a file changed, the worktree switched, or a session reopened.

### Skills and slash commands

Distinguish finding candidates, inserting templates, selecting skills, managing sessions, and requesting model output. Pasting a skill name does not select it. Allow source inspection, removal of selections, and editing of expanded text. Revalidate capabilities and sharing scope on backend changes.

Show only built-in actions available to the current backend and session. Place model and permission controls last among built-ins. Allow further input after target selection. Fork from the most recent completed reply and preserve the original session. Prefer current quota readings. If live readings are unavailable, allow viewing existing historical snapshots.

A main session can start a side conversation as soon as its first turn begins running. Allow an immediate question or an empty composer. Show both conversations side by side in wide windows. In narrow windows, provide a way back from the title bar. Only the active session receives input and approvals. Side conversations keep separate messages, drafts, and task states. Reopen them from the main session's title bar. Show retained side conversations separately when the main session leaves the list.

### Queuing and adding input immediately

By default, Enter sends immediately. During execution, prefer adding input to the current turn. If the turn cannot accept it, retain eligible content for the next turn. ⌘Enter queues a message. A queue created while idle starts paused. Shift+Enter inserts a newline. With “Use ⌘Enter to send” enabled, Enter inserts a newline and ⌘Shift+Enter queues a message. While editing a queued item, both send and queue only save the edits.

In the composer's model menu, clicking a provider or using its shortcut applies the valid checked model and reasoning effort from that source. Update the composer to show the next send's selection and keep the menu open. If no checked choice is valid, preserve the original selection until the user chooses a model. After switching sources or closing the menu, late list results must never change the destination.

Support queuing multiple messages. Each retains its text, attachments, references, annotations, skills, and execution choices. Show whether a model selection affects the composer or a specific queued message. Changing one item's target or effort leaves the current task, other items, and composer untouched. On backend changes, offer [handoff preview and editing](APP-SERVER.md#cross-backend-handoffs).

| Intent | Acceptance criteria |
| --- | --- |
| Reorder or remove | Affect only the selected item. Show the remaining order and keep every item accessible in long queues. |
| Edit a queued message | Save in place. Cancel leaves the item intact. Both actions restore the independent draft. Finishing the previous turn during editing must never trigger premature sending. |
| Pause or resume | Pausing blocks only subsequent dispatch. Ordinary sends keep the queue paused. Users can append messages and send a chosen item individually while idle. |
| Add input to the active task | Allow only when the [acceptance conditions](APP-SERVER.md#adding-input-to-the-current-codex-turn) hold. Make the difference from sending next turn clear. |
| Continue automatically | Advance only after the previous turn succeeds and the result is safely stored. Wait for user direction after a stop, failure, unknown outcome, unconfirmed addition, invalid setting, or restart. |

On failure, retain unsent material and order. Identify the item requiring attention. Interpret each user action as exactly one of adding input, queuing, or sending a new message.

### Menus, approvals, and progress

After a target change, old actions must never affect the new target. Keep confirmation and cancellation independent for completion, input methods, permission changes, and approvals.

Distinguish plans, ongoing goals, background commands, and pending decisions. Keep progress, failure, and pending states visible with details collapsed. Count only final outcomes as complete.

### Reading conversations

- In sessions of at least two turns, keep navigation ticks along the left edge of the reading area. Indicate visible turns as the user scrolls. Ticks start at 8px wide. Show a preview on hover or keyboard selection. Extend the selected tick rightward from its left edge to 24px. Taper nearby ticks progressively and keep distant ones at their original width. On pointer exit, hide the preview and restore all widths. Keep text unobstructed in narrow windows.
- Allow free upward scrolling during generation. Restore the reading position on return. Support previewing, locating, and returning to the latest content in long sessions. Quick browsing must never run scripts in messages or automatically fetch external images.
- Intermediate steps may collapse. Keep the last valid answer, failure reason, file changes, and background work available for inspection. Never invent timings without reliable evidence.
- Preserve formatting when copying replies. Quotes and replies must support locating the source, adding comments, and undoing each independently. Never silently expand the excerpt when a selection crosses turns.
- Let users inspect the actual prompt text before sharing. Preview external links first. They must never overwrite a draft, read referenced files, run commands, or send automatically.
- Fork only from a verifiable completed reply. Switch only after a successful save. Start numbering at “Original title (2)” and skip existing names in the same project or standalone list. Continue the same series on subsequent forks. Distinguish this from “Edit from here,” which changes the original session.

### Workspace card

Let users verify the project scope, choose a local application, and inspect branches and changes. Prioritize the conversation when space is tight. Keep standalone sessions independent of other projects' state. Avoid exposing unrelated identities in local information.

The main button and ⌘O open the project in the default app. List detected apps in this order — Cursor, VS Code, Zed, Antigravity, Finder. If the default is missing or invalid, prefer Zed, then the first available app. With no available app, hide the button and explain why on ⌘O.

Show a dropdown arrow only when several apps are available. Float the list below the button without expanding the card. Mark the default with ⌘O. Esc or clicking outside closes only the list. Open the app immediately on selection and save it as the default only on success. Explain failures.

Require explicit action to run project scripts. Identify the target terminal first and warn that the foreground program may receive input. Prefer the active interactive pane, avoiding terminals occupied by worktree setup commands. Open a new pane if none is available. Saving a script leaves the project unchanged and runs no commands.

Check repository use and unresolved outcomes before switching branches. If an external hook fails, check the actual branch again. Never assume the switch failed and retry automatically.

### Git worktrees

From a Git repository root, open existing worktrees or create a sibling worktree from the current commit or a local branch. Before creation, show the branch, starting commit, and destination. Explain that uncommitted changes and drafts stay in place. Reuse the existing directory for a branch already checked out elsewhere. If opening fails after creation, preserve the new directory. Retry only opening the project.

Manage each worktree's sessions by its own directory identity. Switching worktrees preserves the directories of existing sessions, terminals, and diffs. Worktrees share Git branches and commits. They provide no process or account isolation.

After creation, users may open the worktree directly or configure its environment first. Existing worktrees also support installing dependencies, running tests, and starting the project. Let users check the working directory, branch, commit, and exact commands. Creating, opening, and reading configuration must never run setup commands automatically. After confirmation, execute steps in the selected order in a dedicated terminal. Recheck the target before each step. Stop after a failure or interruption. Retry only the affected step.

Users can return to a worktree terminal to inspect output, exit results, and local ports open for listening by processes still under its control. Distinguish a failed port query from no listening ports. Never automatically rerun setup commands after closing a window.

Removing a project or archiving a session leaves the worktree intact. Removing a worktree requires separate confirmation of its directory, branch, and commit. Preserve the branch and session records. Disable direct removal for the main worktree, the current directory, locked worktrees, and worktrees with a detached HEAD.

Block removal if the directory or revision changed, the worktree is busy, a Git operation is unfinished, there are uncommitted changes or untracked or ignored files, checks are incomplete, or outcomes are unknown. List blockers, distinguishing active sessions, local configuration, dependencies, and build artifacts. Show only filenames without reading configuration content. Allow users to locate sessions, open the directory, and recheck. Verify again after confirmation. Never clean up files automatically.

## Right panel and files

Support stepwise directory browsing. Both keyboard and pointer users can expand folders, go back, and retry. Keep previews read-only and distinguish source from rendered content. Never briefly show old content under a new path during a file switch. Restore the previous review position when separate task details close.

### Git review

Label the comparison base and time range for current changes and per-turn diffs. Allow annotations on contiguous lines on either side of a diff across files. Let users verify excerpts and sources, edit feedback, and combine it in one draft. Annotations alone can be sent or queued.

Clicking change statistics on the card opens the overview for the same scope and clears filters. Use identical project boundaries and line-count rules in both places. Preserve overall statistics when loading patches on demand.

Browse changes by project directory. Support filtering files, reading diffs continuously, and opening separate file tabs. Track review status by project, review scope, and file version. Mark updated content unreviewed again. Beyond the preview limit, keep the file accessible and explain the scope of the counts.

Never silently move an annotation to similar text after a source change. Keep stale excerpts and require explicit confirmation to update their location. Adding an annotation to a draft never sends it automatically. Preserve sent annotations exactly.

### Selecting changes to commit

In the changes panel, select files or independently applicable text hunks for the commit. Select staged, unstaged, and untracked content separately. Review status has no effect on selection. Leave unselected changes in their original index and working tree states. If a selection cannot be applied independently, explain why without widening it automatically.

Before confirmation, show the target repository, branch, starting point, actual patch, and commit message. Recheck on confirmation and require a new preview if the target, index, or selection changed. Block commits on conflicts, unfinished Git operations, or overlapping write tasks. Commit locally, respect repository Git hook settings, and never push automatically.

After committing, show a copyable commit ID. If a subsequent update fails, retain the known result and prompt users to check the index. If the outcome is unclear, require Git history verification and prohibit automatic retries.

## Local terminal

Terminals belong to sessions. Allow horizontal or vertical splits in the current group and creation of separate groups. A split starts an independent process beside the current pane and redistributes the group evenly in the chosen direction. Explain the split limit when reached and keep new groups available. A single terminal should leave the full title row available. With multiple terminals, let users locate and switch by group and end each terminal individually.

Input, copy, interrupt, and resize affect only the target terminal. Use terminal shortcuts while the terminal has focus. Restore conversation shortcuts upon returning to the draft. Prefer the neighboring pane when closing the current pane. Ending a background pane must preserve foreground input. Return to the conversation when the last terminal exits.

Collapsing, switching sessions, and closing a window must keep processes alive. Before explicit termination, verify the target and explain the impact of losing output. Include hidden processes in deletion and quit safeguards. Never replay commands on relaunch. Limited scrollback cannot serve as a full session record.

Terminals and project scripts run with local user privileges, outside the conversation's read-only restrictions. Pasting a newline may execute a command. Stopping the terminal cannot guarantee cleanup of services that have detached from it.

## Closing and quitting

Distinguish closing a window from fully quitting. With active tasks, let users return to the workspace or explicitly choose to stop and quit. Bound the wait for results and flag unconfirmed operations for verification.

Both closing and quitting must wait for pending saves. Avoid repeat writes when saved data has no newer changes. Let users return to the draft on save failure. On a [record version conflict](PROJECTS.md#saving-and-reopening), prompt users to copy their drafts first. Require explicit confirmation to discard this window's unsaved changes before quitting. Still require confirmation to stop active tasks.

## Shared components

Use consistent keyboard behavior, focus feedback, reasons for disabled states, and cancellation for the same interaction. When a shared control changes, verify normal, empty, error, and restricted scenarios that depend on it. Keep preview-only interactions separate from commitments about production availability.

## Verification

Switch repeatedly between sessions with drafts and sessions running tasks. Interleave completion, queue management, approvals, file review, and terminal actions. Compare content, focus, background processes, and external calls before and after.
