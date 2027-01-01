<div align="center">

<img src="assets/kavo/app-icon.svg" alt="Kavo icon" width="88" />

# Kavo

A native Mac workspace for coding agents.

[**Download for Mac**](https://github.com/Onion-L/Kavo/releases) &nbsp;·&nbsp; [Get started](#get-started) &nbsp;·&nbsp; [Docs](docs/subsystems/WORKSPACE.md)

<a href="./.github/readme/workspace-full.png">
  <img src="./.github/readme/workspace-full.png" width="100%" alt="Kavo on macOS with project sessions on the left, a sample conversation about duplicate payments in the center, and the Git diff for payments.ts on the right.">
</a>

</div>

Run agents in parallel and review each diff alongside the conversation that led to it. For a second opinion, annotate a line and [ask another agent](docs/subsystems/APP-SERVER.md#cross-backend-handoffs) to review it with just the context you choose.

## Get started

The alpha runs on **Apple silicon Macs**. Both the app and disk image are signed with Developer ID and notarized by Apple. Some controls are in Chinese.

1. [Download the DMG from Releases](https://github.com/Onion-L/Kavo/releases), open it, and drag Kavo to Applications.
2. [Set up a coding agent](docs/subsystems/APP-SERVER.md#model-sources) on your Mac and sign in. In Kavo, press <kbd>⌘</kbd> <kbd>,</kbd> and check its path and version under **Providers**.
3. Open a project, pick a model, and check the folder and permissions. Try a read-only question first.

> Find the code that handles retries. Which test would fail if a request ran twice?

Kavo uses your existing account. Requests can count against your quota, and [permissions vary by agent](docs/subsystems/APPROVALS.md#permission-choices).

## Working across sessions

| Task | How to do it |
| --- | --- |
| Try two fixes at once | Give each agent a [separate Git worktree](docs/subsystems/WORKSPACE.md#git-worktrees). A read-only reviewer can share a directory with an agent making edits. |
| Line up the next test | [Queue a follow-up](docs/subsystems/WORKSPACE.md#queuing-and-adding-input-immediately) with its own files, notes, and model. Edit it while the current task runs. |
| Find a past decision | Press <kbd>⌘</kbd> <kbd>K</kbd> to [search projects and conversations](docs/subsystems/WORKSPACE.md#creating-and-finding-sessions) and jump to the matching passage. |
| Revisit an earlier edit | Open the [saved diff for that turn](docs/subsystems/PROJECTS.md#per-turn-diffs), even after the file has changed again. |

<details>
<summary><strong>Permissions, stopping, and local history</strong></summary>

Check the command, directory, and access requested before approving an action. Local terminals and project scripts run with your user privileges, even in a read-only chat. Some agents can run tools directly under their own local settings.

[Stopping a task](docs/subsystems/APPROVALS.md#stopping) leaves existing changes in place. If the outcome is unknown, check the session, files, and processes before retrying. If saving fails, keep the window open and preserve the original data.

Treat [local history](docs/subsystems/PROJECTS.md#saving-and-reopening), attachments, tool output, and recovery copies as sensitive. Before moving or deleting them, stop all tasks, quit Kavo, and verify your backup. Manage provider history and remote copies separately.

</details>

## Build from source

Install Xcode Command Line Tools, [Rust](https://rustup.rs/), [Bun](https://bun.sh/), and [Native Shell](https://github.com/longbridge/nsh/releases/tag/v0.11.1) on your Mac.

1. Clone this repository and open the project directory.
2. Run `bun install --frozen-lockfile` to install dependencies.
3. Run `bun run dev` to launch Kavo.

[Development guide](docs/DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [Design](DESIGN.md) · [Acceptance criteria](docs/PRODUCT.md#acceptance-scope) · [Project rules](AGENTS.md)
