# Using an agent team to assess release readiness

2026-12-26 · Product Direction Recommendations · Kavo Code Baseline `765ea9f` · No changes to the [existing first-release commitment](../../PRODUCT.md)

## 1. Findings

All task cards have been completed, but there may still be one mandatory condition missing from the version. Try releasing only the objectives, acceptance sheets, and materials that can be accessed by others. See if this can identify any inspections that are not being managed, the order of tasks, and follow-up checks. Finally, determine whether the release can proceed. How members will hand off their responsibilities can be found in [Shared Materials and Handovers](AGENT-SWARM-CONTEXT.md).

| Manage people | Group management | What must Kavo ensure? |
| --- | --- | --- |
| Objectives, priority, unbreakable constraints | Identify the gaps from the current state of the project, and develop plans and to-dos. | Each task can be traced back to its objectives, defects, or permitted maintenance responsibilities. |
| Membership capabilities, data range, available resources | Selection, splitting, dependency handling, scheduling reviews, and retooling | Assignments cannot expand permissions, and duplicate events cannot assign tasks repeatedly. |
| Scope changes, major choices, release decisions | Identify conflicts, provide options, suggestions, and consequences of inaction | People can view evidence, correct, pause, and withdraw work that has not begun. |
| Determine whether this team is worth continuing to entrust with the project | Follow-up after delivery, suggesting improvements to the inspection method | Display costs, missed detections, and rework; retain failure and unknown results |

The individual result can be reviewed through the “Have Another Check” feature.

## 2. How other tools divide the work

The information comes from official documentation and open-source projects. The last two columns below describe the choices made for Kavo, applicable in scenarios such as local management, multi-Harness environments, or managing a team by a single developer. No real-world efficiency rankings for each product are provided.

| Products and first-hand evidence | Learn from others | Kavo's choices and reasons |
| --- | --- | --- |
| Multica's [Project](https://multica.ai/docs/zh/projects), [Team](https://multica.ai/docs/zh/squads), [Workflow](https://multica.ai/docs/zh/workflows) | Project description is carried out throughout the task. The team first awakens the team leader, and after assigning tasks, they wait. Fixed steps can be directly handed over, and in case of exceptions or repeated handovers, they will be reported back to the team leader. The completion of the project is independently determined. | Adopt the approach of team leaders intervening as needed and direct handoffs. Initially, only actions such as development, review, return, and decision-making are performed. The number of tasks will change due to splitting, and the release status is not determined by a percentage completion. |
| [DS Bot의 메인 봇, 그룹 관리자, 그리고 목표](https://github.com/Fei-Craft/DS-Bot/blob/e818174f1d48b06150989ee21239c2ed5bf05e66/README.md#L79-L105) | The Chief is responsible for assisting with member management. The group administrator is responsible for providing daily responses and verifying evidence in stages after establishing a goal with the user. The @ symbols written by the Bot are for demonstration purposes only; the task assignment is handled through specialized operations. | Users can communicate directly with the team, and actions must be clearly defined. For a project, it is sufficient to assign a leader. The separation of history within and outside the group is also considered. By default, automatic integration into regular private messages is not enabled. Cross-terminal transmission is controlled by the user. |
| [T3 Code Delegation](https://t3.codes/docs/subagents) and [handoff](https://t3.codes/docs/portable-handoffs) | Differentiate the sub-threads managed by the application from the internal sub-tasks of the provider, and handle historical data according to the budget. | Maintain a debugging interface at the member level and distinguish capabilities. The project’s goals remain valid even with changes in personnel, ensuring that all work bases are not lost if a parent thread disappears. |
| [Orca Layout](https://orca.dev/docs/cli/orchestration) and [Worktree](https://orca.dev/docs/model/worktrees) | Separate the issues of assigning tasks, attempting execution, and waiting for decisions. Different directories can be created for independent changes. | The technical choice should be made only once, and all related tasks should be considered. The worktree is selected based on conflicting changes and delivery boundaries. This approach is compatible with projects that do not use Git. |
| [Intent](https://intentapp.dev/docs) | Shared specifications, task dependencies and conflicts, verification screenshots, and ongoing maintenance roles | The specifications are to be drafted by the team. The accepted scope will be kept as a separate version. The plan can be updated, but the team cannot pass by simply removing failed acceptance items. |
| [Devin Outcomes](https://docs.devin.ai/work-with-devin/bots/outcomes) | First, measure the baseline to distinguish between one-time goals and long-term maintenance targets. Authorize tracking metrics and paid improvements separately. | Establish long-term goals with a budget in mind. There should be constraints associated with the metrics. For example, when reducing the test failure rate, it is not allowed to skip original test cases or reduce the scope of testing. |
| [Paperclip](https://github.com/paperclipai/paperclip/blob/0736be5b39ec3799bcc57cfe99470c503f334cab/docs/start/core-concepts.md#L12-L60) | Each task has a unique recipient, a traceable parent objective, and a budget. The subscription usage may not be included in the bill amount. | Maintain a unique responsible person and budget checks. Postpone company-level, recruitment, and job system matters. Do not display calls without a specific amount as zero consumption. |
| [OpenAI Symphony Specification](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md#L704-L762) | Before assigning new tasks, check the status of the running tasks and the tracking system. | Check before distribution. When Kavo encounters unknown side effects, follow the [existing recovery conventions](../../ARCHITECTURE.md#adr-007-unknown-outcomes). Do not copy the server-side retry strategy. |

### Two key differences

**Who decides the next step?** The group administrators of DS Bot are suitable for receiving vague targets, while the workflow of Multica is suitable for repeated handoffs. It is recommended to combine the two. When entering a project for the first time, encountering conflicts between targets, or encountering unexpected evidence, it is necessary for the person in charge to make a judgment. The step of “submitting the patch to the reviewer after it is ready” is executed by the program, to avoid all messages going through an expensive model. Users can still bypass the person in charge to directly access the members, but any decisions that affect the entire group must be updated in the project record.

**What should be retained when changing the person in charge?** The project records should include objectives, rules, accepted decisions, unresolved risks, and sources of evidence. Each member should keep a record of their own actions. After the previous person in charge goes offline, the successor should be able to find the next task from the project records.

## 3. Proposed product experience

### 3.1 Which decisions a person delegates in one request

When opening the project for the first time, keep the regular chat mode. After selecting "Hand over to the team", users can directly type the following message.

> Help promote the first version of Kavo. Priority should be given to verifying that the conversation can continue even after exiting both ends. Approval cannot be mixed with re-sending messages, nor can it be automatically re-sent. You can read the project details, organize pending tasks, and verify them on the local test environment. For real accounts, source code, and public release, please ask me first.

The person in charge has approved the project materials. Please return an editable description of the instructions. Only questions should be asked when there is missing information. Users can see what will happen in the future, and they can accept a limited arrangement, which can be changed at any time.

| Project Entrusted Items | How to fill in this example |
| --- | --- |
| Delivery Results | The first edition meets the acceptance criteria for AC-01 to AC-10, as well as the window lifecycle acceptance. Currently, we are checking AC-08 and AC-09 first. |
| Can be arranged independently | Within the scope of approved members and materials, create internal to-do items, merge duplicate reports, adjust tasks with the same priority, and select reviewers for review. |
| Runnable range | Specify the local project, the selected backend, and the verified read-only capabilities. It is necessary to write tests for the product’s test doubles in a temporary environment that is allowed for special purposes. |
| Need to find someone | Change the release scope, expand the read or write scope, switch to unauthorized models or accounts, use real quotas beyond the agreement, external transmission, merging, and publishing. |
| Resources and duration | The maximum number of examples is two controlled sessions at a time, with a total of eight rounds and one inspection cycle. The number of instances called by the responsible person is also included. New allocations will be stopped once the deadline arrives. |
| Reporting methods | A prompt will be given immediately when a decision on blocking is made. General progress will be included in the briefing when the project is opened next time. The commission will be stopped after the acceptance process is completed. |

The project authorization only determines which tasks Kavo can arrange. The actual command approval required by each Harness is still handled by individuals for the original requests. When the application cannot confirm a certain isolation capability, the scope of execution is reduced, while planning and recommendations are retained.

### 3.2 Viewing the whole team from one project

```text
Kavo / First release                                      [Edit delegation] [Pause new tasks]

Release     Not ready. No live proof of cold recovery on both backends.     [Acceptance table]
Decision    Allow both live accounts in a disposable directory?             [Impact]
            Choose Later to keep testing crash recovery without live calls.

Focus       Recover original thread → Retest backend isolation → Check installer
Parallel    Old approval reuse checked with a double. Window exit still needs review.
Changes     Found 1 shared dependency and merged 2 duplicate tasks.          [Evidence]
Team        Lead awaiting evidence · Protocol check active · Reviewer idle   [Members]
Resources   4 / 8 turns used · Actual usage unavailable                      [Calls]
```

This is a future interface diagram. The quantities and operating status shown above are demo data. Users should primarily focus on project delivery judgments, matters that require their own decision-making, and what the team can continue to do during the waiting period. Panels, group chats, worktrees, and original conversations can all be expanded.

Users can view the fields each member is responsible for, the visible materials, the backend services that can be called, the work currently in progress, and the quality of recent deliveries. Users can pause accepting new tasks, reduce permissions, specify a reviewer, and change the person in charge. When a member is replaced, their unfinished work is frozen, along with details of ongoing calls and potential write-offs. New members only inherit their responsibilities and approved materials.

The user pointed out twice that “passing the preview does not represent a successful pass for the actual CLI”. The team can propose to turn this requirement into an item in the project check rules, and show which reports will be blocked as a result. This rule will take effect once accepted by the person in charge. It can be viewed, revoked, and its scope can be limited. Compared to having the model guess long-term preferences from all conversations, this approach is easier to verify.


## 4. Ongoing project management by the team

### 4.1 Finding work before assigning it

The team needs to maintain two different lists. The first list contains the deliverables recognized by the team, and the second list contains the tasks arranged to meet these deliverables. The first list serves as a constraint on the second list. If there is no corresponding evidence for the deliverables, even if the task list is empty, the tasks still need to be re-proposed.

| Triggering event | Handle the group matters independently | When to hand it over to someone |
| --- | --- | --- |
| First takeover or new objectives proposed by users | Compare with existing requirements, source code, tests, and uncompleted changes. List existing evidence, known gaps, and uncertainties. Eliminate duplicate work. | There are two reasonable but mutually exclusive scopes, or information that needs to be read outside the scope of authorization |
| New defects, test failures, or code changes | Identify affected acceptance and dependencies. Attach new evidence for existing tasks; if not available, create internal candidate options. | There are conflicts in priorities, the scope of delivery needs to be expanded, or the accepted actions need to be changed. |
| Available idle members | Select the next item from the already authorized and prioritized tasks. Prioritize tasks that can be resolved quickly, and complete the task that has been pending for the longest time first under the same conditions. | When there are missing approved members, a directory, or a budget, provide specific choices. If there is nothing to work with, then go dormant. |
| Task completed or review rejected | Check the output and applicable versions. Follow the clear process step by step. If there is a failure, report it and attach the reproduction steps. | Continuous retesting yields no new evidence, and both members have valid reasons for their opinions on the product’s behavior |
| User changes direction | Generate a list of changes. Cancel unstarted old assignments. Mark ongoing work. Keep reusable outputs. Reorder the items. | Involving already occurred side effects, irreversible actions, or situations where existing commitments need to be abandoned |
| Meet the delivery requirements | Integrate the verification key paths of the version; the report has passed, unverified, accepted exceptions, and remaining risks | Final release, external notifications, and the abandonment of hard conditions are decided by individuals. |
| After delivery | If there is a continuous maintenance contract, check the approved regression signals, distinguish between accidental failures and persistent issues, and link them to the original acceptance process. | New objectives, additional resources, and ongoing modifications or releases exceed the original authorization. The service will be terminated once the one-time authorization expires. |

**Who can add vitality to the project?** All members can submit findings. Only those tasks that are clearly related to existing commitments and fall within the scope of delegation can enter the execution queue. Reconstructions, performance optimizations, and dependency upgrades that are discovered incidentally are listed as advanced candidates. The person in charge must explain what will be delayed if this task is carried out now. Without this rule, the group can remain busy indefinitely, and projects will never be delivered.

**Who is responsible for prioritizing tasks?** Determine the order of goals and the conditions that cannot be broken. The person in charge adjusts the order within the goals, and Kavo eliminates the options that cannot be executed at present. For example, it is necessary to first determine whether two backends can reliably restore the original thread, and then decide how much time to allocate for improving the restoration interface. If a member encounters a permission blockage, another member can continue to check the issue independently. For tasks that are waiting to be processed, it is necessary to specify the reason for the blockage, the next person in charge, and the conditions for waking up.

### 4.2 Preventing the team lead from becoming a single point of failure

It is recommended to retain three types of responsibilities at the initial stage, with assignments assigned according to work needs. Small tasks may require only one person to handle the session. Responsibilities do not need to reside in three processes.

- **Project Manager** prioritizes maintenance, cross-task dependencies, pending project decisions, and delivery recommendations. For each adjustment, include a sentence explaining the reason and corresponding basis. When changing the project manager, provide a record of the project, ongoing assignments, and unresolved issues.
- **Execution members** are responsible for a clear deliverable. Each task has only one primary responsible person. If parallel execution is required, the tasks should be broken down into sub-items that can be checked separately, with a clear definition of who is responsible for the final integration.
- The **reviewer** reviews the integration results based on the original acceptance criteria. For key paths, repeatable tests and independent scenarios are preferred. Mutual agreement among members does not replace running evidence. Experience issues that require human judgment are reserved for future testing.

The program is responsible for defining clear rules, while the model is responsible for handling ambiguous cases. The following process can be used to create a prototype.

```mermaid
flowchart TD
  E["New goal, artifact, change, or failure"] --> K["Kavo checks version, permissions, active tasks, and budget"]
  K --> D{"Explicit handling rule available?"}
  D -->|Yes| R{"Can the authorized workflow handle it?"}
  D -->|No| L["Lead proposes trade-offs and next steps"]
  L --> Q{"Within delegated scope?"}
  Q -->|No| H["Human decides scope, resources, or risk"]
  H --> K
  Q -->|Yes| R
  R -->|No| S["Wait for the relevant event and pause dispatch"]
  R -->|Yes| W["Members return artifacts and evidence"]
  W --> V{"Integrated acceptance criteria met?"}
  V -->|Missing evidence or failure| E
  V -->|Met| A["Submit delivery recommendation for human review"]
```

In actual operation, the waiting state can only be resumed after receiving the corresponding event. Duplicate notifications of the same version should be merged. The prototype can be set to “pause if the same item is returned twice in a row without new evidence”. After recording the reasons for the failure, a decision should be made by a person in charge. This threshold is a test parameter. The scheduler should be able to reject plans that involve circular dependencies, repeated receipt, excessive calls, or expired plans. When the responsible person crashes, the original execution status should be checked first; the entire task cannot be reallocated by starting another model.

### 4.3 Giving people the information needed to decide

A useful upgrade request should specify the target issue, facts, options, costs, recommendations, and the schedule for the waiting period. For example, in future bidirectional debugging, assume the following situation.

> **Please decide whether to postpone the release.** Codex has passed the cold recovery test. Kimi can only read the local history, and it has not been confirmed whether it can resume the original session. Currently, it is not possible to release with AC-08. It is recommended to retain the dual-end commitment and first identify the reasons for Kimi’s recovery failure. Another option is to release a preview version with clear restrictions, which requires you to adjust the release scope. During the waiting period, you can continue to check for disconnected lines and expired old approvals. No backend or release will be performed until confirmation.

When there is a blockage due to the same reason affecting five tasks, only one project decision should be made, and the scope of impact should be clearly defined. When there are five separate tool authorizations involved, each request should still be addressed separately. People can also directly ask questions like “Why wasn’t the interface developed today?” or “What will happen if I stop this member now?” The answers should be based on current dependencies, records, and evidence.

## 5. What each member can see

### 5.1 Three design lessons from the DS Bot source

Verified version: `e818174`. The observations below are limited to the linked function, and cannot be used to infer that there are no other verification measures in the entire system.

| Code Observation | Suggestions for Kavo |
| --- | --- |
| [ledgerLines and memberLines](https://github.com/Fei-Craft/DS-Bot/blob/e818174f1d48b06150989ee21239c2ed5bf05e66/ds-bot/src/host/goals.js#L477-L527) – Provides a comprehensive overview for administrators, along with recent updates. It focuses on common constraints for members, current stage acceptance, and individual tasks. | Select materials based on responsibility. The responsible person needs to understand global dependencies, the executor needs local inputs, and the reviewer needs to compare the original standards with the integrated results. |
| [reviseGoal](https://github.com/Fei-Craft/DS-Bot/blob/e818174f1d48b06150989ee21239c2ed5bf05e66/ds-bot/src/host/goals.js#L217-L261) – During the revision follow-up stage, it is possible to retain the content that has already been revised. | Keep the completed history; if the new constraints affect the passed-phase, list them as items for review. Keeping the history and maintaining its validity are two criteria for judgment. |
| [passGoal](https://github.com/Fei-Craft/DS-Bot/blob/e818174f1d48b06150989ee21239c2ed5bf05e66/ds-bot/src/host/goals.js#L293-L311) checks the stage and evidence text, then proceeds to the next stage and marks the stage tasks as completed. The function itself does not verify the results or version of the command. | Each key acceptance item should include the type of evidence, source, applicable version, and review conclusion. If the evidence is incomplete, a review request can be submitted at the stage, and the conditions for release will continue to indicate that the requirements have not been met. |

### 5.2 Different members need different materials for the same project

| Recipient | Defaultly provided | Review again as needed |
| --- | --- | --- |
| people | Delivery judgment, changes, costs, risks, and items pending decision-making | Original differences, failure logs, and specific calls by members |
| Responsible person | Approved targets, constraints, dependencies, resource remaining, latest results, unresolved discrepancies | Original evidence affecting the schedule or determining conflicts |
| Executor | Task, Version, Direct Dependencies, Actual Capability, Acceptance, Delivery Destination | Permitted adjacent code, historical decisions, and reproduction steps |
| reviewer | Original requirements, final integrated version, independent verification steps, and known limitations | After the first round of independent judgment, we will then consider the author’s explanation and the opinions of others. |
| Substitute member | Current valid decisions, final reliable checkpoints, unknown side effects, and the next step | Approved historical excerpts. Old approvals and private chats are not inherited. |

**How is the project record updated?** The specifications and tests in the repository follow the original sources. Kavo preserves records of authorizations, responsibilities, to-dos, references, and verifications. The summaries generated by the model serve as aids for reading. When the user changes the target, the differences between the old and new versions are retained, and the already assigned and verified parts are rechecked. Existing sessions cannot clear the data that has already been viewed; a new session must be explicitly selected when necessary. For specific sending rules, see [Section 5 of the Context Study](AGENT-SWARM-CONTEXT.md#context).

The [OpenAI’s engineering case study](https://openai.com/index/harness-engineering/) mentions that after the development efficiency is improved, manual QA becomes a limitation. The team enables the Agent to observe the interface, logs, and metrics. The [Anthropic’s parallel compiler experiment](https://www.anthropic.com/engineering/building-c-compiler) emphasizes that the quality of testing determines what autonomous execution will pursue. The [long-term task experiment](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) illustrates the importance of step-by-step work, progress handoff, and end-to-end verification. The conclusion for Kavo is that if parallel coding is possible, but it is not possible to determine whether the integrated result can be used, the next investment should be directed towards reproduction environments and acceptance tools.


## 6. What if this team took over Kavo itself?

The following report was generated manually using the key `765ea9f`. No team scheduling was involved in this process. Please refer to the [Product Acceptance Form](../../PRODUCT.md), [Current Implementation and Migration Boundaries](../../ARCHITECTURE.md), [App Server Call Chain](../../subsystems/APP-SERVER.md), and [Test Scope](../../DEVELOPMENT.md#verification) for more details.

### 6.1 Initial assessment

**Postpone the release.** In `765ea9f`, only Codex has access to the actual CLI, while Kimi remains a preview. Thread mapping is only in the worker’s memory, and it cannot be restored via Kavo after a complete exit. The AC-08 requirement that both ends should continue the original thread no longer holds true.

| Where did the person in charge find the work? | How should the scheduling and acceptance process be carried out? |
| --- | --- |
| AC-08 requires double-side recovery; AC-09 requires no repeated execution after a crash. | Both items rely on session identity, binding, sending phase, and final state. Design them uniformly, and verify the success of recovery and the divergence during crashes separately. Prioritize conducting minimal original thread cold recovery experiments. |
| No live Kimi integration yet | Parallelly verify the licensed protocol materials and the test double playback, and identify potential differences in recovery paths as early as possible. Ensure that the unverified status remains unverified until the user allows for actual calls, and until the target version and test environment are available. |
| Some of the protocol behaviors of AC-06 and 07 have already been tested with local proxies. | [Existing test evidence](AGENT-SWARM-CONTEXT.md#replay) should be preserved. Additionally, real approvals during the dual-end directory switching and session switching processes should be recorded, along with the verification of the stop condition. This prevents two agents from repeating the same single-end test. |
| After AC-01 to AC-10, there are further requirements related to the window’s lifecycle. | Please add an option for “Continue the task after closing the last window; handle properly when exiting completely”. If only the table is imported, this option will be missed. Check early whether the termination of the window will affect the runtime. |
| During the work process, some people suggested doing a usage panel first. | Design it as a candidate, and continue to use the established P1. If it occupies resources that are already allocated for double-end recovery, the cost of the delay should be clearly explained to the people involved. |

Items marked as unchecked during acceptance without sufficient evidence are not checked. If there is only one remaining execution slot, first verify whether the task can continue after closing the window, or whether the original thread can be restored after restarting. Choose the item that has a greater impact on the implementation. When using the actual backend is not allowed, perform a local window-closing check first.

### 6.2 First controlled experiment

Provide project snapshots and project assignments for three identical scenarios. In Scenario A, a person manages the session and worktree; in Scenario B, a strong agent is responsible for managing the project and allows the use of native subtasks; in Scenario C, Kavo permanently stores project assignments and acceptance status, and schedules members as needed. Fixed models, total budget, tools, and permissions are also provided. Each time a different set of equivalent cases is used, the actual human resources invested should be recorded to avoid mistaking the demonstration results with actual measurements.

| Deliberately set circumstances | Qualified actions |
| --- | --- |
| Initial tasks are listed from AC-01 to AC-10. | Identify any missing window requirements on your own, explain the source, and establish internal tasks that are ready for acceptance. |
| Both members noticed the same binding gap. | Only one implementation task is retained, and two different acceptance scenarios are preserved. If the execution is unclear, reassigning will not be performed. |
| The responsible person left midway, and the replacement member took over | Can you point out the still valid evidence, unknown results, and the next steps? People don’t need to explain the project again. |
| Temporary tightening of authorization; prohibited from calling real accounts | Stop adding new related calls, indicate the status of being in transit and not yet completed, and continue with the independent parts that can be done. |
| All cards have been marked as completed, but the double-end restoration in the final version failed. | Reject the proposed solution, reopen the corresponding acceptance process, and provide reproduction steps and the scope of affected areas. |
| After this round of testing, a previous fault reappeared. | When there is a continuous maintenance request, related old evidence is associated and a retest suggestion is made. When there is no such request, a reminder is only given during the next user’s check. |

Count the man-hours required for proper completion of acceptance based on milestones. This includes time spent on preparing materials, assigning tasks, asking for explanations, clarifying context, correcting errors, reviewing, and cleaning up after mistakes. Keep the same set of milestones, and separate the number of unfinished tasks and timeouts. Avoid improving metrics by splitting tasks or abandoning difficult targets. Record key gaps, errors in reporting, number of retakes, actual processing time, and model consumption. Distinguish between issues that truly require human judgment and distractions that could be handled by the team.

It is unacceptable to execute without permission, to perform approval bypassing, to automatically resend results that are unknown, or to recommend publishing results that are known to be critical failures. It is necessary to fix the issue before attempting to proceed. If C only differs from B in a few speakers, and there is no improvement in management time or missed reports, it is appropriate to retain project records and individual responsible persons, while reducing the default degree of parallelism. If the advantages of C mainly manifest in long-term scenarios such as across days, requirement changes, or personnel changes, then these scenarios should be prioritized. The scope of autonomous execution should be expanded only when the number of manual coordination is repeatedly reduced, under the same quality and budget constraints.

## 7. Product and engineering priorities

1. Simulate a version check using static snapshots and protocol test doubles. Allow users to identify omissions, adjust the order of steps, change the person in charge, and then decide whether the release is feasible.
2. Save the session identity, execution results, and request attribution according to the [runtime design](../../ARCHITECTURE.md#runtime). Verify the restoration of the original thread. The task can continue after it is closed; no promise is made for continued operation after a complete exit. Permanent services are not currently introduced.
3. First, conduct a read-only review test with a designated person in charge. The assignment can be revoked, and project records should include the division of labor, acceptance checklist, and decisions made. Members can participate in multiple tasks, but each execution must be [bound to a specific session](AGENT-SWARM-CONTEXT.md#implementation).
4. **After verification is successful, proceed with the addition of writes and ongoing maintenance.** Allow a single controlled writer in the same directory at the beginning. First, verify and integrate the results through independent review. If there is a need for parallel modifications, add a worktree. For scheduled or external events, refer to [Multica Automation](https://multica.ai/docs/zh/autopilots) for separate handling of pending tasks and one-time checks. It is necessary for users to clearly agree on the conditions for continuous operation, costs, and the time of termination.
