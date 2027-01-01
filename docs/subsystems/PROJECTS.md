# Projects and sessions

## Working directories

Determine the scope of work from the actual directory identity. Distinguish directories with the same name and prevent aliases from bypassing [concurrent write restrictions](../ARCHITECTURE.md#workspace-writes). If a path is replaced, redirected, or becomes invalid, keep its history readable. Never transfer an existing task to the new directory.

Each standalone conversation gets its own empty directory. The local account and user configuration remain shared. Reopen within the original scope. Never silently recreate a directory or fall back to a parent repository. When a fork shares the original directory, tell users that files stay in place without copying or rollback.

Show the full target during project selection and prevent accidental selection of the home directory or filesystem root. Check that file references remain inside the project both when selected and when used. If a path becomes invalid, keep the draft and identify what needs to be selected again.

### Local attachments

Distinguish sending a project path from sending the content itself. Let users preview selected attachments and restore them with their draft. Avoid sending unrelated metadata. Never silently omit missing, damaged, or unsupported content.

Session cleanup must preserve material still referenced by other records. Existing content must remain readable and verifiable after disabling imports. Manage copies in external services and backups separately.

## Saving and reopening

On reopening, show the session index and the most recent twenty turns of the current session first. Load messages for other sessions when users switch to them. Allow paging back through older records. Prioritize unfinished requests, outcomes awaiting verification, and records that depend on their position in history. Search must cover unopened sessions. Load the required history before forking, rolling back, or handing off. If older records fail to load, keep current content visible and allow a retry.

Support offline browsing and search. Drafts, attachments, and references must remain available in their original session after switching projects, searching, editing queued messages, or reopening. Failure of an older task must never overwrite a newer draft.

Allow only one Kavo process at a time to use a given local history. This prevents development and installed builds from editing drafts concurrently or misidentifying active tasks. A second process should report that the history is in use and offer to quit or reopen the records after the first process exits. Processes using separate history directories are independent.

On save failure, identify unsaved content, keep the original draft, and offer viable recovery actions. Allow retries for temporary write failures. On a record version conflict, stop writing stale content. Never clear records or overwrite the other writer's changes. Follow [Closing and quitting](WORKSPACE.md#closing-and-quitting) on exit.

### Moving between projects

Before a move, show the original session, destination path, and consequences. Recheck the destination directory's identity after confirmation. Keep local conversations, drafts, attachments, unread status, and historical diffs. Leave project files in place. File restore points for the original directory expire. Preserve read-only mode and reduce automatic editing and full access to asking every time.

Disconnect from the old directory. Preserve original threads and existing context for backends that support changing directories. On the next send, verify and restore the original thread in the destination directory following [Resumption and replay](APP-SERVER.md#resumption-and-replay). If restoration fails, preserve the draft. Never automatically open a new thread or send an excerpt instead. A move leaves existing fork and rollback boundaries unchanged.

OpenCode may reuse the old directory on resumption or reject cross-repository moves. If an OpenCode thread exists, obtain separate consent before moving to start a new OpenCode thread from an excerpt on the next send in the new directory. Other backends keep their own original threads. Reconsider direct resumption once OpenCode can confirm the actual working directory after cross-project recovery.

Prompt users to resolve active tasks, approvals, unanswered questions, unverified outcomes, terminals, attachment imports, queued messages, or unfinished handoffs first. Remove draft references to files, skills, or diff annotations that depend on the original directory before moving. Never substitute identically named material in the new directory. Preserve the original ownership and ordering on cancellation, verification failure, or save failure.

## Edit from here

Before confirmation, show the range of conversation to remove, whether the current draft will be overwritten, and whether files will change. Leave everything intact on cancellation. Prevent changes to the basis of a task while it runs, awaits approval or dispatch, is being handed off, or has an unknown outcome.

- **Roll back the conversation only.** Restore the original input, references, attachments, and annotations. Leave the working directory intact. Subsequent sends must exclude context that contains retracted content. Never claim that original backend history or backups have been erased.
- **Also roll back files.** Require separate confirmation. Explain in advance that this may overwrite user changes or delete new files and cannot undo external effects. Never change commits, staged content, or files outside the scope.

Offer file restoration only with evidence that recovery material is complete, the directory and repository state still match, and no writes conflict. Otherwise keep the conversation-only option. Recheck every target before overwriting. After failure, preserve recovery material and identify files requiring manual checks. Never promise complete rollback after a power loss or an interrupted write across resources.

## Session visibility and deletion

Archiving must be reversible. Removing a project changes only its visibility. Confirm the scope of permanent deletion. Leave the actual project, standalone working directories, backend history, and external backups untouched.

Include active tasks, unfinished imports, and hidden terminals in the checks. If an operation cannot finish, keep the affected item visible and explain the blocker. Reuse an empty session only when it has no content, bindings, or processes to preserve and its configuration matches user expectations.

## Git diff sources

Displaying diffs may invoke Git to read version information. Never implicitly launch external diff tools, text converters, or other programs, or write to the index or files. Indicate gaps caused by non-text content, size limits, missing baselines, or read failures.

- Compare the workspace against the merge base of the baseline branch and current commit. Include uncommitted changes and untracked files, counting net changes per file. Without a baseline, compare against the current commit. Without commits, start from an empty directory.
- Compare staged changes against the current commit and unstaged changes against the index. Compare a branch from the merge base to the current commit and a single commit against its first parent. The latter two exclude uncommitted changes.

### Per-turn diffs

Historical diffs may include concurrent manual edits. Avoid attributing all changes to the backend. Never reconstruct a diff from current files when verifiable before and after states are missing. Saved versions remain independent of current files and restoration capabilities. A save failure must leave the task outcome visible. Deleting or rolling back history affects only material belonging to that history.

## Local instructions

Discover material only within the user's trusted scope. Distinguish project and personal sources with the same name. Revalidate the source if anything changes between selection, expansion, and use. Ordinary templates produce editable text only and never run commands.

## Verification

In a disposable project, simulate path replacement, out-of-scope references, overlapping writes, and external changes separately. Use identical inputs to test cancellation, conversation-only rollback, rollback including files, and failure midway. Compare original files, permissions, staging state, history, drafts, and results after reopening. Also verify restoration from the archive, removing and adding a project again, and cleanup of shared attachments.
