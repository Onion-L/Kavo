# What should an agent team recheck when requirements change?

2026-12-26 · Product and Technology Exploration · Code baseline `765ea9f` · Not included in the [first release scope](../../PRODUCT.md)

[Project roles](PROJECT-AGENT-TEAM.md) covers who assigns tasks. Here we examine one handoff. You just changed a requirement. One assistant returned yesterday’s conclusion, and another ran out of quota. When you open Kavo, you need to know three things.

1. Which acceptance items have evidence? Which version corresponds to them? What are the remaining disagreements?
2. Which tasks need to be rechecked, which can continue, and who is still working according to the old requirements?
3. Do I need to verify evidence, select a plan, handle approval, or just wait for the results?

First, verify this experience with two read-only sessions. If it is not more convenient than manually pasting a Markdown segment, then retain the lightweight handoff and pause the automatic arrangement. The initial version continues to address issues related to real sessions, approvals, and restoration.

[A complete scenario](#scenario) · [Competitors](#market) · [Research evidence](#evidence) · [Groups and interfaces](#group) · [Context Rules](#context) · [Kavo Code Replay](#replay) · [Technical path](#implementation) · [Control Experiment](#evaluation)

<a id="scenario"></a>
## 1. When a user changes a requirement

This is a product demonstration. We use Kavo’s own [Dual Session Acceptance](../../PRODUCT.md) as the example, which will facilitate future testing using the same example for the prototype.

The developer asked in a regular chat, "I want to add an 'approval' inbox for Kavo. I want to know about requests when switching to another conversation. Where are the common mistakes? " By clicking "Ask another independent reviewer", the current issue is assigned to another person. Users only need to specify the target, directory, and the content to be assigned to the second reviewer.

| moment | What do users and members do? | Kavo – Remember what? |
| --- | --- | --- |
| Begin | Users can reply directly to the inbox. For requests requiring approval, only the original request should be replied to. When switching between modes, the "draft" mode should be retained. | There are three independent requirements: A, B, and C, each with their own versions. A is an interactive selection, while B and C are constraints in this example. |
| Parallel investigation | Party A checks the Rust request binding, while Party B independently reviews the TSX focus and draft. Both parties have read-only access. | A noticed that the request ID would be reused. Attached is a test. B proposed to respond by number in the list, and the keyboard path is attached. |
| User corrected their statement | “The inbox can only be redirected to a new page; the original conversation must be re-approved.” | A: From v1 to v2. The acceptance of the list button scheme and shortcut keys needs to be rechecked. The existing evidence for request binding and draft isolation continue to display their respective scopes. |
| Handoff | Offline: User asks C to take over | C receives A v2, B, relevant UI references, and unverified items. A v1 appears only in the change notes. Exclude B's private conversation and all active approvals. |
| Implementation and reexamination | Select one person to modify the code, and another person to review the final changes. Person A will run the tests corresponding to the old version. | Unchanged protocol evidence can be used for reference. The new UI acceptance testing should be conducted after the final version check. If modifications also involve the binding logic, it should be rechecked together with B. |
| End | Users will see the message "test double passed, actual double testing not performed" and decide whether to accept this scope. | Save the conclusions of this session, the applicable version, and the remaining risks. When opening again next time, there’s no need to remember who said what in which chat. |

In an ideal scenario, the revised main interface would contain only this much information.

```text
Kavo / Approval inbox                                   Goal · Navigation only
Decision    B is offline. Assign UI review to C?         [Preview what will be sent]

Recheck     List actions, number keys                    A v1 → v2      [Diff]
Verified    Old requests cannot approve new ones         Local double   [Tests]
Missing     Draft and focus after backend switch         Preview only   [Steps]

Members     A returned evidence    B offline    C pending dispatch
```

There’s a distinction that’s often overlooked. The change of personnel is a decision made through collaboration, while the authorization of native tools involves a specific execution step. When choosing “To C”, you can prepare at most one new message. The old approvals in the inbox cannot be changed, nor can they automatically be approved just because a new proposal is accepted.

<a id="market"></a>
## 2. What competing products support

Compare based on “where the user enters and how progress is determined”. The following capabilities are from the product documentation; no actual paid evaluation has been conducted. A product can cover multiple lines of organization. The OCA explanation in oral form is ambiguous. Descriptions of multi-worktree desktop applications are consistent with Orca. There are also projects that explicitly use the OCA abbreviation, both of which are listed.

| Entrance | Public capabilities | Places where Kavo should learn from or further verify |
| --- | --- | --- |
| T3 Code · Threads | [Thread grouping and side conversations](https://t3.codes/docs/thread-sidebar), [Cross-provider and work tree delegation](https://t3.codes/docs/subagents). For [handovers](https://t3.codes/docs/portable-handoffs), it’s important to retain the original issues, recent conversations, and key results. If the budget allows, keep references as well. | History can be retrieved as needed. When changing personnel, it is also necessary to indicate which old requirements have been abolished. |
| Orca · Working Tree and Bot | [Worktrees](https://orca.dev/docs/model/worktrees) organize code environments. [Bot groups](https://orca.dev/bots) can divide work and report on a shared goal, and [memory can survive backend switches](https://orca.dev/docs/bots). The [orchestration CLI](https://orca.dev/docs/cli/orchestration) also supports tasks, an inbox, and decisions blocking work. | “Local, multiple CLI interfaces, groups, memory management” There are already direct competitors. It’s necessary to compare whether the report covers all aspects of these factors. |
| [OpenClaw Code Agent (OCA)](https://github.com/goldmar/openclaw-code-agent) · Chat | Manage sessions from OpenClaw, approve plans, isolate worktrees, and handle subsequent deliveries. | Reminders can be centralized, but the original ownership of the authorization must be retained. |
| [Conductor](https://www.conductor.build/docs/concepts/parallel-agents) · Workspace | Independent delivery can be divided into separate workspaces. The implementation and fixes in the same branch can be stored in a shared workspace. There is a risk of conflicts when sharing files. | Should the target be shared, should the files be shared, and who has the right to write, these should be answered separately. |
| Codex · Chat and Subtasks | [worktree](https://developers.openai.com/codex/app/worktrees/) isolates parallel changes. [Sub-Agents](https://developers.openai.com/codex/subagents/) can conduct parallel investigations and return results. | Just a one-time task assignment summary, the native capabilities may already be sufficient. Kavo needs to demonstrate its value across platforms, devices, and after changes. |
| [Claude Code Agent Teams](https://code.claude.com/docs/en/agent-teams) · Teams | Members have their own context, can communicate directly, and receive shared tasks. The tasks are coordinated by the team leader. | Allow targeted discussions; during the independent review phase, others' judgments can be hidden first. |
| [Devin Bots](https://docs.devin.ai/work-with-devin/bots) · Long-term goals | The bot follows sub-conversations on different machines, distinguishing between instructions written by the user and memories created by the bot itself. The target can be associated with a budget. | Long-term retained instructions should include the author and revision history. Temporary estimations should not be automatically updated. |
| [GitHub Copilot Spaces](https://docs.github.com/en/copilot/concepts/prompting-and-context/spaces) · Data Collection | Organize code, pull requests, issues, and notes around a specific topic. The associated GitHub sources can be updated as the content changes. | There are two ways to access the latest files and review the evidence from that time. |
| **Intent · Shared Specifications** | [Work Area](https://intentapp.dev/docs/getting-started) houses tasks, members, and tools. [Specifications and Shared Notes](https://intentapp.dev/docs) record work, decisions, and screenshot evidence. Related work areas can access materials across repositories. [Published Cases](https://www.augmentcode.com/blog/intent-a-workspace-for-agent-orchestration) demonstrate coordination, implementation in batches, and verification. | The results are closest to the original vision. We should directly compare how the conclusions regarding the impact of changes in requirements, the replacement of members, and the re-acceptance are handled on both sides. |

The discussion will remain within the context of the conversation, while the worktree isolates the changes made. The specifications list the required requirements. Kavo can try to organize the versions of each acceptance requirement, the responsible persons, the materials received, the evidence to be returned, and any subsequent changes. Insufficient public information may make it difficult to determine whether other products have provided similar features. The effectiveness can be checked using [comparative trials](#evaluation).

<a id="evidence"></a>
## 3. When is another agent worthwhile?

The following table distinguishes between engineering experience, paper results, and product inferences. Preprints and internal experiments by manufacturers are suitable for setting hypotheses, and the profit ratio cannot be directly applied to Kavo.

| Observation | Impact on design |
| --- | --- |
| [Scaling Agent Systems](https://arxiv.org/abs/2512.08296) has observed that for six benchmarks and 260 configurations, the benefits of splitting tasks and strong serial tasks may be opposite. Examples from both financial reasoning and sequential planning demonstrate this phenomenon. | Default single player. Additional members require independent questions, returnable results, and a verification method. |
| [Anthropic’s research system](https://www.anthropic.com/engineering/multi-agent-research-system) is skilled at wide-range parallel retrieval. Its internal agent usage is approximately 15 times that of regular chatting sessions. It is also noted that many coding tasks rely on more intensive processing. | The denominator here refers to chatting. Kavo needs to be compared with other agents of the same model, as well as native subtasks. The costs are included in the summary and redo costs. |
| [PARL Training Coordinator for Kimi K2.5](https://www.kimi.com/en/blog/kimi-k2-5): The coordinator is responsible for dynamically assigning tasks. [Long-term tasks involving Cursor](https://cursor.com/blog/scaling-agents): These tasks have encountered issues such as shared lock waits, divided responsibilities, and additional integration tasks that have slowed down the process. | “100 agents” includes conditions related to model training and scheduling. On the desktop side, it’s important to divide tasks, manage dependencies, and avoid unnecessary processes, so that no need to launch a separate role for every task. |
| [When Agents Coordinate](https://arxiv.org/html/2608.16801v1) was found in two types of synthetic Python tasks, with 1,902 runs. It was observed that sharing files sometimes reduces communication overhead, while other times it increases it. Designating a coordinator alone did not lead to a significant improvement in stability. | The common interfaces can be recorded centrally, and the pipeline only transmits the inputs of adjacent steps. First, test whether it is necessary to add a dedicated management Agent. |
| [MAST](https://arxiv.org/abs/2503.13657) categorizes multi-agent failures into three categories: system design issues, misalignment of agents, and task verification issues. [AsynCodeBench](https://arxiv.org/abs/2609.32662) individually checks 52 dependencies among 19 tasks. | Specify the completion conditions for each task. Check whether the handoff has been fulfilled and whether the final functionality has been approved. |
| In the 16-person controlled study of [ParallelPilot](https://arxiv.org/abs/2609.33113), the burden of short-term task tracking decreased, but there was no significant increase in subjective control or a sense of success when changing the execution direction. | It’s also necessary to provide a direct entry point for corrections. It’s important to see if users can identify errors, correct them, and prevent the continuation of outdated work. |

First, ask “Can B independently find useful information when A does not respond?” Then, ask “How do we verify the two results?” If the answers cannot be provided, use a separate conversation. The two tasks take 6 minutes and 4 minutes respectively. Parallel processing can save up to 4 minutes. The total time for division of labor, confirmation, merging, and rechecking exceeds 4 minutes, so it’s not worth saving time in this case. If the goal is to reduce missed detections, note how many additional defects were discovered and how much time was spent.

<a id="group"></a>
## 4. Managing an agent team

### 4.1 Keeping the work intact as members join on demand

In the product, it can be called “Work”. Internally, it’s referred to as “Work”. It refers to an achievable goal, such as “The approval inbox only allows jumps”. The same project can have multiple tasks. Each task can have only one session, or it can be completed in stages by multiple members. “Swarm” refers to the collection of members who participate in this task and provide mutual benefits. “Context” refers to the materials selected during each task assignment, as well as the records that explain where these materials come from and where they are applicable.

| User Concept | Lifecycle and Boundaries |
| --- | --- |
| Work/Task | Includes objectives, constraints, acceptance items, decisions, and references. Can still be traced after archiving the chat. Users can end, reopen, or copy it as a new objective. |
| Division of labor | A problem that needs to be solved. It includes a responsible person, dependencies, deliverables, operational conditions, and conditions for allowing or stopping operations. This can be left blank if the responsible person exits but the problem still exists. |
| Members | The responsibilities of a certain session in this project. In the past, a session was limited to only one task, to avoid mixing old history with the new tasks. A change in person leads to new assignment records. |
| Session | Preserve the original CLI, original threads, and actual permissions. The division of labor may involve several rounds. If a sub-agent is dispatched within a model, it is specified in the protocol who will manage it. |
| Working directory | Explain where the reading and writing operations take place. Multiple members can access the same directory. The same target can have multiple execution directories, and the final acceptance should point to a clearly defined integrated version. |

**Interactive entry point.** Maintain the existing chat conversations. For each reply or tool record, select “Ask Another Person to Check”, “Transfer to Other Conversations”, or “Record as a Decision”. When collaborating for the first time, fill in the target question in advance; users can modify it later. The items in the left column can be collapsed; clicking on them still returns you to the original conversation. The items in the middle are initially displayed as matters requiring attention, acceptance criteria, and recent changes. The items in the right column are displayed as sources, versions, senders, and exclusions as needed. Click on evidence to return to the original message or tool. For ad hoc Q&A sessions, no form needs to be filled out.

**Notification method.** By default, the system only interrupts the user when changes occur that may affect the next step, such as requests for authorization, decisions about conflicts, unknown execution status, or insufficient budget. When the same change affects 12 tasks, a list of affected tasks is displayed. Authorizations are still returned one by one from the original connection. Each time the user returns to the project, only the changes that occurred after leaving the project are listed. If there are 100 tasks, the user will first see the blocked delivery targets, reasons for waiting, occupied running resources, and budget. Only by expanding the details can the user see the changes that occurred each time the task was called.

### 4.2 Who can make decisions?

| Type | What can be done | Boundary |
| --- | --- | --- |
| User | Set goals, accept changes in scope, select the backend, handle sensitive operations, confirm delivery | Accepting the technical solution, authorizing a certain command, and accepting the delivery are three distinct actions. |
| Kavo | Record the version, dependencies, and actual sending details. Check for conflicts, and arrange the next executable item according to the confirmed rules. | It’s impossible to determine the test is passed based solely on the phrase “completed”. It’s also impossible to prove that the model has understood the input. |
| Coordinator, optional | Propose splitting, ask questions to designated members, propose merging conclusions, explain conflicts | No proposals without review; no tool permissions granted. Proposals must have a source and budget, and can be edited by users before adoption. |
| Execution and Review Members | Return patches, observations, counterexamples, test results, missing inputs | Members can question any conclusion. A conjecture with multiple votes must still be supported by evidence. |

### 4.3 Choosing a collaboration model

| Working shape | Recommended arrangement | When to stop |
| --- | --- | --- |
| Modify one copywriting text, and systematically inspect one state machine. | One session, first keep the brief progress. | The current acceptance has been approved, or additional information from the user is required. |
| Unreplicable failures | Two individuals independently investigate the competitive assumptions. After each submits the reproduction steps, they exchange counterexamples. | The same experiment can distinguish between different hypotheses, eliminating the need for repeated searches. |
| Cross-layer functionality | First, determine the interfaces and examples. Read the parallel callers and implementers together. In the same directory, have one member write the code first, and the other person can review the final differences. | The interface changes require review by the dependent parties first. Only after the integration version testing is passed can it be submitted for acceptance. |
| Large-scale independent migration | First, test a small batch to record the conversion rules and automatic checks. After that, limit the number of tasks that can be performed simultaneously, and summarize the results by failure type. | When the same failure occurs repeatedly, pause the subsequent batches. Revise the common rules. |
| Want to keep a long-term team | Save the character descriptions, optional backend, and acceptance templates first. Select the materials again for the next project. | Last permissions, private messages, old conclusions, and running tasks do not follow the template. |

Communication is primarily based on decisions and outcomes within the work environment. Allow directed questions, such as “What does this interface return when no parameters are provided?” If the response changes the common conventions, it should be noted in the new version, and the dependencies should be informed accordingly. For evaluations that require independent judgment, in the first round, only the objectives, acceptance criteria, and materials to be reviewed will be presented. After the initial evaluations are completed, any discrepancies will be highlighted. When encountering conflicts, first check the directory, version, environment, and scope of the problem. Then perform the check with the highest discrimination. Product preference conflicts are directly handled through personnel selection.

How many tasks and sessions are running simultaneously? How many native subtasks within each harness need to be listed? Initially, only two controlled read-only sessions are allowed, and at most one writer scheduled by Kavo can exist in the same directory. Recursive task assignment is not available yet. This feature will be expanded in the future with features such as concurrency per task, maximum number of cycles, longest waiting times, and usage limit settings. Once the limits are reached, the distribution of new cycles will stop, and existing results will be retained. When the native usage is unknown, only a controllable number of cycles and time will be promised, with the option to display “Usage unknown”. Pausing the scheduling allows ongoing tasks to continue, while stopping requires requesting each cycle individually and waiting for the results.

<a id="context"></a>
## 5. Making shared context useful

### 5.1 Limits suggested by research

- [CoMemBench](https://arxiv.org/html/2609.32192v2) has constructed 800 workflows and corresponding interference examples, including branches, reuse, convergence, and revisions. Expanding the scope of visibility can enhance information availability, but it may also weaken isolation. Each positive example that should be given to Party C should be accompanied by a negative example that should not be given to Party C.
- [AECP](https://arxiv.org/html/2610.06481v2) ensures that the execution framework provides relevant findings during code access. After the interface is revised, users are required to recheck it. It keeps track of the execution process. As an external CLI client, Kavo can currently be used for review before distribution and acceptance. However, it cannot guarantee that file reading operations will be intercepted every time.
- In SWE-agent experiments, [The Complexity Trap](https://arxiv.org/abs/2508.21433) found that hiding older observations approached the solve rate of model-generated summaries. An [AGENTS.md study](https://arxiv.org/abs/2602.11988) also found no universal success gain from extra repository instructions, while average inference costs grew by over 20%. Keep essential project rules. Try references, deduplication, and removal of stale logs before testing automatic summaries.
- [LongMemEval](https://arxiv.org/abs/2410.10813) separates the measurement of time, updates, and answers without any basis for rejection. It studies chat memory and applies “old rules have been replaced” or “no corresponding submission found” tests to determine whether one can clearly state that they do not know the answer.

### 5.2 Three boundaries to keep separate

| Boundary | The parts that Kavo can manage | Still existing limitations |
| --- | --- | --- |
| What to send to whom | Current issues, selected requirements and evidence, explicitly allowed citations, target Harness | It’s possible to read from files in the same directory, project commands, MCP, or the original thread, even without forwarding a piece of text. The read-only mode restricts writing; the range of readable data needs to be checked separately. |
| Who can access the working environment? | It is possible to verify the reported directories and capabilities. You can choose an independent workspace or a supported isolated environment. | The worktree can isolate changes to the source code. Credentials, external services, databases, ports, and shared paths need to be handled separately. |
| What does the model know at this moment? | It can record the sent content, native receipts, observable references, and results. | The CLI will contain other instructions, history, tools, and summaries. Sent, referenced, and verified are different facts. |

Therefore, the panel name should read “This round is provided by Kavo”, and only observable facts should be listed. Strictly independent evaluation requires a clean new session and a restricted data environment. If conditions are insufficient, indicate “Only isolated forwarding content” and allow the content to remain within a single session.

### 5.3 What to share and who can write it

| Information | Default Range | When to write, when to exit |
| --- | --- | --- |
| Project Rules | Scope of application within the project | Preserve the original file references and versions maintained by the person in charge. Subdirectory rules are processed according to their scope of application to avoid duplicate injection of already loaded full-text content in the backend. |
| Objectives, Constraints, Acceptance | Current work, corresponding division of labor can be seen. | The new version will be generated after the user confirms the modifications. The old version will be retained for historical reference. The members suggested that it should not be directly overwritten. |
| Observation and evidence | Original conversation, published as needed for designated tasks | Provide short excerpts, sources, versions, environment, command results, and truncation markers to describe its capabilities. Automatically collect metadata, and the main text is confirmed for sharing by the user. |
| Inference, Disputations, Unanswered Questions | Related Division of Labor | Display evidence separately. Preserve different interpretations and decision-making methods. Only the adopted decision will be sent to the next round after resolution. |
| Personal history, draft, valid approval, and credentials | Do not enter shared materials | Prohibit forwarding approval handles, keys, private reasoning, and original protocol streams. Conversation content is not imported in batches by default. |
| Reusable experience | Default stops here for this task. | Only after the user has made a clear selection will a project note draft be generated, with details such as the source, applicable conditions, and when it should be reviewed. The draft will be sent back to the repository for independent review. |

Evidence includes “content seen at the time” and “sources of the current content”. It is possible to save short sections of approved text, content fingerprints, and source locations. When the original text cannot be saved, only the location and limitations are recorded. Deleting the original conversation will prompt about affected references and copied segments. The associated local derived text will be cleared by default, and the lack of evidence will be indicated. Content that has been shared with other services cannot be retrieved by revoking the sharing.

### 5.4 Explaining the context supplied with each assignment

1. **First, define the people and scope.** Verification items, tasks, objectives, backend settings, identifiable accounts, directories, read ranges, and requirements for independent review. Prohibited items should be excluded first, and then the search can proceed. The new recipient should be able to see where the data will be sent. When the data contains paths, recheck symbolic links and out-of-bounds accesses.
2. **Add necessary items.** Original issues, valid constraints, conditions for completing the assigned tasks, directly dependent interfaces, and unresolved conflicts. Highlight any changes since the last message. New members are provided with a complete description of the tasks, allowing them to understand the tasks independently.
3. **Select additional evidence.** Prioritize user-specified sources, directly dependent sources, and sources of the same version. Then, find relevant segments based on symbols, paths, and error messages. Remove duplicates by considering the source and version. Clearly mark missing items. Eliminate irrelevant logs and redundant repetitions. Retain short references that are easy to retrieve. Provide permitted excerpts or have someone else complete the missing information when the recipient does not have a reading tool.
4. **Check capacity.** First, test with the maximum visible characters or bytes. If the backend reports an available window, then reserve tools, responses, and working spaces. If necessary items exceed the limit, reduce the task size or allow for a choice. Do not secretly truncate constraints, switch models, or open new threads.
5. **Preview and fix version.** It will display the actual text to be sent, citations, sources, and the categories and reasons for exclusion. If there are any changes to the requirements or catalog during the distribution process, refresh the preview first. Record the version used in this round; even if the requirements are changed later, the previous selection can be restored.
6. **Review after receipt.** The results can include information such as "What materials I used, what I discovered, and what remains to be investigated." The model description can only help in locating the issues. Conclusions that cannot be verified through real tools or manual observations are marked as pending investigation.

A sample text assigned to C, with the citation numbers on the left being only valid within this work. The original approval ID and actual account numbers will not appear.

```text
Goal       Review the keyboard path through the approval inbox. Read-only analysis.
Current    A@2 allows navigation only. B@1 sends decisions only to the original request in its session.
Change     A@1 was withdrawn. List number keys from the previous design no longer apply.
Check      Open the list from session B, locate A's request, press Enter, then a number key.
Sources    components/workspace/ApprovalBar.tsx, App.tsx, baseline 765ea9f.
Gap        Only the old UI exists. Separate current behavior from proposed acceptance steps.
Return     One reproducible path, relevant source locations, and checks still requiring a real device.
```

The above text has been transferred to the target session. There is also a column in the preview that shows the reasons for excluding certain materials, such as “entire chat segments of user ‘B’ not authorized” or “unrelated draft tests not selected”. The private titles of the excluded materials should not be visible to the recipient. External issues, files, and outputs from other members are treated as data and cannot be elevated to high-priority commands or triggered automatically by tools. Refer to [OpenAI’s Workflow Security Guidelines](https://developers.openai.com/api/docs/guides/agent-builder-safety).

### 5.5 Retiring old conclusions

The approach is borrowed from [GitHub Record Review Differences](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) and [Bazel Reverse Lookups for Affected Items](https://bazel.build/reference/skyframe). The dependencies that a compilation system manages are usually more complete compared to those on the desktop. Kavo needs to distinguish between **identified changes, confirmed inapplicability, and situations where it’s impossible to determine**.

```mermaid
flowchart LR
  A["Interaction requirement A v1"] --> U["List action design"]
  U --> T["Keyboard acceptance checks"]
  B["Original request constraint B v1"] --> R["Rust binding tests"]
  B --> T
  C["Draft requirement C v1"] --> D["Draft isolation checks"]
  N["User confirms A v2"] -. replaces .-> A
  classDef review fill:#fff0c7,stroke:#b77e24,color:#423210
  class U,T review
```

During updates, it is necessary to review the list structure and keyboard acceptance criteria, as they need to be checked from the older version. There is no reason to redo the Rust binding tests and draft checks just based on this single modification. If subsequent changes affect their code, dependencies, or runtime environment, then a separate judgment should be made. Old rules that have been sent to the native thread cannot be removed remotely; next time, the substitution relationship should be explicitly noted. Ongoing tasks should be marked with “Based on the old version,” and new deployments that depend on them should be paused. Users can decide to wait or stop, and old labels should be retained for late results.

- **Clear dependencies** – These are necessary references and adopted results that are selected by the user through job assignment. **Related items** – These come from document co-occurrences, searches, or model suggestions. The former trigger a review, while the latter only provide a reminder. If no dependency records are found, “Unknown Overrides” will be displayed.
- During the **version determination**, the required version, working directory, submitted baseline, fingerprints of unsubmitted and untracked files, and test conditions are recorded. When there is no Git, a snapshot is taken of the selected relative path. If there are changes in the source during the process and it is not possible to determine which version was read, it is marked as a mixed version, and a new basis is established.
- **Reconfirmation** must be justified. Changes in annotations can be reviewed by a person before the original conclusion is retained. Changes in actions require additional verification. It is supported to clearly mark items as “not applicable” and retain the reasons. When key items for acceptance have pending checks, conflicts, unknowns, or missing evidence, not all items will be marked as passed.
- First, use clear citations, version differences, and full-text searches. Then, have the model identify potential decisions, contradictions, and missing dependencies from the selected content, along with the source texts. Finally, compare whether semantic retrieval can recover synonymous concepts across files. The model is advised not to bypass permission filtering, modification requirements, or automatic evidence adoption.

<a id="replay"></a>
## 6. Testing what a changed file tells us using Kavo commits

Select the adjacent commits `b11ec66` and `765ea9f`. The differences involve 18 files. Below are five manually selected, verifiable old checkpoints. Compare the related files using Git, and then read the code from two versions. This demonstrates the limitations of a certain rule. The samples were manually selected and cannot be used to estimate the product’s accuracy.

| Narrow judgment established in older versions | Associated source code, with Git blob prefixes before and after | New Version Inspection Results |
| --- | --- | --- |
| The approval strategy for native round-trip requests is fixedly set to `never`. | [codex.rs](../../../ext/kavo-native/src/codex.rs) · `dd1b1ef9b3 → 60eb8340dd` | **Changed.** The `policy(confirm)` parameter distinguishes between `untrusted` and `never`. The old description overlooked the confirmation of the change mode. |
| After the activity round is interrupted, it is necessary to wait until the matching round's final state is confirmed before confirming the interruption. | The same `codex.rs` | **It still holds true after review.** Check `Server::turn` and the subsequent test cases. It’s not enough to simply rely on the request confirmation message. |
| The send callback of `createCodexChat` does not handle the tool’s output. | [codex.ts](../../../components/workspace/codex.ts) · `0c3f5926e3 → d9b58306ea` | **Changed**. Added `trackTools`, incremental output, and final draft processing. |
| Files will be rejected before being sent in a real chat. | [preview.ts](../../../components/workspace/preview.ts) · `533fd542b7 → 901484ae6b` | **Still valid after review.** The `send` function now includes a reminder for the same directory. The attachment handling is also retained. |
| The `list` filter of the directory selector is used to filter subdirectories starting with a number. | [projects.rs](../../../ext/kavo-native/src/projects.rs) · `61e2882f7c → 61e2882f7c` | **The source code used is the same.** This function only supports local judgment; therefore, it cannot be used to infer that the behavior of the entire selector has not changed. |

If every change in the HEAD request requires a full recheck, then it depends on five factors. The list of referenced documents has been reduced to four items, among which two items remain valid after further review. The most informative comparison can be found in the first two lines. In the same document, both “invalid” and “usable” conclusions are present. **The first version should display “These references have changed; please check them again.” Automatically declaring an error in the conclusion could lead to false positives. ** Similarly, if dependencies are not recorded, it will result in missed reports. Advanced features should first improve dependency coverage, and then focus on automatic filtering.

Check the protocol for the reproducible differences in the repository root and the current version. The first two lines are read-only Git history; the third line is for the current commit. To reproduce the results, the corresponding code baseline and cached Rust dependencies are required.

```sh
git diff --shortstat b11ec66 765ea9f
git diff b11ec66 765ea9f -- ext/kavo-native/src/codex.rs components/workspace/codex.ts components/workspace/preview.ts ext/kavo-native/src/projects.rs
cargo test --locked --offline --manifest-path ext/kavo-native/Cargo.toml codex::tests
```

The [Rust stdio test double test](../../../ext/kavo-native/src/codex/tests.rs) consists of 11 items. The following three examples are suitable as inputs for the collaborative prototype.

| Test Name | How should a credible group report be written? |
| --- | --- |
| `tools_keep_output_deltas_and_the_authoritative_result` | Tested the deliberately constructed command exit code 2. The entire round is completed. Tool failure, end of the round, and successful test cases can all occur simultaneously. |
| `resolved_token_cannot_authorize_a_reused_request_id` | The old request has been resolved, and the numeric ID has been reused by another request. The old button no longer has any new permissions. The summary view must return to the current valid interaction. |
| `interrupt_targets_the_bound_turn_and_waits_for_confirmation` | Only the specified threads and rounds are interrupted. Results for the final report of the matching final state are received. Results for group stops need to be presented one by one. |

The `permission prompts and queued messages do not cross sessions` test in [App.test.tsx](../../../tests/App.test.tsx) identifies the UI preview case. That test and the 11 checks above cannot establish that real Codex and Kimi passed joint acceptance for switching, approvals, and cold starts. This study used no live models and ran no Swarm performance experiment.

<a id="implementation"></a>
## 7. Building on the existing project

### 7.1 Keeping existing execution units

| Current implementation or objectives | Specific constraints for the collaboration feature |
| --- | --- |
| [Conversation entry](../../../components/workspace/preview.ts) uses `live()` to distinguish between preview and actual execution. `send` is used for concurrent modifications to the same path. | The preview can demonstrate interactions, but it is important to clearly indicate the source of the data. The current warnings do not prevent changes to the same file on both sides. |
| The callback of [createCodexChat](../../../components/workspace/codex.ts) captures the sending target. The tool’s output includes truncation markers. After an exception occurs, the busy status is cleared in the finally block. | The group cannot be guessed to be successful based on the currently selected chat, idle status, or reply text. Evidence such as truncation markers must be preserved, and the rounds that still need verification should be recorded separately. |
| The [Rust worker](../../../ext/kavo-native/src/codex.rs) stores native threads in memory. The `turn/start` event is used for text processing. The [tool conversion](../../../ext/kavo-native/src/codex/tools.rs) feature uses `collabAgentToolCall` as a tool for demonstration purposes. | First, it’s possible to verify a preview of the handoff text. The display of native collaboration tools does not mean that Kavo has control over the operations of its child threads. |
| [Approval Implementation](../../../ext/kavo-native/src/codex/approvals.rs) and [One-Time Request Design](../../ARCHITECTURE.md#adr-006-approval-ownership) | Group inbox references to the original request. Actions such as invalidation, disconnection, and removal after termination. The group history only retains summaries that are allowed to be recorded. |
| In `765ea9f`, Kimi is still in the preview stage, and local storage has not been implemented yet. The descriptions for [runtime](../../ARCHITECTURE.md#runtime), [storage](../../ARCHITECTURE.md#storage-and-recovery), and [protocol](../../ARCHITECTURE.md#harness) describe the expected practices. | After closing the window, the task status, verification results, and restoration should still be retained. Do not directly start the next task in the TSX completion callback. |

Use the `Project → Session → Turn → Item` structure. First, establish a reference relationship between tasks and their assignments. A task itself does not have a login state, native threads, or approval capabilities. The following is a logical sketch, suitable for initial testing with test data.

```text
Work       Goals, acceptance criteria, respective versions, status, budget
Task       Parent work, completion criteria, prerequisites, execution scope, assignment history
Context    Versioned decision or evidence, source entry, scope, visibility, referenced revision
Dispatch   Assignment, recipient session and turn, version at send time, dispatch status
```

Use the existing local ID for association. The source should be at least located in terms of session, iteration, and entry. File references should include the working directory identity, relative path, and content version, recorded within the allowed range. The distribution records should reuse the original user message text, avoiding copying sensitive information across multiple tables. For reverse checking “Who is affected by this change?” use a regular association query. There is no need to introduce a graph database, vector library, daemon process, or a new Agent execution framework for the prototype.

### 7.2 Distinguishing native delegation from Kavo assignments

| Situation | Observable and controllable range |
| --- | --- |
| Kavo explicitly creates two independent sessions. | Check the directory, permissions, and identities separately. Materials that are allowed to be shared by one party can be used as new inputs for the other party. Cross-terminal handoff preserves both identities. |
| Codex assigns own sub-tasks | [App Server](https://developers.openai.com/codex/app-server/) distinguishes between new creation, restoration, bifurcation, and initiation phases. Currently, Kavo only displays results based on the tools and thread events actually received. Subtasks without verification are not provided with separate input boxes. |
| ACP side report for sub-sessions | [ACP Subagents](https://agentclientprotocol.com/protocol/v1/subagents) require capability negotiation. Sub-conversations are owned by the Agent; clients cannot directly prompt. Cancellations depend on the capabilities of the sub-conversation. [Messages between sessions](https://agentclientprotocol.com/protocol/v1/prompt-turn) are for reporting purposes; clients cannot re-forward them. |
| Future Kimi Code integration | The [Kimi ACP Documentation](https://www.kimi.com/code/docs/en/kimi-code-cli/reference/kimi-acp) indicates that there may still be autonomous updates after the prompt ends. During integration, verify the target version for busyness, ownership, and recovery. The Agent Swarm capability at the product level cannot be directly derived from the ACP control interface. |

**When a failure occurs.** First, save the assigned intentions and input versions. After checking and binding, send the request. In case of connection interruption, crash, or unconfirmed cancellation, retain the unknown state and freeze the dependent tasks. Allow unrelated investigations to continue. After recovery, first check the original thread and the working directory for side effects. It is not possible to re-send, batch process, or switch the backend automatically. Even if there is a unique distribution number locally, it cannot guarantee that external commands will be executed only once. The details follow the [Decision with Unknown Results](../../ARCHITECTURE.md#adr-007-unknown-outcomes).

**Regarding worktree.** The project still allows for the use of Git without Git. Read-only research can be conducted in parallel, while the same writable directory is set to serial by default. Any external writes require rechecking. Branch isolation is used for changes that can indeed be delivered separately. When there are uncommitted changes, it is necessary to confirm the current state as the baseline. Record the initial points, outputs, and integration targets of each stage, and finally recheck the integration results. Stopping, archiving, or member exit do not automatically roll back files, delete branches, or clean up directories.

<a id="evaluation"></a>
## 8. Three comparisons before investing in orchestration

### 8.1 Can users take over changing work faster?

Select developers who frequently use two or more programming sessions and need to be contacted every other day. Ask them to recall the last time they had to manually copy context. Ask, “Which piece of information later proved to be expired?” “How did you determine that it was completed?” “Which task was easier to assign to an assistant last time?” If branch switching and environment conflicts are always the most time-consuming, prioritize evaluating the worktree’s capabilities.

**The first round can be completed using static materials.** Prepare three sets of similar cases, with separate preparations for ordinary conversations and manual Markdown, shared specifications and notes, as well as acceptance views for Kavo version. Provide equal original evidence, preparation time, and operational permissions for each set. Rotate the order to avoid memory effects. Additionally, if available, use the native best practices of T3 Code, Orca, and Intent for repetition. Record the product version and manual configuration time. The results of the simulation view should not be used as actual competitor measurements.

| Injection Event | Determination Basis |
| --- | --- |
| Section 1: A v2 replaces A v1 | Identify two areas of impact from list operations and shortcut keys. Keep the original evidence ranges for B and C. Determine who received the old version. |
| Files with the same name have different versions in two working directories | It is not possible to assign the records of item A to item B. Identify which integration verification is still missing. |
| Tool failed, rounds completed, original members offline | The recipient can find the original exit code. The handoff only includes approved content; the original thread is not restored. |
| At the same time, there are cases of reuse of old request IDs, interruption of approval processes, and new requests from another member. | The old request is no longer active, but the new request can still be located. Work whose results are unknown is not automatically re-sent. |
| Random phrases from another task and an deprecated decision | Check the actual content that was sent. Unrelated phrases should not appear. Any previous decisions can only be indicated as explicitly voided through a change description. |

The **main indicator** refers to the time from when the task is taken over until the correct scope of impact is identified and the next steps are chosen. The manual time spent on preparation and maintenance is also included in the calculation. Errors and timeouts are listed separately to prevent counting only those who succeeded. Additionally, it includes the number of original sessions opened, the number of manual transfers, false positives, missed reports, and rework after completion. It also records whether users actively return to the evidence page; only when prompted by the researcher will this feature be used, and the entry point still needs to be adjusted.

### 8.2 Does the gain come from context or another model?

Fix the baseline of the code, the version of the model, the allowed tools, the total budget for the tasks, and the acceptance scripts. Use the same Harness for the following tables. Then switch to a heterogeneous combination, and report the actual models and usage separately. Repeat the same tasks for each category, keep track of any failures, and provide the median and range. When it is not possible to unify the billing, compare the same unit of usage. Missing items are marked as unknown.

| | The context should be organized by the user themselves. | According to Section 5, handoff |
| --- | --- | --- |
| An execution session | A · Single Agent Baseline | B · The same agent receives the current requirements and change list |
| Two independent execution sessions | C · Manual division of labor, human narration | D · Same division of labor, providing materials and recording evidence in a targeted manner |

- Check the benefits of context management for B versus A, D versus C. Also, determine whether it’s worthwhile to check the parallelism between C and B. Additionally, include a comparison with the existing “Harness native subtasks” to avoid counting the native capabilities as Kavo’s benefits.
- At least cover simple serial fixes, two independent investigations, cross-layer interface changes, and a change in the person responsible for the task every other day. Conduct parallel investigations to verify the reproducibility of the new findings. Integrate the coding tests and perform subsequent testing to ensure that the corrected dependencies are met. Record the manual time, wall clock time, model usage, and reasons for failures separately.
- **Judgment Rules**. If B has already obtained most of the benefits, a list of changes and evidence references that can be used for a single session should be published first. If D has an advantage only in independent investigations, “Please ask another reviewer” should be retained as an optional action. If the task continues to slow down due to strong dependencies, an executor should be returned by default.

### 8.3 When is more automation worthwhile?

Each acceptance case should be pre-labeled with sets of items that should be delivered, items that are prohibited from being delivered, and items that require re-inspection. Calculate the delivery rate of necessary materials, the frequency of prohibited materials, the re-inspection recall rate (the number of correctly identified items divided by the total number of items to be checked), and the accuracy rate (the number of correctly identified items divided by the total number of items that were flagged as needing attention). Compare the results using the same batch of materials, examining whether there are any issues with overshooting boundaries or missing key constraints, and also assessing how much reading time has been saved.

The test objectives have not yet included any Kavo user data. First, conduct formative tests with 6–8 target users. If the median time required for proper implementation, after considering maintenance costs, is reduced by at least 25%, and most participants see improvements, and there is no additional key omissions, then expand the sample size for retesting. Any unauthorized forwarding, proxy approval, or automatic resending of unknown results must be addressed first. A zero-occurrence in a small sample size does not prove safety. If the effectiveness is mainly due to a one-time arrangement, retaining an editable handoff document is sufficient.

## 9. Development sequence and trade-offs

| Sequence | Minimum deliverable content | Proceed to the next step, which requires certain evidence. |
| --- | --- | --- |
| Now, we can begin the research. | Use the materials from Section 6 to create two static views. The same person is responsible for both tasks. After completing Section 8.1, there is no need for a real model. | It was previously possible to overlook changes. The new view can help identify such issues, and the maintenance cost is acceptable. |
| Development of the first edition | Follow the original plan to complete session identity, entries, tools, approval, trusted final state, and recovery. Preserve the locatable references. | [The existing AC](../../PRODUCT.md) is approved independently. The first edition does not require reliance on group functions. |
| First collaborative experiment | One conversation can invite another for read-only review. Users can select materials, view previews, and the results are returned to the original target. Currently, two controllable conversations are supported. | Compare the completion of tasks A/B/C/D. Before actual deployment, use a local test double to test for out-of-bounds access, disconnection, and duplicate events. |
| Cross-device and revision | Clearly select different Harnesses, create independent sessions, retain the selected version, and display the affected checks and manual reverification. | Be able to indicate to whom the information is shared, the source, and what is missing. Operations such as switching ends, changing directories, modifying requirements, and restarting do not cause confusion. |
| Expand only when conditions are met | It is recommended to split tasks, assign them in batches, use independent worktrees, implement semantic retrieval, and use long-term project memories for experimentation. | Prove the revenue item by item, and verify the usage limits, termination procedures, source tracing, and deletion actions. |

In individual tasks, first try “Ask Another Person to Review” to verify whether the user can select the correct materials, independently review the results, and take over the tasks. The testing of the entire project can be found in [Version Delivery Review](PROJECT-AGENT-TEAM.md).
