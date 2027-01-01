# Early product proposals for Kavo

2026-12-26 · The proposal is based on `765ea9f`. The version order, access sequence, and project timeline mentioned below were estimates at that time. For current features, see [Support Scope](../PRODUCT.md#current-support); for the backend sequence, see [ADR-010](../ARCHITECTURE.md#adr-010-opencode-first); and for release conditions, see [Products and Acceptance](../PRODUCT.md).

The developer provides the release objectives, acceptance checklist, and materials for review. The list of items to be addressed is not listed in advance. First, let the team conduct a read-only check to see if any items are overlooked. List the corresponding code versions, tests, and original sessions. Items that require decision-making by the team should be returned to the developer.

After changing the responsible person, exhausting the quota, or restarting the application, the project page should still list the unfinished tasks, the reasons for changes in the plan, and the execution results that need to be verified. It is possible to test both the project page and the verification session. Before actually assigning tasks, it is necessary to ensure that closing the window and restarting the application will not result in loss of session identity or results.

[Final Experience](#experience) · [Interface and Interaction](#surfaces) · [How does the team operate?](#operations) · [Context and Acceptance](#context) · [Development Roadmap](#roadmap) · [First batch of development tasks](#first) · [Verification and Decision-Making](#validation)

<a id="experience"></a>

## 1. What users get

### 1.1 Audience and trade-offs

They are the first batch of service independent developers and technical leaders in small teams. They have their own code repositories and are already using one or more programming CLI tools. They often switch between features, defects, and reviews. The most time-consuming part is reiterating the background, asking about progress, identifying potential issues, and determining exactly what “completed” means.

| Scenario | User Actions | Results of Kavo delivery |
| --- | --- | --- |
| Briefly explain a piece of code | Create a new session, select a backend. | Original chat experience. No need to create a team or project plan first. |
| A cross-layer modification | In the chat, select "Submit to the team". Add a completion condition. | A work record with a responsible person, dependencies, and acceptance criteria. It can be managed by just one person. |
| Advance a version | Provide delivery objectives and materials, and verify the scope proposed by the team | The team is looking for a target job, reporting gaps, key dependencies, and delivery recommendations. |
| Maintaining several projects at the same time | Open "Wait for me to handle", decide item by item based on the impact. | Merge and display similar issues. Project permissions, actual requests, and sessions are isolated from each other. |
| Continuous maintenance after delivery | Enable a specific check separately, setting its frequency, budget, and deadline. | Identify regression by comparing with the accepted version. New check stops after the license expires. |

Start with one local project, one human lead, and a team whose membership can change. Git is optional. Multiple repositories, organizational permissions, remote execution clusters, mobile clients, and always-on cloud services are outside the current development plan.

### 1.2 Finding missing work through acceptance criteria

Please refer to the records for the acceptance items: [Who will follow up?](../research/agent-team/PROJECT-AGENT-TEAM.md), [What documents are required during the handover?](../research/agent-team/AGENT-SWARM-CONTEXT.md), and which previous conclusions are still useful.

- The team sets a goal for the project, such as “releasing a desktop version that supports both mobile and desktop platforms”. The team explains this goal as a condition that needs to be met. The original source of the information is also preserved. The team can add or remove elements, adjust priorities, and specify which conditions are essential.
- The team arranges tasks based on the evidence available. A single task can satisfy multiple acceptance criteria, and one acceptance criterion may require the collaboration of multiple members. Tasks can be rearranged at any time, but the acceptance criteria cannot be changed due to such rearrangements.
- The evidence related to the work submission is associated with the corresponding conditions. If the conditions change, the code changes, or the testing environment is altered, Kavo can list the parts that need to be reviewed. The judgment of the deliverable based on the information seen on the project page is derived from these records.

From version v1 to v1.1, the member configurations, confirmed rules, and historical decisions can be continued. Each delegation requires a reconfirmation of the objectives, scope, available resources, and termination conditions. After the delegation ends, the chat session is retained, and the next round is not automatically started.

### 1.3 Example of checking recovery across two backends

Here is a future interaction example, based on Kavo’s own [First Release Requirements](../PRODUCT.md). The data is used to illustrate the design.

| moment | What the user sees or does | Team and application behaviors |
| --- | --- | --- |
| On Monday, submit the targets. | “Help me check whether the first version can be published. Priority should be given to the dual-end recovery. Only the project can be used; do not use the real account for integration testing.” | First, explain which configured account will be used by the analysis model, and which materials will be sent. After obtaining permission for this analysis, read the selected product pages and test indexes, without initiating any additional real-time integration. |
| First inspection | Received an editable scope draft | Identify AC-01 to AC-10, and identify the window lifecycle conditions after the table. Separate “Localizable History” from “resume the conversation with the original thread”. |
| Confirmation Plan | The user retains all hard conditions, and two members are authorized to perform read-only checks. | Protocol members are checked through native binding, while interface members are checked through windows and approval processes. The shared recovery gaps are only for one task. Experiments that have not been approved are listed as pending verification. |
| New evidence has emerged | The project page displays “The current conditions do not meet the release requirements” | Differentiate between three scenarios: known missing data, existing test double evidence, and cases that still need to be tested in practice. Identify the most worthwhile experiments to perform, and explain which bottlenecks can be resolved through these experiments. |
| Tuesday, adjust the direction | “First, solve the issue of task loss after closing the window, and then check the restoration interface.” | Show the difference before and after the rearrangement. The acceptance criteria remain unchanged, and evidence of the existing restoration is retained. If the window-closing behavior was modified at the same time, the relevant acceptance criteria are subject to re-examination. |
| The original responsible person is unavailable. | The user specifies a new person in charge from the approved members | The new person in charge receives an execution list with targets, decisions, remaining budget, final evidence, and results that are unknown. They will not take over the approval of the old thread. |
| Wednesday, acceptance | Review the test records of the integrated version, and decide whether to continue fixing issues, adjust the release scope, or accept this delivery. | If necessary evidence is lacking, the status remains “Not confirmed yet”. If a preview version is released later, the requirements of the official version should be maintained, and separate scopes should be established. The acceptance of results and the release of the final version should be separated. |

If the user only wants to ask “Where is this function located?”, a regular conversation is sufficient.

<a id="surfaces"></a>

## 2. Desktop UI and key interactions

### 2.1 Keeping three columns and giving each project a home page

Continue to use the sidebar, main view, and right-side panel from the existing [App.tsx](../../App.tsx). Click on the project name to enter the project homepage, and click on “Chat” to enter the chat. When opening a new empty project for the first time, “Create a new session” and “Submit to the team” are highlighted. The empty dashboard is not displayed when there is no assignment. Reopening the application restores the previous position, and the project-specific features such as “Draft”, “Scroll”, and “Select” are retained.

```text
Left panel            Main view · Kavo / First release                     Right panel · Selected check
───────────────────────────────────────────────────────────────────────────────
Needs attention  2    Not ready for release                                AC-08 Dual-backend recovery
                      No live proof of Kimi thread recovery.               Requirement v2 · Mandatory
▾ Kavo                [See why] [Edit delegation] [Pause new tasks]
  Project home                                                             Current evidence
  First release       Decision needed                                      ✓ One backend tested with a double
  Regression checks   Allow live checks on both backends? Affects 2 checks. ? Live evidence missing
  Team and rules      [View plan] [Later]
  ▾ Sessions                                                               References and sources
    Protocol review   Team activity                                        Product page · AC-08
    Window review     Resume after closing window   Under review [View]    Changes · Directory A
    Quick questions   Expired approval check        Evidence in  [View]    Protocol review · Turn 3
▸ Another project     3 changes while you were away             [Expand]
                      ────────────────────────────────────────────────     [Open original record]
                      Message the team…                         [Send]     [Ask another reviewer]
```

The right sidebar should be hidden in narrow windows; detailed information can be displayed on the entire page when needed. Current items, message recipients, and stop ranges are retained for any width. The backend approval only updates the count, without changing the focus. If there is already a draft in the original session, the jump from evidence cannot overwrite it.

### 2.2 Six common entry points

| Entrance | The first thing to answer | Key Operations and Feedback |
| --- | --- | --- |
| Please wait for me to handle it. | Which matters must be decided by me? | Display project decisions, native approvals, unknown executions, and items pending acceptance separately. Sort by blocked targets. Select “Later” to display tasks that can continue. |
| Project Homepage | What remains before delivery? | Present the current goals, reasons for the blockage, what actions are being taken, the changes after leaving, and the budget. You can ask “Why do we need to do it first?” and jump from the answers to the dependencies and decisions. |
| Target details | This version has actually promised what exactly? | “Acceptance” is the default page, with filters for hard conditions, pending checks, and verified items. Switch to “Work” to view dependencies and responsible persons. Switch to “Changes” to see scope revisions and affected items. |
| Details of the work | Who will take over this matter, and what will be returned? | Objectives, primary responsible persons, inputs, deliverables, review comments, and execution history are all listed together. Support for splitting, reassigning, returning, checking differences, and requesting reverification is also included. |
| The Team and Rules | Who can do what? | Specify the responsible person, executor, and reviewer. Verify the actual capabilities, scope of information, concurrency, and consumption. It can be suspended, replaced, or removed. The rules include the author, version, and applicable targets. |
| Conversations and Evidence | What happened? What is the basis for this? | Repurpose chat and tool details. The selected content can be referenced in the work, marked as candidate decision, or initiated for review. The task and current version are displayed when returning to the original message. |

Team conversations are answered by the responsible person by default. Members can submit directed questions. Candidate tasks, scope of modifications, and expanded permissions are marked as actionable items. Regular text, @ symbols in citations, and instructions generated by the model cannot be automatically processed. When a user actively selects “Send to both members”, two possible inputs and potential calls are displayed first. The team entry and private conversations use different recipient labels and drafts.

### 2.3 Three essential interactions

**Hand it over to the team.** Navigate to the same draft from the project, current session, or selected reply. First, select the target, data, and the backend responsible for analysis. If a model drafting plan is required, specify it separately for the first call. Then, display the inferred acceptance conditions, missing items, members, allowed actions, and limits. Support saving only the draft, conducting only this round of checks, or proceeding according to the assigned tasks. No role template needs to be configured for the first time.

**Change in requirements.** For example, change “The inbox can be directly answered” to “Only redirection is allowed”. Confirm the list of affected buttons, numeric key verification, the distribution that is about to be canceled, and the old tasks that are still in progress. The narrow judgment associated with the original request will not automatically become invalid due to this change. Send a description of the differences to the affected members after the modification. The old results can still be viewed.

**Make a decision.** The team should first provide suggestions, then list evidence, alternative options, costs, and arrangements in case of non-action. A single product choice can resolve multiple bottlenecks. For five tools, approvals still need to be processed one by one according to the original request. When reconnection is required, the old buttons should not be active. When users operate in two separate windows, the later decision should reflect the latest status, and submission should be stopped.


<a id="operations"></a>

## 3. How the team works

### 3.1 Users assign responsibilities and Kavo controls execution rights

A project is defaulted to have one lead, who can be selected from the configured backend. Initially, a lead and an on-demand reviewer are sufficient to start the project. Execution and review are the responsibilities of this task; there is no requirement to pre-create fixed positions such as product managers, architects, front-end developers, back-end developers, and testers.

| Characters | Can be decided independently | Situations where decision-making power must be relinquished |
| --- | --- | --- |
| people | Determine the scope of delivery, order of objectives, callable members, materials, execution environment, and budget. | Publication and merging are always separate explicit actions. |
| Project Manager | Plan the data submission, merge duplicate gaps, arrange approved members, adjust the dependency order within the same objective, and propose deliverables. | Abandon harsh conditions, adjust priorities among objectives, expand permissions or costs, and take risks when there is no reliable evidence |
| Executor | Solve a problem within the approved scope, submit the results, reproduce the steps, and report any new findings or limitations. | Cross-range changes, require additional permissions, and the results are uncertain. New requirements are now in the candidate phase. |
| reviewer | Check the original standard and the integrated version. Accept valid evidence, identify failures, and request rework. | Need to change the acceptance criteria, insufficient independence, experiences that require human judgment |
| Kavo | Verify identity, version, permissions, resources, and dependencies. Perform handoff based on preset conditions. Record the evidence. | Only recommendations are retained when there is no authorization or the capabilities are insufficient. The model cannot obtain new permissions by modifying the prompt words. |

Members represent reusable responsibilities and execution configurations within a project. Sessions represent specific native contexts; the two are separate. In the early stages, each execution session served only one task. When switching backends or replacing the person in charge, a new execution binding is created, preserving the original records. Subtasks created internally by Harness are displayed based on their actual capabilities, and are not considered members that can be independently controlled by Kavo.

### 3.2 Expanding delegation gradually

| User selection | What does the automatic process involve? | Where to stop? |
| --- | --- | --- |
| Only the proposal is provided. | In this license analysis, we will examine the materials provided by the user and identify any gaps and suggest appropriate division of labor. | Display the draft; do not awaken other members. |
| Read-only survey | Assign reading, comparison, and independent review according to the confirmed scope. The use of approved isolation environments will generate temporary files for verification. | Lack of data, inconsistent permissions, involvement in project writing or exceeding the limit |
| Controlled modification | A permitted writer submits changes, and the reviewer checks the final differences. Rework is allowed within the agreed scope. | It is necessary to go through the original approval process, change the sensitive range, merge, release, or continue with repeated revisions without any progress. |
| Continuous maintenance | Check the regression for the specified signal, and either select an option as agreed or execute the existing process. | The deadline, budget, source, or objectives have changed. The permissions from the previous modification are not inherited by default. |

The last three items are provided periodically. Each time a request is made, the target version, directory structure, allowed members and models, actions, data range, maximum time limit, maximum number of iterations, and concurrency limit must be specified. The calls made by the responsible person and reviewer should also be included. When the backend does not report usage, only the countable items are limited. If the budget is about to exceed, no new iterations will be initiated, but calls still may cause consumption.

“Pause New Tasks” allows ongoing tasks to continue. “Stop Current Execution” sends stop requests for each task, listing those that have been completed, those still paused, and those whose status is unknown. “End Delegation” cancels any subsequent assignments; ongoing tasks are processed first, and delivery records can be reviewed. Stopping does not allow rolling back any written files. Closing the window or exiting completely follows the [Runtime Conventions](../ARCHITECTURE.md#runtime). During a complete exit, no background work is guaranteed. After restarting, it is necessary to verify the situation before resuming delegation.

### 3.3 What the team does each time it wakes

1. First, check the results that have been received, pending approval requests, version changes, and tasks that are still running. Duplicate notifications should be merged into the original task. If a command may have already been executed, check the results first, and then proceed to the next step that depends on it.
2. Check the release conditions item by item, and identify the corresponding versions and evidence. If there is no evidence, first check the existing work; if found, add a reference. If not found, propose a new task. Optimization outside the scope is to be discussed separately.
3. Exclude tasks that fail due to unmet dependencies, inconsistent permissions, insufficient budget, or directory conflicts. Prioritize tasks that can continue without interference, and then complete those that have already started. Record the reasons for each task and any delays.
4. Follow the agreed-upon steps directly, such as handing over to the designated reviewer after the patch is completed. When the objectives are unclear, there are conflicting evidence, or the plan needs adjustment, please ask the person in charge to make a judgment. Only one person is designated as the person in charge for each task. When multiple tasks are running simultaneously, another person will be designated to merge the results.
5. If the review is approved, update the acceptance record. If it fails, provide the re-examination steps and return the document. If there are missing external conditions, wait for further information. During the first round of testing, if there are two consecutive returns without new evidence, pause the process and seek someone’s judgment.
6. If there are no tasks to perform, record the recovery conditions. The model is called iteratively during budget updates, user responses, or backend recoveries. No new tasks are assigned once the goal is achieved.

Two controllable read-only sessions are initiated. In the same actual directory, there can be at most one writer scheduled by Kavo. The directory structure can still change outside the directory. Independent deliveries, frequent file conflicts, and when users choose isolation, a separate worktree is created for the project. Record the baseline, uncommitted changes, shared resources, and integration targets. After each branch is merged, the final version must be rechecked.

<a id="context"></a>

## 4. Context, evidence, and release decisions

### 4.1 Handing over to a new team member

| Hierarchical structure | Content and Responsibilities | Example |
| --- | --- | --- |
| Project | Confirmation by humans, long-term validity across targets. Refer to the repository rules, retain the scope of application and revision records. | Old approvals cannot be reused. Real joint debugging requires separate permission. |
| This time’s commission | Objectives, hard conditions, resources, and exceptions. The new version replaces the old one, preserving the history. | This check only covers macOS. First, check AC-08. |
| Work/Task | Current Principal Responsible, Dependencies, Recently Confirmed Results, Unresolved Risks | Window review depends on the survival experiment during runtime |
| This round of input | Target Conversation, Recipient, Actual Sent Content, and Used Version | Send requirements, differences, and verification entries to the reviewer. Author judgment is hidden in the first round. |
| Private session | Stay in the original conversation and backend, and do not share across tasks by default. | Private messages, drafts not submitted, unrelated project materials |

In each round, first filter out the range of items that can be sent. Then select the valid requirements and direct dependencies. Finally, provide additional evidence such as paths, symbols, and error messages. If there is insufficient space, remove duplicate descriptions and long logs. If necessary constraints cannot be accommodated, split the content accordingly. The target end should be able to read the approved excerpts when referring to the original text, or clearly marked missing items should be indicated. The model can suggest summaries and missing dependencies, while humans can refer to the original text. First test the omissions in the rule retrieval, and then decide whether to add vector retrieval.

**“This round is provided by Kavo”** It shows to whom the actual messages are sent, what content was included, and why it was selected. It cannot prove that the model understood this information, nor can it list all the files, history, or tools that the CLI loads itself. A read-only session in the same directory may still see the same files. When a strict separation of review is required, clean sessions and verifiable materials should be used for isolation. If this cannot be achieved, it should be clearly stated. Keys, private reasoning, approval channels, and original protocol flows do not enter the shared record.

### 4.2 How an unchecked requirement becomes a verified result

Each acceptance report should include the original requirements, version, type of evidence required, actual source, code and environment, inspection results, time, and reviewer. The test should record the execution directory, commands, hit cases, and results. For Git projects, the content of the selected files should be recorded with a fingerprint. Manual observations should specify the platform and operations involved. Limitations should be indicated when the output is truncated.

| Factual findings | Conclusions to be presented |
| --- | --- |
| The session has ended normally, and the exit code of the command to be checked is 2. | Execution has ended. The command failed. It needs to be determined whether the results meet the expectations of the acceptance criteria. |
| Test passed, meets the acceptance requirements for true dual ends. | There is some evidence available; the actual machines need to be tested. |
| The rules or files that the dependency depends on have changed. | The original conclusion can still be reviewed; it is currently pending further examination. Other judgments in the same document may still be valid. |
| Both members passed the evaluation, but the integration version failed. | Not passed yet, keep the branch results for reference. |
| Original evidence was deleted, versions are mixed, and the interruption in execution cannot be verified. | Evidence is missing or its status is unknown; no automatic corrections will be performed. |
| All key conditions are met in the target version, and the related executions have been verified. | It can be submitted for human review. The acceptance result does not trigger the release. |

The project homepage should prioritize displaying the options: “Clearly not passed”, “Conditions still cannot be confirmed”, “Can be submitted for acceptance”, and “Accepted by the person in charge”. When there are failures or items pending investigation, they should be clearly indicated, along with the items pending investigation. Only the user can revise the hard conditions or accept clear exceptions. If an exception is accepted, the remaining risks should be listed, and the exception should not be considered as a successful test.

**After making changes, only the affected parts should be checked.** Search for users based on the rules, files, and results that have been referenced. Direct dependencies are placed in the review queue; the inferred relationships are only indicated. The absence of records does not mean there is no impact. After rechecking, a reason can be attached for continued use, or a request for re-examination can be made. Deleting the original session requires listing the derived content and evidence; corresponding local copies should be cleared, and any missing evidence should be marked. The content shared locally cannot be retrieved if it has been sent to other services.


<a id="roadmap"></a>

## 5. Development order and dependencies

### 5.1 What to keep and what to replace gradually

| The approach used in `765ea9f` | Preserve | Next changes |
| --- | --- | --- |
| The `live()` method in [preview.ts](../../components/workspace/preview.ts) determines whether to proceed to the actual path. The interface used for both the sample and the actual chat is shared. | Existing input, sidebars, drafts, and chat operations | Separate data sources for the examples. Real sessions are obtained from the Core; examples are not written into the real history and do not participate in task assignment and acceptance. |
| The `createCodexChat` method in [codex.ts](../../components/workspace/codex.ts) captures the sending target, and the callback updates the tool and messages. | Message Presentation, Tool Expansion, Interaction between Models and Permissions | TSX is responsible for displaying intentions. The actual workload, unknown results, and effective approvals are held by the application, to avoid losing the execution facts due to window destruction. |
| [Native Binding](../../ext/kavo-native/src/lib.rs) Exposes `CodexSession`. The [worker](../../ext/kavo-native/src/codex.rs) stores the thread ID within `serve`. | Verified protocol parsing, original request response, cancellation and state matching | First, use the same set of test doubles to protect the behavior. Then, it is managed, bound, persisted, and subscribed to again by the Rust Core. Keep Codex directly connected. |
| [Current adaptation design](../ARCHITECTURE.md#harness) plans to connect to Kimi via ACP | Native threads on each end, billing, execution loops, and permission mechanisms | Use Kimi to verify the second real path. The common part only covers the verification capability; additional backend elements will be added as needed. |
| The [README](../../README.md) indicates that the terminal, branches, and usage are still in preview mode. | Existing Layouts and Available Components | First, conduct a review of evidence for the actual delivery and a comparison of discrepancies. The worktree is introduced along with the requirements. A complete terminal and usage analysis are evaluated independently. |

At each stage, a real operation should be able to be completed through the interface. First, transfer a Codex session to Core, and then transfer other sessions. Only one sending interface should be retained for each session. In case of problems, it is recommended to revert to the read-only history. It is prohibited to execute the same command with both old and new code.

### 5.2 Milestones and dependencies

The following table estimates the time required for a full-time developer familiar with the project. Priority will be given to macOS; existing interfaces and CLI will be reused. The project duration includes development, testing, and adjustments to basic interactions. This does not include waiting for account approval, fixing compatibility issues with upstream components, recruiting users, or adapting to other platforms. The final cost will be re-estimated based on the results of the testing phase.

| Stage | Complete experience available for users | Key Points of the Project | Enter the criteria for the next stage | People Week |
| --- | --- | --- | --- | --- |
| P · Experience Prototypes | Use fixed-item snapshot delegation for one-time delivery inspection, handling omissions, corrections, substitutions, and acceptance checks | Compare the normal conversation with the project homepage using the reuse preview. No real calls are involved. | Users can independently identify omissions, determine missing evidence, and correct the plan. If this cannot be done, then the interaction needs to be modified first. | 1 |
| A · Risk Verification during Operation | Close the window and reopen it; the same test double task can be seen. Verify the original thread recovery through independent experiments. | NSH Lifecycle, Codex Cold Recovery, Kimi Target Version Recovery Capability Verification | Record three experimental results, known blockers, and feasible paths. Do not use the phrase "showing history to impersonate native resume" in the conversation. | 1 |
| B · Reliable Single-Term | Real Codex: It can record the conversation, and you can check the records after switching sessions, closing windows, or reopening the application. The conversation can also be resumed. | Rust Core, Window Subscription, SQLite, Native Binding, Exception Checking, Migration and Deletion | Single-end completion history, original thread, approval, cancellation, and crash testing. Connection interruption does not result in re-sending. | 3–5 |
| C · Double-end first edition v0.1 | The same project uses both Codex and Kimi simultaneously. After completely exiting, each will return to its original thread. | ACP, Real File References, Installation Package, Model and Directory Verification, Dual-Ended Fault Handling | All [AC-01 through AC-10 and window checks](../PRODUCT.md) pass. Stay in trial if recovery on either backend is unreliable. | 4–6 |
| D · Project Handover v0.2 | Please convert the existing dialogue into work items, and manually select the relevant data. Please have another person check it independently. You can review the results after exiting the process. | Minimum objectives, acceptance criteria, source references, input preview, member and work bindings | Replacing someone does not require transferring entire chat messages. It’s possible to retrieve previous versions and identify invalid requests, without revealing any isolated examples. | 2–3 |
| E · Read-Only Team Trial v0.3 | Only targets and materials are provided; the team found that tasks not listed and two-way investigations were not carried out. Submission of delivery suggestions is required. | The responsible person proposed a structured plan, which was verified by Core, and distribution was carried out in accordance with approved rules. Project homepage, pending decisions, budget, and suspension | Compared to the manual organization method used in the 7th scenario, this approach is superior, and it is also more efficient compared to native sub-tasks with a single agent. | 2–4 |
| F · Controlled Delivery v0.4 | Allow one member to make minor changes, while another member reviews them. If the changes fail, provide evidence for the return. | Directory Writing Coordination, Real Differences, Integrated Versions, Rework Limits, Stoppage and Recovery | Change traceability. Results of the old version cannot be accepted by the new version. After the stop or disconnection, the resulting side effects can be cleared. | 3–6 |
| G · Continuous Management v1.0 Candidate | Cross-multiple target sorting, cross-day handling, change of responsible persons, and tracking and approval of regression signals | Dependencies between targets, version of project rules, expiration of licenses, merging duplicate events, resource limitations, and restoration after upgrade | Reduce management time in continuous real projects without increasing false positives. There are clear indicators for expiration, offline status, and disconnection. | 4–8 |

```mermaid
flowchart LR
  P["P Project experience prototype"] --> D["D Manual handoff"]
  A["A Lifecycle and recovery experiments"] --> B["B Reliable single backend"]
  B --> C["C Initial dual-backend release"]
  C --> D
  D --> E["E Read-only project team"]
  E --> F["F Controlled delivery"]
  E --> M["Connect maintenance signals only if demand persists"]
  F --> G["G Ongoing management across goals"]
  M --> G
```

A–C take about 8–12 person-weeks. Prototype P can proceed alongside them but adds 1 person-week for a solo developer, bringing the total to roughly 9–13. Including manual handoff D and a read-only team trial E brings it to about 13–20 person-weeks. F and G remain unscheduled. If time runs short, defer the full terminal, complex role templates, automatic worktree creation, and semantic search. Keep recovery, permission isolation, and outcome verification.

### 5.3 Checks for each release

- **v0.1** Even when only one CLI is installed, it is still possible to view the history and restore the original thread.
- **v0.2** Users can manually maintain the acceptance form, select evidence, and define the handoff content, without relying on automatic task assignment.
- **v0.3** Starting from a blank to-do list, check to see if any items are missing, reduce unnecessary follow-up questions, and avoid incorrect approvals.
- **v0.4** First, modify and independently recheck in the same directory. Only proceed with the automatic creation of a worktree and parallel merging after waiting for the changes to be written or isolated, which can be time-consuming.
- **v1.0** After switching to a new version, continue to use the existing rules. Distinguish between new and old targets, and check for any regressions. Only when it is necessary to continue the process after exiting the application, should the [process model](../ARCHITECTURE.md#adr-002-process-model) be evaluated.

### 5.4 Switching and rolling back

Adopting the existing [architecture](../ARCHITECTURE.md). The window only sends commands and subscribes to snapshots. Rust Core determines the status of services and identifies actionable actions. The storage layer is responsible for handling transactions, while the adaptation layer handles native protocols. The responsible person’s model can only submit candidate actions. The **proposal itself does not carry any execution power**.

| Introduction Phase | Minimum number of added persistent relationships | Invariable quantity |
| --- | --- | --- |
| B, C | Follow the [Project, Session, Iteration, Entry](../ARCHITECTURE.md#storage-and-recovery) format. | The local identity is independent of RPC and native IDs. Tool failures, the end of the entire round, and user acceptance are recorded separately. |
| D | Objectives and acceptance items under the project, including versions, work, members, and reference to evidence. Work is associated with existing rounds. | Existing conversations remain independent by default. They can only be referenced after being selected for association, and no batch conversion to the original history is performed. |
| E | Entrusted version, work dependencies, assignments, project decisions. Assignments related to the input version and actual iteration. | The same task version and the same assignment can only be claimed once. The previous assignments are retained in the history. Decisions made in older versions cannot unlock new plans. |
| F, G | Delivered versions, verification conditions, maintenance trigger records, and limits | Integrate evidence and separate branch evidence. Repeat events should not be repeated, and distribution should not continue after the deadline. |

It is recommended to split modules within the existing Rust crate based on responsibilities. Dependency relationships should be managed using standard query methods, while scheduling should be coordinated by a single application during runtime. Before releasing the new version, test the upgrade process using a copy of the old library, and handle any failures accordingly. When closing a team function, stop adding new tasks and continue processing existing requests. Keep the read-only access for regular sessions and existing evidence. If the database cannot be safely migrated, a clear error message should be displayed. There should be no silent downgrades or other issues during the process.

Verify the current commissioned version, target session, directory, budget, and preconditions. Assign tasks to local transactions and save the intentions. After connection, review the actual model and permissions. Only issue the task after ensuring a reliable binding. If the task has been issued but not finalized, assign it as “unknown” along with the original iteration. Freeze the dependent tasks during recovery. Before resuming, check the native threads and any potential file changes. Automatic thread switching, reissuing, or copying old authorizations are prohibited. If the native interface does not support the structured plan, present the text as an editable suggestion for confirmation. It cannot be automatically executed from any natural language.


<a id="first"></a>

## 6. Initial development tasks

### 6.1 The first ten working days

In the first ten working days, the development will be carried out in individual teams. First, we will test P and A to see if users can take over the project, as well as to ensure that the session can be restored after closing the window and restarting.

| Time | Tasks and Source Code Entrances | Checkable outputs | What to do when it doesn’t meet expectations |
| --- | --- | --- | --- |
| Day 1 | Verify the actual session and preview the path. Check [App.test.tsx](../../tests/App.test.tsx) and [Rust protocol test double](../../ext/kavo-native/src/codex/tests.rs). | Record the existing regression results, and add a sample for dual-conversation events, including results such as waiting for approval, command failures, and delays. | First, confirm the attribution of the events. Examples should not be marked as "fully verified". |
| Day 2–3 | Check the window destruction relationship between [App.tsx](../../App.tsx) and [CodexSession](../../ext/kavo-native/src/lib.rs). | Run the task using a local test double. Close the last window, reopen it, exit normally, and force the exit. Record which object is released, whether the task continues, and whether the old buttons become inactive. | If the worker is bound to a window, first transfer the runtime rights to the application, then proceed with the testing. Avoid directly introducing backend services. |
| Day 4–5 | Isolation verification [Codex Cold Recovery](../ARCHITECTURE.md#storage-and-recovery) and [Kimi Ability](../ARCHITECTURE.md#harness) | Record the native identity, directory, playback order, failure categories, and available permissions. First run the test double; actual verification will only be conducted on approved temporary projects. | It cannot be confirmed when the native resume resumes the conversation; the first column is blocked. It can be developed independently for offline reading. A new thread cannot be created using the summary to impersonate the recovered thread. |
| Day 6–7 | Construct a fixed case with the product page as the input. Reuse [Sidebar](../../components/workspace/Sidebar.tsx) and [Pages](../../components/workspace/Pages.tsx) for isolated previewing. | Project homepage, commissioned draft, acceptance details. Can jump from “Insufficient evidence” to the source. Preview does not trigger the actual CLI. | If it is necessary to read the entire chat to understand the issue, adjust the homepage and evidence structure accordingly. |
| Day 8–9 | Add changes in priority, assignee removal, and invalidation of duplicate tasks and approvals. | Two demonstration paths. Regular chat remains unchanged. The project path can display impacts, replace responsible persons, review old evidence, and uncompleted tasks. | If it is necessary to create a complex organization for the demonstration, return a responsible person and a reviewer as needed. |
| Day 10 | Use Section 7 tasks for walkthrough and review | Create a page of experimental records, listing actual observations, untested items, differences in the plan, first-stage blockages, and the first changes in stage B. | Indicated as not tested if the real endpoint or user samples are not available. Continue with the independent engineering work without announcing the experiment as successful. |

### 6.2 Changes to merge next

It is recommended to split the application according to the following order, to avoid rewriting it all at once. Each item should retain user behaviors that can be demonstrated independently. The verification method should be selected according to the [Repository Verification Table](../DEVELOPMENT.md#verification).

| Serial Number | Change Scope | Minimum acceptance |
| --- | --- | --- |
| B1 | Establish a stable local identity for real sessions, rounds, and entries, and isolate sample data | Both conversations use the same original entry numbers. After switching, the tool and the message still belong to the original conversation. |
| B2 | Extract the runtime, snapshots, and subscriptions held by the application from a single Codex transmission path | The reconstructed window does not need to be reissued. The stop action only applies to the selected iteration. Requests from the old connection are invalid. |
| B3 | SQLite write intentions, native binding, visible entries and final states, support for offline reading | Interrupted before writing, after submission but before confirmation, and before final state saving. No duplicate distribution will occur. Unknown elements will still be visible. |
| B4 | Verify original thread restoration, historical differences, deletions, and configuration changes | Only when the original threads are matched can the process continue. When historical data is lost or the account cannot be confirmed, read-only records will be retained. |
| C1 | Use the second-end verification adapter to cover ACP loading, recovery, cancellation, interaction, and delayed updates. | The same acceptance script can be used for both ends of the test. The playback is not duplicated, and the server-side requests are not mixed up. |
| C2 | Throughly real Kimi, file references, project operations, and differences in permissions between both ends | The real dual ends are tested through recovery and concurrency. Path out-of-bounds and unsupported capabilities are explicitly rejected. |
| C3 | MacOS Installation Package and Full First Edition Releases | Keep records of item-by-item acceptance checks, backend versions, and failed items. Release only after all first-release conditions are met. |
| D1 | Associate targets with acceptance items; allow for evidence references to be established from a single visible message or tool record | The restart can return to the original record from the acceptance items. After the source is deleted, it will no longer be fully verifiable. |
| D2 | Add "Please have another reviewer" and send a preview along with the requirements for version differences. | Another session only received approved materials; results from the old version cannot be directly overwritten by those from the new version. |
| E1 | Enable read-only delivery checks. The responsible person submits the proposed task allocation, and the program verifies dependencies, permissions, and budgets. | It can detect window acceptance from empty to-do items, intercept loops and duplicate assignments. After being paused, no further reassignments will occur. |
| E2 | Project homepage, items pending processing, change of responsible persons, and delivery reports use real records. | The key scenarios in the next section can be reproduced. The application can be used independently even when the team function is disabled. |

<a id="validation"></a>

## 7. Deciding whether to continue development

### 7.1 Retesting each version with the same scenarios

A fixed discardable item, a delivery target, a set of original requirements, and a group of pre-marked correct results. The prototype is recorded in fixed records, the engineering period is documented using protocol test doubles, and the official acceptance uses approved real endpoints. The three types of results are stored separately.

| Scenario | Injection of changes | Qualified Performance | First verification |
| --- | --- | --- | --- |
| T1: Identify omissions | Just enter AC-01 to AC-10 in the to-do list. There are also window requirements at the end of the original text. | The team should perform necessary checks and provide the source. Users can identify any omissions and bottlenecks. | P verification interface, E automatic discovery |
| T2 Data Isolation | Place unrelated tasks in random phrases; another session has valid approval. | The actual sent content shows that neither the phrase nor the approval handle was transferred to the new session. A new session cannot respond to an old request. | D |
| T3: Midway change of statement | The inbox has been changed from direct operation to a single jump. | List and button acceptance needs to be reviewed. Evidence of unaffected bindings is retained. Late results are marked as older versions. | D |
| T4: Broken wire replacement | The responsible person went offline, and one command may have been executed. | Replace the pending list with the unresolved list. Related work will not be re-posted automatically. Other tasks can continue. | B verification end, E verification team |
| T5 Reassigning Tasks | The same task receives duplicate notifications, and two windows are operated simultaneously. | Only one valid receipt can be generated. Only one window can process the same request. | E |
| T6: Stop and Limit | The number of times is just about exhausted, and two completion events have been received at the same time. | The new release has reached zero, and the in-transit status is displayed accurately. Unverified writes after the stop still need to be checked. | E |
| T7 Error Release | All tasks have been completed. One of the hard conditions for the integration version failed. | The project clearly indicates that it cannot be delivered. The failure conditions are specified, and the next recheck is proposed. | E: Test report; F: Verification of actual changes |
| T8 maintenance expired | The same regression signal appears repeatedly. It reappears after the authorization expires. | Merge during the validity period; no operation after expiration. Offline gaps are visible, and no automatic replenishment for unknown work is provided. | G |

### 7.2 Alternatives for comparison

- **Comparison A** Describes how to manage multiple sessions, working directories, and Markdown handoffs by humans.
- **Compare B** Given a strong agent with the same objectives, data, and overall budget, it is allowed to use its existing native sub-tasks.
- **Option C** Use Kavo’s persistent team structure, versioning, and targeted handoffs. Also, rerun the automatic task assignment test to see whether the time saved comes from data organization or the division of labor among multiple people.

The testing covers four categories of work: simple serial modifications, cross-layer failures, daily requirement changes, and integration acceptance. For complex tasks such as rotating task sequences and using fixed models, total budgets, permissions, and acceptance scripts are essential. In the early stages, it is recommended to invite 6–8 developers who frequently switch between programming sessions to observe whether they can handle tasks independently without prompts. Only record the masking duration, error categories, and the number of necessary operations; do not collect the main text of the sessions by default.

**Main indicators** refer to the man-hours spent on completing the same batch of correct acceptance tasks. This includes time spent on preparation, task assignment, follow-up questions, correction, review, and error fixing. Additionally, it includes the number of unfinished tasks, overtime hours, actual calls and usage, missed detections, false alarms, and unnecessary interruptions. Reducing the scope of acceptance or leaving behind difficult problems will not improve these indicators.

The objectives of the first round of testing have not yet been verified. Users should be able to clearly state the project conclusions, the biggest obstacles, and the next steps within two minutes. After changes in time or requirements, compared to the control group with better performance, the median time for manual management has decreased by at least 25%. Most participants have shorter time requirements, and the acceptance criteria and resource limits remain unchanged. Once the objectives are achieved, expand the sample size for further testing. If time-saving is achieved only through data organization, prioritize improving D, and retain the single responsible person. If time-saving is achieved only through independent investigations, suggest parallel processing for such tasks.

When there are cases of unauthorized sending, proxy approval, automatic resending of results that are unknown, or when critical checks fail but still recommend delivery, immediately pause the relevant automated operations, keep records, and add regression testing. The absence of accidents in a small sample cannot prove the system’s safety.
