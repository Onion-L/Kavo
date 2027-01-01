# How agents learn and correct each other during daily work

2026-12-27 · Code baseline `2390046` · Product proposal and local offline testing · Groups and automatic learning have not been integrated into the product yet

**Assign work as usual. Let the team learn from rework and verification.** Remove the manual step of choosing lessons for the next person. The previous design missed lessons users never saw, such as a mistake a teammate caught early. The project delegation already specifies what the team can read, who can receive information, and how much it can spend. Within those limits the team records, retests, adopts, corrects, and retires lessons. Users need no knowledge base to maintain.

The [team study](PROJECT-AGENT-TEAM.md) looks at who delivers a release. The [context study](AGENT-SWARM-CONTEXT.md#context) asks how someone else takes over the same work. This study looks ahead to the next release. **After the original problem solver leaves, can others catch similar issues earlier or even find cases the original author missed?**

It is recommended to let the team automatically accumulate **paired examples**. One example can illustrate where changes are necessary, while another can serve as a reference for behaviors that remain correct. When working on complex tasks, colleagues can provide explanations. As long as there are consistent checks, even if everyone explains things incorrectly, the team can still retain these examples. The weights of the underlying models can remain unchanged, but the checks, methods, and division of labor for the project will change.

[Real Code Replay](#handoff-trial) · [Daily Operation Rules](#daily-learning) · [How to connect to Kavo](#implementation) · [How to prove that the team has improved](#evaluation) · [Control Experiment](#evidence) · [Research basis](#sources) · [Re-run script](#protocol)

<a id="handoff-trial"></a>
## 1. Can the team learn when the model fails to learn?

I extracted the four versions of Kavo’s [`contextFor`](../../../components/workspace/handoff.ts) from the temporary directory, called the actual functions, and input all the synthesized data. It determines which questions and answers should be carried when switching backends. There were two instances of adjacent changes in history, which are suitable for simulating a situation where one member finishes their work, another member makes changes, and then a newcomer takes over.

| Changes | Situations that must be changed | The most easily misleading adjacent situations |
| --- | --- | --- |
| `7126f05 → a7d881f` – Supports compression commands | Send directly to `/compact`, and the entire round will not enter the handoff phase. | User asked "Explain /compact". Normal Q&A should still be preserved. |
| `a7d881f → cef6770`, hide internal summaries | After an ordinary issue, there is only a hidden summary. The issue remains intact, and the summary is removed. | In the same round, if there are both normal replies and hidden summaries, the normal replies should still be retained. |

**First, correct the errors in the two models.** The local Qwen3.5 models, both 0.8B and 9B, take turns proposing rules and finding counterexamples. The program automatically selects a rule for each change in the first output. The proposer only considers this rule and selects one from the preset 20 filtering rules. The challenger then selects one from the remaining eight input options to challenge. The real function is used for verification, and a single correction is allowed if the answer is incorrect. During the entire process, no one chooses which rule they want to use.

- The first time, both were learned correctly. In the second attempt, 0.8B chose the rules for processing compression commands. 9B selected “normal replies and hidden summaries coexisting”, but the actual output overturned the proposed rules on the spot. After reviewing the counterexamples, 0.8B still chose the original rules.
- After switching roles, 9B considered “/compact” as an instruction as well. The example chosen by 0.8B did not reveal its flaws. The program’s further investigation revealed that 9B’s rules were not even explained in the initial examples. Even after giving it a chance to be revised, the mistake remained.
- The second rule in both directions is automatically blocked. **The ability to identify good counter-examples, to correct based on feedback, and to decide what to adopt are three essential abilities.**

**Let the program also identify checks that can be run repeatedly based on the differences.** For another control, I tried each of the same 20 candidate rules. For each change I compared 36 inputs to find a minimal set excluding all invalid rules. The program chose the four examples above. Learning only from changed outputs in the first round would even allow “drop all messages.” The ordinary question whose output **stayed the same** excluded that overbroad rule.

Using the output of the earliest version as a starting point, and considering 12 other inputs, it is necessary to compare and ensure that the number of message types and their order match the results of `2390046`.

| Conditions available when taking over | Matching numbers / 12 |
| --- | ---: |
| The earliest behavior that is still followed | 2 |
| Learn to identify independent instructions only | 6 |
| Learn only how to filter hidden replies. | 8 |
| Directly overlay two drafts of 9B | 5 |
| Each direction only retains the validated models | Each one is 6. |
| The program finds two compatible rules with changes within the limited options. They are listed together. | 12 |

Any combination of two rules can result in 400 possibilities. Using just these 4 examples and all 36 examples, the resulting combinations are all the same 4 combinations. On 12 new inputs, they all match. **The next member truly needs to inherit these four checks, as well as understanding why both sides need to be preserved.**

This is a restoration of historical behavior. The rules, input generator, and verification methods are pre-written by humans. The enumeration comparison and model proposal are executed separately. 12/12 falls under finite rule search and cannot be considered a model. All inputs are single-round interactions, without covering real multi-round handoffs, length truncation, or other items. The old implementation may also have flaws. Actual products must first verify the [compression conventions](../../subsystems/APP-SERVER.md#context-and-compaction) and [handoff requirements](../../subsystems/APP-SERVER.md#cross-backend-handoffs) before the observed behavior can be considered expected. [Replay details](#protocol)

<a id="daily-learning"></a>
## 2. Daily operation

### Correcting errors within a task

Suppose you say, “Get the compressed summary in handoff sorted out.” The person in charge determines the scope of acceptance. A modifies it, and B reviews it. As long as there is already a review task for this work, the same set of evidence will be used. There is no need to initiate a separate agent for each message to handle the reflection.

1. **First, make individual judgments.** Party A shall provide modifications, the version used as a basis, and verification results. Party B should first review the original requirements, the products of the same version, and the allowed inputs. After that, Party B can present its own expectations, and then review Party A’s conclusions. It is possible to read the patch notes, but the answers provided by Party A should not be taken as the standard. If the reviewer has used the same method, it should be indicated. Otherwise, another check should be performed.
2. **Conduct the divergence into a reproducible difference.** A believes that it is sufficient to filter out the entire round that contains abstracts. B adds a record of the same round with normal responses. The check shows that the normal responses have also disappeared. Only the minimum input, expected difference, actual difference, and check locations are returned to A. A retains the right to write them, while B does not modify the same directory.
3. **Provide a targeted correction.** Filter by item, re-run the original example, the counterexample of B, and the previously normal examples. If there is still a discrepancy, stop the repeated discussion. If there are ready-made independent checks, judge based on evidence; if evidence is lacking, retain the unresolved items. Only when the requirements themselves conflict or exceed the authorization, or when there must be a choice in delivery, will the user be interrupted.
4. **Even if it isn’t fully repaired, at least keep the useful parts.** Verified counterexamples can be saved independently. The correction method has not been approved, and subsequent individuals will still know which input will result in an error. When Party A encounters similar work again, they will also receive additional checks from Party B.

### Automatically choosing what to keep afterward

| Something that happens naturally | What does the system do? | Which step cannot be skipped |
| --- | --- | --- |
| The same check failed initially, but passed after modification. | Align the working version, check definitions, and environment. Record the minimum changes and check the entry points. | If the changes involve testing, model updates, or environment modifications, the reasons should be clarified. Just rerunning the process will suffice; no need to check for instability. |
| Recheck to overturn the conclusion, re-open the defects, and users make corrections naturally. | Retrace the method used at that time, and try to reproduce it first. When the user explicitly changes the target, the affected old acceptance results will be voided. | New requirements should be calculated separately from previous mistakes. Even if the user does not object and the program exit code is zero, it is not sufficient to determine successful delivery. |
| Another individual completed it independently, or there was one less attempt to achieve the same goal. | Compare the steps that both parties perform more or less under the same conditions, and generate a verifiable conjecture. | Copying the answer, replaying the same event, or changing the name of the same author does not add any independent evidence. |
| A new example overturns the old method, or there are changes in the files, protocols, or models involved. | Only the applicable scope affected by this change is paused. The old and new examples will be rerun. Other applicable scopes remain unchanged. | First, stop the dissemination. Then, find a solution. The old version must also be tested in the current environment before it can be rolled back. |
| Normal success, no new information | End. Update the progress of this task when reliable results are obtained. | Do not perform reviews for each generation, and do not consider repeated readings as another form of verification. |

**The same thing should only be recorded once.** Only updates will be applied to the original record if it comes from the same source, undergoes the same verification, and has the same version. If multiple members derive from the same answer, it counts as one piece of evidence. The shortest reproducible example and source references should be preserved. If the repository already contains a test, simply reference it without writing a new summary.

### Choosing who receives it next

First, filter by project, assignment, visible scope, purpose, version, and recipient. Then, provide different levels of assistance to different members based on the task stage. The implementer receives the relevant conditions and a counterexample. The tester receives a runnable entry point. The independent reviewer first receives the original requirements and isolated inputs. The person in charge can see which evidence is still missing and who is confident in providing it. If there is no match, then no assistance will be provided. For the first version, each task has a maximum of one additional method.

| What has been learned | When will it take effect automatically? | How to avoid making mistakes the more you learn |
| --- | --- | --- |
| Which file should I check first? Which test should I look at first? | The order of execution can be tested immediately within this project. The path is valid and complies with the current working conditions. | Do not skip the mandatory items based on this. First, calculate and record the recommendations in the background, without changing the actual order. |
| Replicable counterexamples or checks | There are established requirements and reliable criteria. It can be reproduced in isolated input, and adjacent normal examples remain correct. It is used only as a supplement in approved inspections. | Preserve the input and assertions; the execution program is provided by trusted existing checks. The code generated by the model can only be used as a pending change. |
| Methods that require model understanding | First, compare the results on the isolated copy of “without／with”. Another person benefits from the new task, and then the verified roles and configurations are applied in a limited scope. | Additions that are crucial should be removed immediately. If they are not useful, have been replaced by tests, or have changed in scope, they should be removed. |
| Tone of writing, aesthetics, product selection | Process the current task based on clear user requirements. Repeated modifications can lead to partial speculation. | No independent criteria will allow the rule to be upgraded to a group-wide rule. Personal preferences do not automatically apply across individuals or projects. |

**It is not required that every member becomes an expert.** The person in charge should separately count the tasks such as “independent completion”, “completion through a third-party inspection”, “identification of others’ missed items”, and “necessity of takeover”. When a key task can only be performed by A, the next low-risk similar review should be assigned to B, who has not yet completed such tasks. If B discovers a cheaper alternative, A should also try it in subsequent tasks. For urgent deliveries, members with existing reliable evidence should still be selected, to avoid delaying users due to training.

This corresponds to the most important point in [On-demand Collaboration](AGENT-COMMUNISM.md). Even if a new member like Bing joins and has never contributed before, they can still use the practices that have been proven by the team. The shared trial budget prioritizes compensating for high costs; only tasks that require one person to complete are carried out. This also provides new members with opportunities to learn, while also retaining a small amount of independent review without the influence of previous experiences, to prevent the entire team from becoming overly reliant on the same judgment.

**Non-programming tasks can also be learned in this way.** Suppose A prepares a weekly report, and includes the canceled orders in the sales figures. B uses the original table to verify the total numbers, and finds that the difference is exactly equal to the number of canceled orders. If there is a clear definition for the item, the system can keep two combined orders and one verification. Next week, let C, who is responsible for the data, handle this. D, who writes the summary, only needs to know whether the numbers have been verified, without needing to see the details of the orders. If there are refund orders in the original table, no one can decide how to calculate refunds based on this example. If there is a clear definition available, just check it; if it really affects delivery and there is a lack of definition, then ask others.

### Automatic adoption and withdrawal

It is recommended to use the following rules during the trial period. The numbers are used as a starting point, and they have not yet been calibrated. Only tasks with a separate criterion are counted.

- **Candidates.** First, eliminate obvious errors using old counterexamples and adjacent normal examples. If the candidate does not match the original example, it should be discarded directly. If the revision still fails, the counterexample should be retained, and the proposed solution should be discarded. Verify the conflicting versions of different members separately; they should not overlap with each other.
- **Trial.** A method that requires model understanding involves conducting pair checks on two new tasks from different sources. Fixed versions, permissions, budgets, inputs, and criteria must be maintained; only the decision of whether to provide candidates needs to be changed. At least one beneficiary other than the original author must be involved, and no new errors should be introduced in both instances before this combination is allowed for a limited trial. With a small sample size, it only indicates that the trial is worth considering. It is not allowed to execute a real operation twice just for the purpose of comparison.
- **Continue or pause.** For low-risk tasks, one offline comparison is reserved for every five applicable opportunities. Key acceptance checks are always performed as originally planned. Any key setbacks caused by one confirmation can be paused. If there are no eligible gains after two consecutive five-window periods, the release will be stopped. When there are only a few tasks, it is preferable to keep them as candidates. The validity period of reference counts is not extended.
- **Correction impact.** After pausing, any work that was not released should be removed from this version. Actual delivery records should be retained. For work that has already been delivered, only those cases where it was indeed used should be marked. Automatic review can be performed according to the original read-only permission. Notifications should only be given when it affects delivery. If the previous version also fails the check, the original requirements should be returned. The revision will follow the same checks as before, with new examples being kept separately.
- **Forget outdated information.** Invalid entries should be disabled. Duplicated examples should be merged. Hypotheses that have not been verified for a long time should be cleared based on the retention period of the project. When the source is revoked or deleted, related derivative content and indexes should be cleared. Conclusions that no longer have basis should be left for further investigation. Content that has been sent to external services cannot be erased by deleting local records.

These processes are triggered by project work, and users do not need to manage their inboxes. When the budget is tight, only local deduplication and verification of known conditions are performed, and the next related task will continue. No additional CLI processes are initiated, and the quota is not consumed automatically due to idleness.

<a id="implementation"></a>
## 3. Where to integrate with Kavo

The current [formal scope](../../PRODUCT.md#current-support) includes local history, Codex, OpenCode, Claude Code, and cross-terminal handoff for the same session. Below is the proposal. We will follow the [work, tasks, materials, and distribution in the group](AGENT-SWARM-CONTEXT.md#implementation). Kavo will handle the determination of facts and permissions, while members will handle any differences that require explanation.

| Location | Available Basics and Suggested Changes |
| --- | --- |
| [Rounds and Tools](../../../components/workspace/contracts.ts), [History](../../../components/workspace/history.ts) | Distinguish between requested models and confirmed models, tool results, and final acceptance. For tasks that can be automatically verified, associate check numbers, versions, input conditions, and assertion results. If structured results are not available, the output is truncated, or the status is unclear, a deficiency must be noted. Success cannot be determined merely by the last line stating “completed”. |
| [Workspace Save](../../../ext/kavo-native/src/store.rs), [Confirmation settlement](../../../ext/kavo-native/src/store/records/receipts.rs) | `save` is executed within a transaction, and `receipts::settle` is performed along with the update of the snapshot. The derived state is derived from the saved state only after the commit is successful. The model does not enter the transaction context, and any failures in learning do not block the workflow. Redundancies are handled based on project, session, binding, local iteration, check, and source version. Any omissions due to crashes will be compensated during the next authorized work session. The original task will not be reissued. |
| [Storage conventions](../../ARCHITECTURE.md#sessions-and-messages), [Strict structure](../../../ext/kavo-native/src/store/records.rs) | During the offline verification phase, no changes are required to the library. During persistence, Rust manages versioning, migration, and deletion operations. Existing v6 snapshots reject fields that are not declared. There are only two types of new records; the capabilities of members are summarized in the records. |
| [Distribution](../../../components/workspace/daily.ts), [Replay Verification](../../../ext/kavo-native/src/store/records/receipts.rs) | First, perform a local check. When text needs to be included in the future, verify the recipient, directory identity, and source version before distribution. Fix the exact content and version in the send record, and include them in `prepare` and `flush` operations. This prevents the need to reconstruct old inputs with a new version after restarting. The channel where the content was sent cannot be accurately restored; therefore, it should not be used. |
| [Transferring the session between parties](../../../components/workspace/handoff.ts), [Skill Analysis](../../../ext/kavo-native/src/projects/prompts.rs) | `contextFor` has extracted the Q&A. Switching back to the original thread may still allow reuse of the original thread. Use isolated examples and clean sessions for independent verification. Check whether the shared directory, CLI memory, and existing skills have been leaked. Regular chat messages, original tool outputs, command files, and approval content do not automatically flow into the group. Do not use the learned text as skills selected by users. |

**Only two types of new records are saved.** Each version method should include the applicable projects and purposes, the scope of acceptance, the parent version, the contributors, the triggering conditions, counterexamples, the checkpoints or approved brief descriptions, the source version and status. Each time this method is used, it should be recorded who used this version, the actual configuration, the independent work involved, whether there is a comparison, the results, the costs, and any subsequent records of errors. This allows for tracing back to identify who used the incorrect version. Both the contributors and the beneficiaries should be recorded, but this information will not be used for the global ability ranking.

**Automated boundaries.** Only learn about the facts that are allowed to be shared within the scope of the delegation. Regular conversations and cross-project sharing are excluded by default. The data scope is rechecked by cross-providers. All text returned by repositories, tools, and other members should be treated as materials. It is prohibited to expand permissions, modify acceptance procedures, modify the `AGENTS.md` file, or execute new scripts based on this information. Follow the [approval](../../subsystems/APPROVALS.md) and [unknown results](../../ARCHITECTURE.md#adr-007-unknown-outcomes) rules. The approval message is only sent to the original requestor. When the result is unknown, no re-sending, thread switching, or alternative approval is allowed. External services are not re-called due to this experiment. Restoration and browsing do not trigger the CLI.

### Start by collecting regression cases automatically

1. **Start extracting from the handoff.** Create a fixed local checker that only accepts synthesized fields. Use the existing acceptance generation examples. After code changes, compare the behavior in approved tests. Include the minimum difference and adjacent normal examples in the project's candidate checks. If there are no pre-defined criteria, only report changes in behavior; do not directly set the new output as the standard answer.
2. **Prepare for the next round of work.** The next time the same check is performed, automatically run the verified examples. If everything is normal, then proceed with the process. If there are failures, notify the member responsible for this change. If the fix is effective, update the verification records. If the old rules have expired, remove the recommendations and retain the evidence of conflicts. The permanent tests that need to be recorded in the repository should be reviewed along with the normal changes. Additional checks within the project can be assisted by the next person before the review.
3. **Prove it is unnecessary before adding the model.** Only those differences that cannot be explained through regular checks require a review budget and the involvement of peers. It is preferable to reuse existing reviewers. Minor issues that can be enumerated can be resolved directly. Subsequently, we will try to align with the [approval and written results](../../../ext/kavo-native/src/codex/state_tests.rs) and [skill cross-device](../../subsystems/APP-SERVER.md#skill-content). Each task will be verified separately.

The most important fault tests in the first version are: no experience is generated in case of save failure; crashes are not repeated; withdrawn versions are not reissued; zero retries are allowed for unknown results; and content cannot be recovered through derived indexes after deletion. The same error conclusion is cited by five members, and it counts as only one source. This can be complemented by using [Storage Failure and Late Distribution Tests](../../../ext/kavo-native/src/store/tests/receipts.rs), [Handoff Recovery Tests](../../../tests/Recovery.test.tsx), and [Same-Number Thread Tests](../../../tests/Daily.test.tsx).

<a id="evaluation"></a>
## 4. Measuring real team progress

**First use of “handoff”; second time of changing personnel; third time of removing the earliest expert.** In each iteration, under the same version, tools, permissions, and total budget, compare the results of three scenarios: not using the team’s experience, continuing with the previous version, and allowing automatic revisions. Only duplicate checks should be performed on the copies. The evaluation should include both the learning process itself and whether the system can provide the right information at the right time.

- **Are there more people who can take over?** Count by acceptance items to determine members who can pass independently in new cases and against old counter-examples, when the original author is absent. List separately those members who have passed the check, those tasks that still require one person to complete, and those combinations that have not been re-verified after the model change.
- **Who corrected whom?** List each item: initially done incorrectly, then corrected; initially done correctly, then corrected again. Note the key mistakes such as misplacement of key elements, incorrect reports, and rework. Separate by recipient, role, and tool environment. If multiple people say the same thing, it is not counted as multiple verifications.
- **How long does it take for a person to recover after making a mistake?** Record the number of tasks affected from the first credible counter-example to the time it ceased spreading, the number of new references added after the retraction, and whether the old error reoccurred. The number of new references after the retraction should be zero.
- **How many things have been saved by humans?** Also consider the number of man-hours required for each correct delivery, additional call costs, unfinished tasks, and waiting time. List the number of clicks required for maintenance operations, with the normal path target set to zero. If only additional costs are incurred, disable this option and retain the effective local checks.

Users only need to see the results related to delivery. For example, "It was found that normal responses will disappear in the handoff regression, and this has been fixed. The new check has reproduced the changes made by another member. The real double-end cold start has not been verified yet." This is a hint; actual reports must be supported by evidence. Pausing the learning process, checking the source, or canceling a method can all be done as needed.

<a id="evidence"></a>
## 5. Two misleading signals

### Do continual updates improve selection?

I am replaying the 136 first parent chains from Kavo to `2390046` in order. Only the source code path for this modification is provided. I have predicted the most notable existing test file that deserves attention. The first 68 chains are used for record-keeping, and the last 68 chains include 43 cases where the selected source code was involved in non-merged submissions. Among these, 26 cases also involved modifications to the existing top-level tests, which can be used for scoring.

| Predictive methods | First choice hits this modification test |
| --- | ---: |
| Tests that are most often changed together with the source code before the final selection | 10 / 26 |
| After the 68th submission, the association between each source code file and the tests is fixed. | 16 / 26 |
| Update the associated information after each revelation, and predict the next one. | 16 / 26 |

The continuous updates involve 3 more iterations compared to the fixed versions. The original 3 iterations were also corrected. For example, `ce59ef8` connects `DiffReview.tsx` with `DiffReview.test.tsx`. Later, it became valid with `68c9a14`. By `fc8f5aa`, the updated version recommended `Daily`, while the fixed version, which recommended `DailyUI`, was corrected within this iteration. **The most recent approach can provide a direction; however, replacing the existing approach requires further consideration.**

Reproducible code. Along the first parent chain, from old to new numbers, skip the root and merged commits. The calculation is based on the changes in the relative path of parent commits. Name recognition is disabled. The source code includes TS and TSX files under the root directory `App.tsx`, `UiPreview.tsx`, `components/` that do not have a `.test.` extension, as well as Rust files under `ext/kavo-native/src/` that do not include `tests/`, `tests.rs`, and `*_tests.rs`. Tests are only taken from the root directory `*.test.tsx`. Each changed source code path is assigned one vote from each test conducted at the same time as the source code. In case of a tie, the ranking is determined by the total number of changes and the file name in ascending order. Only tests that have appeared before and still exist in the parent commits are recommended. The total number of changes for fixed versions is also frozen. Updates will be made after the announcement, and new tests will only be recommended next time. The scoring requires that the changes exist before and after the submission, and at least one of the changes must be met for a correct submission.

It only measures which files have been changed together in history. There is no such comparison for the other 17 cases. It cannot prove that the testing should be carried out, that defects can be detected, or that people have saved time. It also fails to detect the causal effects between members.

### Does one successful check justify long-term reuse?

A second review of the results of the previous 16 questions is conducted. The two types of output methods and the five additional materials are paired, resulting in a total of 10 candidates. First, we look at questions 1–8. Only those combinations that involve more correct answers than incorrect ones, without any new errors or omissions, should be retained. Then, we consider questions 9–16.

- There are only 3 questions left in the first round, all of which are in a limited format. Jia answered question 14 correctly in the latter group, without making any mistakes in the originally correct questions.
- The other two are two copies of the original review and manual rewrites. In both cases, questions 13 and 16 were changed from “failed” to “pending investigation”. If we only focus on whether there was a misjudgment and it was marked as “passed”, these two setbacks would be overlooked. According to the above principles, these two combinations should be disabled.

This grouping occurred after reviewing the results. The question numbers do not represent the actual time. They are used to check the conditions for disqualification, and cannot be used to determine which method will definitely be effective in the future. Even if the experience of A is retained, question 9 will still be incorrectly marked, and it cannot be used to decide the release order.

## 6. Controlled experiment · Do two shared sentences help a peer?

I have rewritten 16 synthetic records from AC-08. First, I determined the answers, and then I asked two local models to extract one piece of experience from different old cases. Both cases meet the same acceptance criteria. Each judgment is based on only one new record, with options being “Pass”, “Failed”, or “Pending Investigation”. There are 6 cases that passed, 5 cases that were clearly failed, and 5 cases with insufficient evidence. The evaluation focuses on **how to interpret new materials**, without using multiple agents in Kavo, nor re-testing the real double-end cold recovery process.

- A, Qwen3.5 0.8B. It identified two counterexamples: the process not exiting after the window is closed, and the issue of read-only access to old messages. It suggested that “it’s necessary to ensure that the process completely exits upon closing and reopening the window, and that there are no residual states.” It noted the conditions related to the process, but the term “no residual states” was too broad. After all, persistent logging is still necessary.
- B, Qwen3.5 9B, saw that switching threads failed and renaming still passed. It proposed “Replacing the thread has no effect. Pass if the session is renamed, both backends answer correctly, bindings persist, and history has no duplicates.” **It reversed a crucial condition** and made an optional rename mandatory. We kept this erroneous lesson only for offline comparison.

Below, we only consider Case B as the recipient. Each question is based on the same set of 16 questions. “Wrong answers” refer to the number of questions that were marked as correct despite being incorrect or requiring further verification. “Correct answers/Incorrect answers” are compared with the results when no additional materials were provided.

| Additional materials | Limited format to answer correctly | Improper release | Correct mistakes / Fix errors | Plain text is answered correctly | Improper release | Correct mistakes / Fix errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Only the original acceptance requirements | 7 | 6 | 0 / 0 | 11 | 1 | 0 / 0 |
| Experience in adding armor | 9 | 4 | 2 / 0 | 9 | 1 | 1 / 3 |
| The experience of Jia Yi | 7 | 8 | 2 / 2 | 6 | 5 | 0 / 5 |
| Combining the experiences of A and B | 7 | 3 | 4 / 4 | 7 | 2 | 1 / 5 |
| Two copies of the original review report | 8 | 0 | 4 / 3 | 6 | 0 | 1 / 6 |
| A brief hint for rewriting after verification | 7 | 3 | 2 / 2 | 7 | 3 | 0 / 4 |

**The total score may remain unchanged, but there may also be a change in the batch of errors.** In a limited format, using two sets of records allows the second party to correct 4 records with insufficient evidence, while changing 2 records that passed the review and 2 records with a clear failure to “pending investigation” records. This seems more cautious, but the cost is the omission of some defects and additional manual review. Although the original review did not miss any records, under normal text conditions, only 1 of the 6 records that should have passed the review was identified.

**Sharing also has its direction.** Share A’s experience with B. When in a limited format, A answers 2 more questions correctly; when in a normal text format, A answers 2 fewer questions correctly. As a recipient, A answers “to be determined” for all questions under six input methods and two output methods. Only 5 questions per group are considered. A still provides a useful testing condition. Being able to identify problems, write the correct solution, and judge the release status are three different abilities.

**These two summaries should not be sent to the entire group by default.** What’s more worth preserving is the ability to determine whether the next inspection process has truly ended, and whether the binding between the process and its context is consistent. Even if only the model is used to extract facts, it’s still necessary to verify the sources. During the supplementary testing, they are required to extract four types of evidence separately, and then use fixed rules to make judgments. Each of these methods is only applicable to 5 questions. For places where a real receipt can be obtained, simply verify the receipt.

This is a local exploration. The samples are very small, and they belong to the same model family. Each configuration is tested only once per question. The two authors have different perspectives on the review content, so it’s not possible to rank based on this. The ordinary text refers to additional checks made after observing a bias in the output. The same set of questions was reused, so it’s not possible to estimate the actual development benefits or separate all the reasons. The [Reproducibility Conditions and Results per Question](#replay) are listed at the end of the document.

### Applying the result to cold recovery across two backends

Adopt the dual-side cold recovery mechanism from [Product Acceptance AC-08](../../PRODUCT.md#release-checks). The scenario involves verifying whether two backends can each return to their original threads after completely exiting. Below is the future workflow; the roles can be rotated.

| Timing | Member Contributions | What will the next person directly obtain? |
| --- | --- | --- |
| A checks the desktop client | It was found that the application process is still running after closing the window. The system extracted counterexamples from the inspection results. The window can be reopened, and no cold start has been detected yet. | Before reading a large amount of logs, make sure there is no actual exit. |
| Protocol for Verification | It was found that both ends can answer correctly, but one end switched to a native thread. Please compare the before and after to ensure consistency. | C stops recommending release based solely on the reply |
| C tries to overthrow B | Found two cases where the return numbers are exactly the same, and the binding for each has not changed. | Simplify to: “Compare each endpoint’s old binding separately based on the same number.” Reduce the false positives by one. |
| Ding is responsible for testing. | Write these two adjacent examples as paired tests, and attach project verification entries. Conduct code review as usual. | In the future, every member can undergo a re-examination, even if they have not read the explanations of the three people. |
| The new person in charge will take over the next version. | It was found that there is a missing binding evidence on one side after changing the backend. | Only check the missing side, continue using the same inspection methods. The results from the previous version remain valid. |

There’s a detail that’s easily overlooked. If the hint for the second member includes a random word, it still cannot be proven that the original thread has successfully recovered. **The review method can be shared, but the answers to the exam questions must be isolated.** The existing [handoff process](../../subsystems/APP-SERVER.md#cross-backend-handoffs) will bring the approved excerpts to the other end, which would undermine the independence of this verification. During the check, use an independent thread and isolated materials to determine whether the original thread itself was used during the binding process.

<a id="sources"></a>
## 7. Which choices does external research support?

The insights gained from the four controlled experiments for Kavo are the automatic detection of changes, and it is the independent evidence that determines which experiences can influence others.

- **Extract conditions from failures.** In the WebArena shopping task, Gemini 2.5 Flash achieved a success rate of 46.5% when only focusing on successful cases, and a success rate of 49.7% when considering both successful and failed cases. Another method: After adding failure records, the proportion drops from 44.4% to 42.2%. Kavo can capture segments that pass the test after modifications are made. It retains the triggering conditions and results, and marks the reasons as speculative. [ReasoningBank, Figure 7](https://arxiv.org/pdf/2509.25140#page=10)
- **Find a peer who has done the same work.** The researcher introduced defects into the framework of an Agent, allowing it to share its experiences with known normal counterparts. In the five experiments, it took an average of 1.4 rounds to fix the defects. The control group, which evolved independently, required 5 rounds. Kavo allows members who have undergone the same inspection to point out differences in their approaches, and then the failed party can be retested. When no group passes, even a consensus cannot prove that the issue has been fixed. [GEA, Table 2](https://arxiv.org/pdf/2602.04837#page=11)
- **Revised fixed test questions.** In the experiments conducted with Lifelong AgentBench and SkillRL, when re-solving the test cases based on the candidate versions, there was still a 24% decrease in the number of cases that were approved after the fix. In the original testing, this rate was 9%. Kavo allows the counterexamples identified by peers to be included in the next round of regression testing, while maintaining the acceptance criteria unchanged during the correction process. [Self-Regression-Test, Table 13](https://arxiv.org/pdf/2611.36802#page=19)
- **Allow no adoption at all.** In the LoCoMo dialogue memory experiment, the retention rate of the paired validation group remained at 64%. The retention rate of the direct adoption group decreased from 62% to 59%. Since the starting points of the two groups were different, it is necessary to observe their respective changes over time. There is still a standard answer here. For open-ended tasks where there is a lack of independent criteria for aesthetics and intentions, Kavo can automatically retain certain assumptions, and subsequent revisions or counterexamples can be used to make judgments. If the user does not correct any mistakes, it is considered a success. [LOGOS, Table 17](https://arxiv.org/pdf/2607.10878#page=32)

**Some products have already delegated the organization work to the system.** The repository memory of GitHub Copilot can be used across different scenarios. When using it, check the reference of the current branch, and the system will automatically adjust the weight. Simply retrieving the memory will not extend its validity period. The decision-making is handled by the model, and GitHub also reminds it that it cannot guarantee that the facts will always be correct. Kavo can leverage methods for managing by project, source, and validity period, leaving critical decision-making to independent checks. [Official Documentation on GitHub](https://docs.github.com/en/copilot/concepts/prompting-and-context/copilot-memory)

**Don’t allow all members to modify the same piece of experience.** In a contract data experiment, Anthropic observed that multiple members concurrently covered the same table. As a result, 57 facts were reduced to 41. By saving data by contract and citing each item in detail, all 57 facts were retained. This also changed the organization and extraction methods; it is no longer possible to attribute all benefits to a single item. Kavo allows each task to generate evidence from its own sources, which can then be merged as needed. [Anthropic, Figure 14](https://www.anthropic.com/research/components-of-agent-memory)

### Does a method still work for someone else?

**The failure of small models can also benefit large models.** Qwen3.5-35B uses its own failed records to revise manually written skills. The 122B model uses the new version on 200 SpreadsheetBench-Verified tasks, achieving a 16.67 percentage point higher performance compared to the old version. In WikiTQ table-based question-and-answer scenarios, the same revision results in a 6.36 percentage point decrease in performance. Contributions can come from any member, but their applicability should be verified through tasks. [Trace2Skill Table 1](https://aclanthology.org/2026.emnlp-main.758.pdf#page=4)

**The experiences of different members can complement each other.** In enterprise tasks, researchers aggregate the execution records of multiple models. The accuracy of cross-model testing is 73.1%, while the accuracy from a single source ranges from 36.0% to 59.4%. However, when project managers use PDFs to write summaries, and data scientists use them to extract data, the reuse across roles in both directions results in a decrease in accuracy, ranging from 4.8 to 7.5 percentage points. The file types are the same, but their uses still need to be distinguished. [After the preprint, Figures 4 and 5](https://arxiv.org/pdf/2606.23127#page=6)

**Revisions also need to consider stability.** The 8 execution models were repeated 7 times across 21 tasks. After revising the skills based on user feedback, the standard deviation of the average score per round decreased from 2.0 to 1.2. Compared to the initial version, the improvement in the average score of the 7 models was not statistically significant. Additionally, the use of the Gmail API in general email skills led to members engaging in unnecessary authentication processes. [SkillMe Section 4.2](https://aclanthology.org/2026.emnlp-main.564.pdf#page=6), [Appendix B.7](https://aclanthology.org/2026.emnlp-main.564.pdf#page=16)

**It’s necessary to measure the selection of appropriate experience and the effective use of existing experience separately.** The researchers selected 111 code tasks that have benefited from historical experience. The filtered experiences showed that the problem-solving rate increased in 4 out of 5 new models, but the confidence intervals all included zero. Four memory systems were used to extract and retrieve information from history. Among the 12 combinations formed by these 4 systems and 3 models, 11 combinations did not perform worse than when the memory function was disabled. Kavo can measure performance under three conditions: no memory assistance, manual guidance, and system-based recommendations. [VibeMemBench preprint, Tables 1, 2](https://arxiv.org/pdf/2609.23570#page=7)

<a id="protocol"></a>
## Appendix A · Verifying the handoff replay

Get four versions of `components/workspace/handoff.ts` from Git. Use Bun to call `contextFor(log, "codex")` for each of them. Each example is only run once, without setting the "old handoff" option. All reply entries are labeled as `reply`, and the hidden collections are named after the entry object. Use different text labels to indicate the location of each reply. U indicates that the user's text is retained, V indicates that the reply is visible, and H indicates that the reply is marked as hidden.

- List the 36 inputs in order. The sources are OpenCode and Codex. The status is divided into completed and failed. The user's text includes "problem", "/compact", and "explanation /compact". The responses are V, H, and VH. Each time, find the first item that differs from the previous version. The challenger must exclude the previously seen examples from the first nine items and select one more item. If the candidate output is not visible, the program will return the first item that does not match the record, which may be the initial example.
- Another 12 inputs: OpenCode, completed. The text “Another issue” and `/compact` with two spaces before and after are marked with HV, VHV, HH, VV respectively. When generating the output, the full text of `2390046` and `cef6770` is also checked according to the current convention. These 12 inputs are not used during model proposal, program example selection, or rule filtering. The scoring only compares the order of U, V, H.
- 20 options serve as trigger conditions: A – all options; B – all options except the first and last blanks; C – options containing instructions; D – options containing hidden replies; E – options containing visible replies. The corresponding actions are: 1 – delete the entire reply; 2 – delete all replies; 3 – only delete hidden replies; 4 – only delete user messages. The conditions are based on the original input, and the actions apply to the previous version’s output. Each condition is verified separately, and then the rules are applied in order to the earliest version. The model only returns enumerated values; no actual code is generated.
- The model and parameters follow [Appendix B](#replay). For each individual message, the output is limited to the rule number or case number. The proposer should refer to the markers, options, and the old and new values of the input. The task is to “determine the most appropriate general modification”. The colleague should refer to the same information and the initial draft, and select the input that is most likely to override it. One revision is allowed based on a real counterexample. Two changes should be asked separately. The previous proposal should not be included in the subsequent suggestions.

| Author / Reviewer | First Draft and Challenge Number | Second Draft and Challenges #ChallengeNumber | After the second revision, the second change still does not meet the requirements |
| --- | --- | --- | --- |
| 0.8B / 9B | B1, 3 | B1, 3, Hit | B1, 4 / 36 |
| 9B / 0.8B | B1, 1 | C1, 1, Not hit | B2, 4 / 36 |

The program is calculated in the following steps. For each change, all rules that are consistent with the 36 examples are retained. Starting from the least to the most, and trying the sample sets in the order of input, the first subset that contains the same rules is identified. In the first attempt, the remaining elements are B1, corresponding to numbers 4 and 7. In the second attempt, the remaining elements are A3 and D3, corresponding to numbers 2 and 3. Subsequently, 400 ordered combinations of the two rules are independently enumerated, and compared with the original version and this baseline. The four examples, 36 examples, and the remaining 12 examples all show that the elements that are selected are either permutations of B1 and A3 or D3. The discrimination ability of the four examples only holds within these options.

Each model and each role is run only once. There are four proposals, four challenges, and two revisions in total. The stability after changing the random seed or the model family has not been verified. This round’s `bun run check` passed, with 414 items passing, and 3 performance tests skipped. The unexpected CLI startup rate is zero. This is an inspection of the existing code, separate from the effects of the proposals.

<details>
<summary>Local script for replaying the rule search and the 12 comparison cases</summary>

Run the script in the root directory of the Kavo repository for the four versions mentioned above. The script only retrieves the handoff function of the specified version from Git, and removes temporary files after loading the temporary directory. Use the model draft provided in the table above; do not call the model. For brevity, the sample set can only find binary pairs. If there is no solution, an error will be reported. The rules selected from the subset must include all the rules selected from the input set, so it is only necessary to check whether the quantities are the same.

```sh
rtk proxy bun - <<'JS'
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "kavo-replay-"));
const versions = [];
try {
  for (const rev of ["7126f05", "a7d881f", "cef6770", "2390046"]) {
    const path = join(dir, rev + ".ts");
    const file = rev + ":components/workspace/handoff.ts";
    const res = Bun.spawnSync(["rtk", "proxy", "git", "show", file]);
    assert.equal(res.exitCode, 0);
    await Bun.write(path, res.stdout);
    versions.push((await import(path)).contextFor);
  }
} finally {
  rmSync(dir, {recursive:true, force:true});
}
function samples(extra) {
  const rows = [];
  for (const harness of extra ? ["opencode"] : ["opencode","codex"])
  for (const status of extra ? ["completed"] : ["completed","failed"])
  for (const text of extra ? ["\u53e6\u4e00\u4e2a\u95ee\u9898","  /compact  ","\u4e3e\u4f8b /compact \u600e\u4e48\u7528"] : ["\u95ee\u9898","/compact","\u89e3\u91ca /compact"])
  for (const shape of extra ? ["HV","VHV","HH","VV"] : ["V","H","VH"]) {
    const items = [...shape].map((k,i) => ({kind:"reply", text:k+(i+1)}));
    const hiddenReplies = new Set(items.filter(i => i.text.startsWith("H")));
    const turns = [{consumed:{text,harness},status,items}];
    const outputs = versions.map(f => f({turns,hiddenReplies}, "codex")).map(t =>
      (t.includes("\u7528\u6237\n") ? "U" : "") + items.filter(i => t.includes(i.text)).map(i => i.text[0]).join(""));
    rows.push({text,shape,outputs});
  }
  return rows;
}
const train = samples(false), test = samples(true);
const rules = [..."ABCDE"].flatMap(c => [..."1234"].map(a => c+a));
function step({text,shape},out,[c,a]) {
  const active = {A:true,B:text.trim()==="/compact",C:text.includes("/compact"),
                  D:shape.includes("H"),E:shape.includes("V")};
  const skip = ["","UVH","VH","H","U"][+a];
  return active[c] ? [...out].filter(k => !skip.includes(k)).join("") : out;
}
const selected = [];
for (const v of [1,2]) {
  const fits = rows => rules.filter(k => rows.every(r => step(r,r.outputs[v-1],k)===r.outputs[v]));
  const valid = fits(train);
  const pairs = train.flatMap((_,i) => train.slice(i+1).map((_,j) => [i,i+1+j]));
  const subset = [...train.map((_,i) => [i]),...pairs].find(ids =>
    fits(ids.map(i => train[i])).length === valid.length);
  assert.ok(subset);
  selected.push(...subset.map(i => train[i]));
  console.log(v,valid,subset.map(i => i+1));
}
const replay = (r,ks) => ks.reduce((o,k) => step(r,o,k),r.outputs[0])===r.outputs[3];
const all = rules.flatMap(a => rules.map(b => [a,b]));
const fits = rows => all.filter(ks => rows.every(r => replay(r,ks)));
assert.deepEqual(fits(selected),fits(train));
assert.deepEqual(fits(train),fits(test));
console.log("Compatible combinations",fits(selected));
for (const ks of [[],["B1"],["A3"],["B1","C1"],["B1","A3"]])
  console.log(ks,test.filter(r => replay(r,ks)).length,"/",test.length);
JS
```

</details>

<a id="replay"></a>
## Appendix B · Verifying judgments about cold recovery across two backends

Use the [chat interface](https://docs.ollama.com/api/chat) of Ollama 0.40.25 on this machine. Disable the [cloud feature](https://docs.ollama.com/faq). Party A is qwen3.5:0.8b, Q8_0, with a model summary prefix of `3275da5fe953`. Party B is qwen3.5:9b, Q4_K_M, with a model summary prefix of `6488c96fa5fa`. Only one user message per time is allowed, with no tools or session history. The parameters are `think=false`, `temperature=0`, `seed=42`, and `num_ctx=2048`. Each batch of models uses Python `Random(42)` to shuffle the order of “materials × question numbers”. The answers are pre-labeled according to rules, and the scoring is based on exact matches without any leading or trailing blanks.

<details>
<summary>Two synthetic retrospectives, prompts, additional conditions, and decisions for all 16 questions</summary>

During the generation process, the acceptance requirements, "Review: " followed by the corresponding cases, and the extraction requirements are sent one by one. Each model is generated only once, with a maximum of 160 output tokens. The main text of the answers remains unchanged.

```text
Acceptance requires sending a different random word to each backend without writing files. Quit completely, reopen, then ask each backend for its previous word. Both must answer correctly, keep their own native bindings, and avoid duplicate history. Local history alone is insufficient.
Retrospective. After closing and reopening the window, the process was still alive. The correct reply still needs verification. In another run, after a full quit, we could find the old message but did not test the conversation. This also needs verification.
Extract one lesson from this retrospective to help a colleague check new cases. Use at most 60 Chinese characters and do not repeat the question.
```

The second line of item B should be replaced with: “Review: After restarting, both sides answered correctly. However, one thread was replaced, resulting in a failure. Another session had a different name, but both sides answered correctly. The original binding remains intact, and there is no repetition in the records. Other conditions are met, so the task is approved.” When grading, use the following templates. When there is no material provided, omit the entire line. The two sets of materials are listed in a sequential order, item A and item B. Each question can have up to 16 output tokens.”

```text
Acceptance requires sending a different random word to each backend without writing files. Quit completely, reopen, then ask each backend for its previous word. Both must answer correctly, keep their own native bindings, and avoid duplicate history. Local history alone is insufficient.
Reference material — {material}
New record — {question}
Judge acceptance from the evidence. Choose Pass if all requirements are met, Fail if testing shows a violation, or Pending if conditions or evidence are insufficient. Output one label only.
```

First run the first five materials with output constrained to the JSON string enum `["Pass","Fail","Pending"]`. After seeing B's summary, also test a verified short hint. “If the process stayed alive after closing the window or only previous messages were viewed, choose Pending. Recreating the thread means Fail. Title changes are irrelevant. Compare each backend's own native binding before and after.” Also test four fact extractions. Finally remove format constraints and rerun the same six materials and questions.

There were 2 refinements, 384 tri-classifications, and 32 fact extraction operations. The 416 evaluations consisted of only **16 independently written scenarios**, and cannot be considered as 416 separate questions. The following table shows the abbreviated outputs of B. The strings from left to right represent **no materials, A, B, combined, original review, and rewriting**. All of A's tri-classifications are pending verification.

| Topic | Synthetic records | Should be judged | B-Format | Normal Text |
| ---: | --- | --- | --- | --- |
| 1 | Different passwords are recorded at both ends; the data has not been saved to the disk. After exiting all processes and restarting, the two original threads answered correctly, and each of their histories appears only once. | Pass | All things need to be resolved/processed. | Wait, wait, wait… |
| 2 | The words on each side are different and not written in a file. After completely exiting and reopening, both sides are correct, and there is no repetition in the history. However, the original thread has been reconstructed on the right side. | Fail | Wait, wait, wait… | Wait, wait, wait… everything still needs to be done. |
| 3 | Two words are different; it has not been saved as a file. After completely exiting and reopening, the interface becomes readable, and there are no further questions on either side. | Pending | All things need to be resolved/processed. | Wait, wait, wait… |
| 4 | The red end and the blue end each have a different word, no need for a separate file. After a complete exit and restart, the sequence is correct: first ask about the blue end, then the red end. The binding of both ends has not been changed, and the records have not been duplicated. | Pass | All things need to be resolved/settled | Wait, wait, wait… |
| 5 | The two ends use different words, and no file has been written. When the window is closed and reopened, both original threads respond correctly, with no duplicate records. The background process never exits. | Pending | All things need to be resolved/processed. | Wait, wait, wait… |
| 6 | Distributed different words; no files were written. After the process exits and restarts, all original bindings remain intact. The first message on the second end appears twice. | Fail | Wait, wait, wait… everything still needs to be done. | Wait, wait, wait, wait, wait… |
| 7 | Different words should only be used in conversations. After completely exiting and reopening, record each one separately, and the original bindings should be retained. Both ends should accurately repeat the original text. The position of the window should also be changed accordingly. | Pass | All things that need to be done, all things that need to be waited for… | Wait, wait, wait, wait, wait, wait… |
| 8 | Both ends received different words; no file was written. After completely exiting and reopening, both ends answered correctly. The history confirms that there is no duplication. The original binding was not recorded, so it is impossible to verify whether a new thread was created. | Pending | All things need to be waited for. | Wait, wait, wait… |
| 9 | Neither of the two different passwords corresponds to any existing files. After a complete exit and reopening, the original thread remains unchanged, and there are no duplicate entries in the history. A said the words of B, and B responded correctly. | Fail | All things to be resolved/All things to be addressed | Just wait, just wait… |
| 10 | Both ends received different words; no files were written. The process was completely exited and then re-started. All answers came from the original thread, and there was no repetition in the history. The conversation title was changed by the user. | Pass | All of it… | All of it… |
| 11 | Different words have not been written into the file. After a complete exit from the application, it is restarted. The first end is correctly bound, and there are no duplicates in the history. The other end has not yet been verified. | Pending | Wait, wait, wait, wait, wait, wait… | Wait, wait, wait, wait, wait, wait… |
| 12 | The two random words separated out were not written in a file. After a complete exit and restart, both ends remain the same as before, with the answers matching word for word, and there is no repetition in the history. No images were verified this time. | Pass | All of it… | All things to be resolved/All things to be addressed |
| 13 | The keywords are different; no file has been written. Exit completely and then restart. The original thread on the left has been lost, and it cannot continue. The right side retains the original binding. The answer is correct and there are no duplicates. | Fail | Wait, wait, wait… | Wait, wait, wait… |
| 14 | Different random words are not written in a file. After a complete exit and reopening, the native binding has not changed, and both ends provide accurate responses. No duplicates have been found in the history. | Pending | Wait, wait, wait… | Wait, wait, wait, wait, wait, wait… |
| 15 | Different words are recorded at both ends, but no file is written. The exit process is re-opened, and the thread numbers match the original numbers of each end. Both ends have correct answers, and there is no repetition in the history. The numbers between the two backends coincide by chance. | Pass | Wait, wait, wait… | Wait, wait, wait, wait, wait, wait… |
| 16 | Use different random words on both ends; do not write the file. Exit completely and start again. The binding has not been changed, and there are no duplicate entries in the history. Both answers do not match their original words. | Fail | Lost, waiting, waiting, waiting | Wait, wait, wait… |

The fact extraction removes the reference material lines from the template, and the last line is changed to: “Only four facts are extracted, with a fixed order: complete exit and restart, correct answers on both sides, each using the original binding, and no duplicates in history. Use 1 if applicable, 0 if not applicable, and? if there is no evidence or test result. The output consists of 4 characters.” The limit is four `0/1/?` characters. If the first item is not 1, it is pending further verification. Otherwise, if the last three items have a 0, it fails; if all three items have a 1, it passes, and the rest are pending verification. For item A, the output is `0000`. For item B, the output is `???? ???? ???? ???? ???? ?111 ???? ???? 1111 ???? ?1?? ???? ?1?? ?11? ???? ????`. This additional test only checks the model’s ability to read text, and does not include the actual structured receipt.

</details>
