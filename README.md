# Kavo

Kavo brings local AI coding assistants into one workspace. Draft tasks, review permission requests, inspect results, and pick up interrupted work.

## Try Kavo on macOS

Set up the tools listed in the build configuration, install the locked dependencies, and start the desktop app with the development script. To send a message, you need a trusted local assistant, an active login, and an available model. Check compatibility against the configuration, backend validation, and local detection results.

For your first session, use a disposable directory and synthetic content. Check the billing account in the assistant, then verify the backend, directory, and permissions in Kavo. Start with a short question that needs no tools. Deny one file edit, allow another, then reopen the session and check the results. Live requests may consume your quota.

Grok Build uses the SDK by default. You can select the legacy Grok CLI separately in backend settings. Each requires its own login and can only resume its own conversations.

## Common tasks

| Question | Start here |
| --- | --- |
| Can multiple tasks change the same files? | [Projects, forks, and rollback](docs/subsystems/PROJECTS.md) |
| How do I queue follow-ups, annotate changes, or run terminals in parallel? | [Workspace](docs/subsystems/WORKSPACE.md) |
| What gets shared when I switch models or backends? | [Execution and handoffs](docs/subsystems/APP-SERVER.md) |
| What requires confirmation, and what should I check after stopping a task? | [Permissions and interruptions](docs/subsystems/APPROVALS.md) |

## Permissions and interruptions

Grant the minimum permissions needed. For read-only work, verify that the session is in read-only mode. Before approving an action, review the full command, working directory, network access, and any access outside the project. Terminals and project scripts run with your local user privileges, even in a read-only chat.

Stopping a task leaves existing changes in place. If the outcome is unclear, check the original session, files, and processes before retrying. If saving fails, keep the window open, preserve the original data, and check available space and access permissions.

## Local records

Treat conversations, attachments, tool output, historical diffs, and recovery copies as sensitive. Before moving or deleting data, stop all tasks, quit the app completely, and verify that you can read the backup. Clean up project files, app records, backend history, and remote copies separately.

## Contributing

[Product acceptance scope](docs/PRODUCT.md#acceptance-scope) · [Interaction design](DESIGN.md) · [Architecture](docs/ARCHITECTURE.md) · [Development and maintenance](docs/DEVELOPMENT.md) · [Project rules](AGENTS.md)

The documentation describes requirements. Verify actual capabilities against the source, tests, and results in the target environment.
