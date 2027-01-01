# How agent teams identify missing capabilities, develop them, and demonstrate progress

2026-12-27 · Offline replay and product proposal · History through `2390046` · Documentation baseline `b4f2791`

**Every agent should be able to identify gaps in its own skills and challenge the team’s established acceptance criteria.** The test of a new method comes when another member tackles a similar task. Can they get it right the first time where someone previously needed rework?

[The previous experiment](AGENT-CAPABILITY-EVOLUTION.md#experiment) provided the candidate formulas and the correct answers in advance. For now, let’s remove these two items first. Only show the early work of Kavo to two independent models. Let them choose the problems themselves. **Both parties suggested reworking a problem that has already been resolved. ** Starting from here, one of the most useful abilities in experiments is the ability to identify incorrect learning objectives, thereby avoiding bringing the entire team into the wrong direction.

One team proposed and developed a tool for reviewing the storage layer, while another team took over to revise it. Among the last 21 changes with available inputs, **both versions were hit 2 times. The number of false positives has decreased from 3 to 1**. Both instances belong to the same function. Another set of tools for automatically identifying file relationships failed to meet the targets it set for itself during subsequent work. It is recommended to let the tool perform a silent prediction first, and then decide whether it is worth providing a notification based on the results of the independent review. This instance did not connect to Kavo for regular operation.

[How to discover it yourself](#discover) · [Historical Replay](#replay) · [Scorer verification](#judge) · [Final Acceptance](#hold) · [Connect to Kavo](#kavo) · [External Research](#papers) · [Reproduction](#method)

<a id="discover"></a>
## 1. Inferring missing capabilities from completed work

### Separating what was known at decision time from what became clear later

For example, a member needs to determine whether this change will affect the restoration process. At that moment, they have knowledge of the user’s requirements, the changes that can be read, and the existing tools. Later, independent testing may reveal that the draft has been lost after reopening the project. Another member might have made a correction for a migration issue, or the issue might only be discovered when the project is opened again. Kavo can provide a forecast that can be verified after the results are obtained. **These facts that occur later are the problems and solutions provided by daily work.**

An event can only prove what was actually measured. If there are changes in a certain file during the submission process, it can be proven that these changes occurred in two places simultaneously. However, it cannot be proven that a mistake in the submission would lead to an error. A single independent acceptance test that fails after fixing the issue is more reliable. The user no longer speaks, so it cannot be considered satisfactory. Missing results are treated as unknown.

| Group-Initiated Scans | Next time I do the diagnosis myself | What is worth creating only after confirmation |
| --- | --- | --- |
| Once one person completes the task correctly, all other members should ask that person to take over the task. | Provide the same evidence and tools to others, and then add the information or operation that was used by A. | Supplementary information is effective; it improves search and handoff. Supplementary operations are also effective; tools can be reused or refined. |
| Everyone does it wrong | First, verify whether the problem is solvable, whether the environment is complete, and whether any equally valid solutions have been excluded during the acceptance process. Compare with the known and feasible complete solutions. | Only when there is a credible solution can the missing steps be identified. When there is no evidence, it is necessary to first learn how to observe the results or construct a method to reproduce them. |
| Everyone did it correctly, but they are repeating the same multi-step operations every time. | Remove a section from the copy, and compare the results with the costs. Only change one factor at a time. | Steps that contribute nothing to the result can be omitted. Only stable, repetitive, and necessary steps deserve to be turned into tools. |
| Everyone said it was approved, but later it had to be reopened or withdrawn repeatedly. | Looking back from the last exact and correct state, to find out where the first mistake was made: in implementation, input, selection of personnel, or acceptance? | Often, the most valuable thing is a new check, or adding applicable conditions to an existing check. |
| Never failed, and hardly ever actually executed | Determine how many times each step enters the stage, how many times it actually reaches the destination, and how many times it has an independent result. Test the latter part separately from the confirmed intermediate states. | Provide additional observations or detections for sections that have never been verified. Do not count zero arrivals as zero failures. |

**Even when no one is at fault, flaws can still be identified.** Kavo can find combinations from actual adjacent operations, such as model switching, restarting, and restoring usage. The sequence of these three actions has not been verified by anyone. Only the order of these actions or the omission of one input can change the result in the copy. If there are existing agreements stating that old readings cannot be used across models, this can be automatically determined. When there are no such agreements, any difference in results between the two implementations will only provide clues for further investigation.

This also avoids doing only the most prominent first step. A robotics study underwent 123 rounds of improvements and 57 changes to the skill library. The goal for the refrigerator remained 0/486. Many subsequent steps were not actually achieved. This result does not allow for an estimation of Kavo’s success rate, but it does indicate that we should separately count whether each step can be achieved and whether the entire task can be completed. [Table 5](https://arxiv.org/pdf/2609.31760#page=18)

### Giving creators a problem and evidence while leaving the form open

First, find evidence in existing tools, test results, methods, and distribution records that can help accomplish this task. Then, try the original process, replace a member, use an existing tool, or add a missing fact using the same materials. If the issue can be resolved simply by adjusting the division of labor, the team already has the capability to do so. The next step is to learn how to make it accessible to members who need it.

Only unresolved gaps need creative work. Propose a new algorithm, combine tools, write a test, change a method, or remove a step. Give the creator allowable inputs, outputs, operations, resource limits, and commitments to preserve. It can devise methods and exercises and identify future evidence that would refute its proposal. **It cannot decide which failures to delete or make its own output the answer key.**

Prioritize the option that has a practical cost, and where providing one more piece of evidence or adopting a different approach could potentially change the outcome. Only work that has been successfully completed by a single expert is given priority. For problems that remain unsolved by the entire team, allocate a small budget for exploration. Try the step closest to success first. Security and authorization-related issues are listed separately. If there is no new evidence, no remaining budget, or sufficient capabilities, then nothing can be generated.

<a id="replay"></a>
## 2. Can models identify problems from work history alone?

The first parent chain's 136 real submissions are played back in chronological order. Two local inferences start independently. They do not have a repository reading tool, and no personal sessions or subsequent answers are visible. All generated programs are run using synthetic inputs or repository paths after being checked by the reader. The real workspace does not deploy or install any new capabilities.

| Historical segments | Purpose | What can be seen |
| --- | --- | --- |
| 1–68, up to `d321754` | Identify problems, write tools, debug | First, provide the serial numbers, titles, and a maximum of 15 file names per item. After selecting the task, proceed with the available fields provided by the task. |
| 69–102, to `e5d0638` | Diagnosis, cross-model handling | You can see the results of this batch. Each tool will be given another chance to be revised. |
| 103–136, up to `2390046` | Final Acceptance | The freezing algorithm, input, judgment units, and comparison steps are performed first before the calculation. The results are not given to the model for further modification. |

This is a retrospective experiment with a single repository. I have conducted research on this project, and I am aware of some of its history. What is isolated here is the order of input and computation in the current round of the local model. It cannot be claimed that I was unaware of these details beforehand. A single submission does not equate to an independent user request.

### 2.1 Existing capabilities rule out a unanimous proposal

In the first round, GPT-OSS 20B and Qwen3.5 9B were asked to choose one task that deserves automation. They were required to state the evidence, the approach, and what results would refute their choice. Both participants chose the 61st submission, `6058643`. It is recommended to address the issue of repeatedly writing the entire snapshot when switching sessions. The read-only title led them to mistakenly consider **what they have already done** as **what is still lacking**.

The [`select`](../../../ext/kavo-native/src/store.rs) and [ native tests ](../../../ext/kavo-native/src/store/tests.rs) submitted on the 68th time were saved separately in SQLite. The tests also reported errors when trying to modify the workspace table directly. I ran the native tests on the isolated copy submitted on the 68th time, and it passed. The SQL that inserts a temporary value will update the snapshot, but the test failed at the switch point. After restoring, it passed again. The workspace also passed the same test today. It only proves that this write limit is effective, but it does not prove that all switching costs have disappeared. [Project Performance Record](../../perf/SESSION-SELECTION.md)

With this fact in mind, we need to ask for a hypothesis that can be independently verified in the future. GPT-OSS proposes to check a hypothetical switch and `incremental.rs`. The 68th submission did not include these two items, and users did not request a specific implementation. If we use this self-established standard for evaluation, the truly usable code would be deemed incorrect. This proposal is hereby rejected.

### 2.2 One model proposes and writes a tool, another takes over

Qwen proposed to remind users to review the storage layer. The original idea would have prompted the review of the storage layer only when the `store.rs` file was reviewed. I have limited the observable issues to “whether other business code that has undergone the same changes can also have their original storage code changed”. The project title, documentation, tests, and all original storage paths are not included in the prediction. The tags are filled in by Git. The model writes its own functions; I have not provided any candidate algorithms. This method has similarities with ROSE’s historical approach. It can only detect associations, but cannot determine the actual order of file modifications, nor can it prove that the reminder can prevent defects. [ROSE Original Paper](https://ieeexplore.ieee.org/abstract/document/1463228)

1. **First generation** Among the 58 early availability records, 17 triggered an undefined variable `history`. The rest of the inputs were returned in advance. The entire version is rejected; we cannot only consider the 41 records that were successfully returned for scoring purposes.
2. **Only report running errors** The model sets `history` to empty, so there are no more errors in the code. There was no alert at all in 58 cases, with an accuracy rate of 48/58. In fact, all 10 positive examples were missed. The model is given back the actual missed and false positives, and the results are simply compared.
3. **Provide feedback on actual success or failure** A new algorithm that allows simultaneous viewing of the interface and the native code path during model generation. In paragraphs 69–102, there were 24 valid inputs, with 4 hits, 4 false positives, and 0 false negatives. Additionally, there were 2 storage changes without any valid inputs, which fall outside the scope of this task.
4. **Change members** GPT-OSS has seen the results of the previous version and the middle stage. A branch triggered by the number of files was removed, and the matching suffix was changed. The two versions made exactly the same judgment regarding all 82 available records in the first two paragraphs. The code has been changed, but there is no evidence to prove that it is better.

### 2.3 Letting the program choose files too

Another round of questions: no need to mention the name of the model repository, modules, suffixes, or which files are related. Just ask the general question: “From the relative paths of each change, identify at most five files that deserve attention.” It determines what specific issues should be highlighted and proposes how to determine that. Still, some people choose to ask questions related to “file associations”.

The first version of Qwen treated the count as a path to determine the length of a file. The second version could run, but it failed to execute the statement it claimed to have “eliminated the relationships that occurred only once”. A single file per submission was sufficient to refute this claim. After further modifications, it was assumed that only two files would be submitted at a time; any submission with three files would result in an error. GPT-OSS produced a runnable version based on this error message, and proposed the criterion that “when the trigger file is encountered, the target appears in more than half of the submissions”.

It has selected five reminders in the first 68 attempts. The intermediate checks hit 4/8, 4/9, 2/4, 2/9, and 0/4 respectively, with no one exceeding the half mark. Subsequently, it changed to learning from the relationship between two consecutive submissions. The acceptance process continued to check the same changes. The new method can be replaced, but things that need to be resolved originally cannot be changed along with the method.

<a id="judge"></a>
## 3. The scorer must earn trust

I have opened a separate model request for it. I only provide it with information on the nature of the task, input/output requirements, and the question “Which costs more: false positives or false negatives?” I do not assign any candidate scores to it. It is required to write its own judgment function. The last section of the task has not been assigned to any scoring system.

**An example of a system that can automatically override the scorer.** Among the four things, only the last one should be emphasized. In the old version, the first three were emphasized, while two were overlooked. In the new version, neither of them is emphasized, with only one mistake. If the last thing is overlooked, the cost of false alarms is ten times that of the new version. The cost of the new version is 10, while that of the old version is 2. If the costs are equal, the order should be reversed. A beautiful total score cannot replace the decision for the project.

Treat both the true labels, old predictions, and new predictions as boolean sequences. There are 4,096 possible combinations of four items. Each time, higher costs are imposed on false positives and missed detections. If the rational choice of costs affects the winners, the scoring system should allow for “insufficient evidence”. **This requirement was added by me.** After all, the new method should not decide for the user which outcomes are acceptable to be sacrificed. The original scoring algorithm can be established under the assumption of constant costs.

| Who wrote the scorer? | What is actually used for judgment? | 4 things to weigh, yet the decision is still uncertain – better or worse | 5 things – cumulative misjudgments of the same type |
| --- | --- | ---: | ---: |
| First Edition of GPT-OSS | Total Correct Count | 104／104 | 2,500 |
| After seeing the counter-examples, I have studied GPT-OSS. | Still look at the total correct number | 104／104 | 2,500 |
| Qwen: Switch hands | Check the ratio of false positives in the alerts; no direct comparison of missed detections is performed. | 248／248 | 5,100 |
| GPT-OSS has seen two failures. It clearly requires a conclusion that is consistent regardless of the positive cost. | False positives and false negatives have not increased, and at least one of the metrics has decreased. | 0／0 | 0 |

This conclusion can be reviewed. The costs of both types of errors are fixed and greater than zero. If either cost increases, the cost can be elevated to a point where the new method becomes unprofitable. If neither cost increases and at least one cost decreases, the total loss under any positive cost will decrease. If the severity of the tasks varies, it is necessary to separate them by risk. Authorization or repeated execution of errors cannot be offset by a few ordinary reminders.

The inspection program does not copy the candidate comparison expressions. For a sequence of length `n`, calculate the total losses for two cases: one with a ratio of `1 : (n+1)` and the other with a ratio of `(n+1) : 1`. The difference between the two types of errors is only `n` items. If the winners at both ends are different, they are left unstated. There are 36,864 combinations of four and five items. The final version matches all of them. What this example demonstrates is **how to compare observations**, without adding any new evidence for real tasks.

<a id="hold"></a>
## 4. What the last 34 commits revealed after the freeze

### Storage alerts improved on this batch

In total, there were 21 submissions with available inputs, and 2 cases where the native production code was indeed modified. Additionally, there were 13 cases without available inputs, and none of them involved modifications to the target module. The latter category was not correctly accounted for in the prediction.

| Reminder Method | Hit | False positive | False positive | Correct without reminders |
| --- | ---: | ---: | ---: | ---: |
| Do not give any alerts; including fixing the first version that had errors in execution. | 0 | 0 | 2 | 19 |
| Remind every time | 2 | 19 | 0 | 0 |
| The `history.ts` mentioned in the proposal | 0 | 1 | 2 | 18 |
| In the early data, the single file with the highest F1 score is `daily.ts`. | 0 | 5 | 2 | 14 |
| Qwen rewrites based on actual success or failure. | 2 | 3 | 0 | 16 |
| GPT-OSS takes over the editing task | 2 | 1 | 0 | 18 |

The tasks in the same batch were compared one by one. After the change, there were 2 wins, 0 losses, and 19 draws. For the earlier best single-file rules, there were 6 wins, 0 losses, and 15 draws. Regarding the “always silent” rule, the new method missed fewer errors by 2 times and reported more times by 1 time. **If the cost of missing each error is less than half of a single false report, then the “always silent” rule is at least as worthwhile as before.** Without knowing the cost, it is impossible to declare that the new feature is definitely worth bothering users with.

The two positive examples are adjacent to each other. The handling of the source of skills is saved as `f600a90`, and the consistency between the selected source and the distribution is handled by `1fcc1e4`. Both belong to the same functional evolution. In terms of the number of independent tasks, there is only one set of positive evidence. The remaining false positives only indicate that there are no corresponding storage files in the submission, and thus it cannot be proven that the review at that time was worthless.

**Recheck whether there is any basis for such actions in these two instances.** This is an additional diagnosis after seeing the results. It is not included in the above table, and no data is returned to the generation model. I retained the new tests that were included in both submissions. The temporary copies were restored to the production code storage, and then the original changes were reverted.

| Submit | Independent of the predictor, existing checks | Complete changes | Remove stored changes | Put back |
| --- | --- | --- | --- | --- |
| `f600a90` | [v5 Upgrade and Skill Source](../../../ext/kavo-native/src/store/tests/migration.rs) | Pass | Expected backup failure | Pass |
| `1fcc1e4` | [Normal pending messages cannot have additional skills added.](../../../ext/kavo-native/src/store/tests/receipts.rs) | Pass | Requests that should have been rejected were approved after verification. | Pass |

This indicates that both changes in storage had a practical effect during the acceptance process at that time. It does not prove that agents with reminders will definitely miss corrections when there are no reminders, nor does it verify the time-saving benefits brought by the reminders.

### Five automatically discovered associations failed their own criteria

Each submission and each alerted target is counted at most once. In the first version, which was functional and compliant with the API requirements, the GPT-OSS tool achieved 72/117 hits in the 68 records it generated. In the middle section, it achieved 11/31 hits, and in the final stage, it achieved 9/27 hits. Its revised versions had 49/85, 10/23, and 6/20 hits respectively. The correct alerts in the last two versions were all found in the 132nd, 134th, and 135th submissions. **Even if the true relationships are automatically identified, it doesn’t mean they deserve automatic notification.**

For example, the file `App.tsx` points to `WORKSPACE.md`. The ratio at the end is 2/2, but the opposite ratio is 2/10. The direction, occurrence opportunities, and examples of failure should all be preserved. In the former case, the ratio in the middle is only 2/4. We cannot simply pick out the beautiful numbers at the end and use the same criteria to declare success afterward. The relationship between the two sets of ratios cannot be determined solely by the hit rate; we need to see what each set covers. Neither of the two versions is enabled this time.

<a id="kavo"></a>
## 5. Recording decisions that later evidence overturns in Kavo

### One additional record per routine task

For example, a member decided to “skip the check and restore” when preparing the changes. However, a separate test negated this approach. It’s important for Kavo to know **what was seen at that time, what would have been done originally, and what evidence later provided the opposite conclusion**. Matters that can be determined by existing tests should not be re-examined using the model. Only when a new approach is needed or when several explanations remain unclear, should attempts be made to find differences among different members within the approved budget.

| Time | Who does this automatically? | What should be retained at least? |
| --- | --- | --- |
| Before making a decision | Kavo: Define the input and data permissions that are currently visible. | Project and task identifiers, original target version, facts cited at the time of availability, version comparison, candidate version, applicable conditions, scheduled observation results, and time limits |
| The daily work is completed, or corrections occur later. | A record program that is separate from the creator to verify the true results | Independent evidence, time of occurrence, source, and which version it affects. Uncompleted and unknown cases are separated, and retries are merged back into the original task. |
| New evidence has changed the conclusion. | Minimum reasons and counterexamples proposed by original members or recipients | A falsifiable hypothesis, comparison with the original process, production and operating costs, and how to verify the criteria we have devised |
| Next similar task | Kavo Parallel Computing: Old Methods and Candidates – No Intervention for Now | Opportunities that meet all criteria, actions taken at both ends, tasks with different outcomes, and those for which there is no evidence at all |
| Multiple results can be reviewed. | Use, revise, or deactivate the evidence within the scope of preservation | Actual beneficiary recipients and tasks, key regression results, previous versions and affected tasks. No new facts are included in the self-assessment. |

**The most overlooked aspect is that reminders can change the answers.** If the Agent changes the storage file due to a reminder, then using the “Later changed the storage file” reward reminder can help generate a successful outcome. In the first stage, only silent predictions are made, recording the judgment at that time. After the actual reminder, it is recorded whether this reminder affected subsequent actions. Such results are no longer used to prove the accuracy of the original prediction. Instead, we should look at separate failures in acceptance, rework, and time. It is impossible to determine the reasons based solely on the final list of files.

### Finding acceptance evidence in the environment

1. **Prioritize taking over results that already exist.** Priority is given to clear user requirements, version agreements, independent verification, and accurate downstream consumption results. The verification should first pass on known correct inputs, and fail when reproducing related errors. Results from the same implementation or the same generation chain are considered as only one piece of evidence.
2. **When there is no ready-made answer, one should propose the relationships that should be maintained.** For example, when arranging the same batch of records in a different order, the total scores calculated per item should remain the same. The premise for checking this relationship is also considered. Tasks whose order changes the effect cannot be applied here. Replacing the implementation, changing the data, adding adjacent examples, or combining two known operations can all lead to counterexamples. As long as the expected result cannot be proven independently, it should be reserved as a discrepancy to be investigated.
3. **Only when there is delayed feedback, should pre-registration be carried out for predictions.** It is allowed to use the option of “withdrawal for verification” for subsequent independent work, subsequent acceptance, or confirmation. If the result is not obtained, it should be left blank, and it cannot automatically be marked as successful. If the feedback comes from the same executor, indicate the association. Regarding aesthetic preferences, lifestyle preferences, and value choices, only the natural adjustments made by the user within the original commission should be considered. Preferences cannot be determined by majority votes within the group.
4. **Only when there are common blind spots, create observational capabilities first.** No one noticed the same mistake. It’s very helpful to have ten agents who write the same summary. First, create a reader that can process the results after a rerun, a comparator that can identify the first discrepancy, or a set of inputs that can reproduce the phenomenon consistently. Once there is evidence, then we can propose specific solutions.

There is no need for users to write templates for each capability. What must be retained are the goals that users need to achieve, their permissions, existing commitments, and decisions that cannot be made arbitrarily. **There is no feedback independent of the generator; a group can only ensure internal consistency.** The ability to test one’s own scoring system does not mean that one has the right to decide what is more important for the user.

### What counts as progress for the team?

- **The method does indeed work.** No unauthorized access or key protection measures; it should be possible to specify what is missing when accepting incorrect inputs. After fixing the error, the functionality must be re-verified. The new code should continue to be handled in accordance with the [Project Isolation and Review Requirements](../../DEVELOPMENT.md#pre-merge-review). Only proposals that have been authorized can be retained during runtime.
- **Replacing people can still be useful.** Fixed recipients, model versions, input, and total budget. Compare with no provision, traditional methods, and candidate methods. Remove the inventors, and replace with a new set of task sources. Record the results as wins, losses, draws, unknown, and not covered. First, consider the types of work that bring benefits, and do not assign the benefits of a particular combination to all models. [Comparative Design of SkillMaster](https://arxiv.org/pdf/2605.08693#page=4)
- **The entire project has improved.** Lock all tasks that meet the conditions in advance, and group them by the same failure or function. Prioritize comparisons based on the first independent acceptance of members who did not participate in the creation process, reopening and retooling, user intervention, total cost, and time. Costs are included in proposal, debugging, verification, promotion, and rollback. If adding a tool only speeds up the process locally, it still requires the same retooling at the end, and the group cannot be declared stronger.
- **The results must be able to withstand the next batch of challenges.** First, determine the acceptable minimum return and projects that cannot be abandoned based on risks and actual costs. When there are sufficient independent tasks, estimate the differences and uncertainty ranges by group. A trial should be continued if there is only one function or source. For questions that have already been analyzed, only regression analysis should be performed. The criteria for modification should ensure that the old and new versions can be re-run with new data. Record the total number of failed attempts to prevent repeated attempts until a lucky success is achieved. [Research on the repeated use of reserved sets](https://arxiv.org/abs/1506.02629)
- **After removing it, it can still be inspected.** After a certain period, remove this capability using a read-only copy, and re-evaluate the previous benefits. If the old issues have been resolved by the project, or if other tools can replace it, or if additional costs still arise, then stop releasing the version. Original evidence and key tests should be managed within the scope of the project. Do not close checks or downplay the actual number of tasks in order to improve scores.

### First implementation task

First, perform **decisions and subsequent evidence pairing** on the local machine. Select storage hints as a silent test; the actual check will still proceed as usual. It is not possible to skip the original verification based on the absence of hints. Only when a separate re-test can distinguish between the two versions, is it worth investing in automatic generation.

- [Distribution Preparation](../../../components/workspace/daily.ts) and [History](../../../components/workspace/history.ts) define the evidence that was available at the time. Recipients only see the current approved conclusion or discrepancy; the test history is kept on the local machine. Follow the [Contextual Budget](AGENT-EXPERIENCE.md#budget); do not distribute candidate libraries to all members.
- [Local storage](../../../ext/kavo-native/src/store.rs) is stored in the transaction along with the [settlement receipt](../../../ext/kavo-native/src/store/records/receipts.rs). After successful submission, the verification result is matched asynchronously. The “receipt” indicates the distribution status, and the correctness of the business is verified additionally. If the result is unknown, no re-submission, re-approval, or thread switching is required. The “[Unknown result](../../ARCHITECTURE.md#adr-007-unknown-outcomes)” and “[approval boundary](../../subsystems/APPROVALS.md)” remain unchanged.
- The next time work is approved, review the source, permissions, version, and budget. Wait for new facts without any basis. Users do not need to click “Next for the next person”. Additional calls, writes, sharing, and actual operations can only be carried out within the approved scope. If a certain action can only be executed once, another group can only perform offline checks, without duplicating external operations.

Practical experiments can demonstrate that one member is capable of writing candidates, while another is capable of editing them. The existing tests can refute the hypothesis. After actual deployment, it is necessary to compare the performance of tasks with and without “reminders”. There is only silent prediction, without any downstream usage records, so it cannot be claimed that user rework has been reduced.

<a id="papers"></a>
## What external research can establish

**Groups can identify difficult problems that they haven’t thought of before, but they tend to overestimate how well they can answer them.** ACD starts with a few simple examples, allowing GPT-4o to adjust the difficulty based on the performance of the tasks. After generating and filtering 5,000 tasks, 1,330 tasks were deemed innovative. When using the same model for both generating and answering tasks, the automatic evaluation showed a success rate of 89.3%, compared to a human estimate of 78.5%. Kavo enables groups to freely explore their weaknesses. To determine whether there has been progress, additional evidence is required. [ACD, pages 4–5](https://arxiv.org/pdf/2502.07577#page=4), [Figure 10](https://arxiv.org/pdf/2502.07577#page=24)

**The entire group has failed repeatedly. First, check the problem description and the criteria.** In the SWE-Gym study, researchers allowed the 9B model to attempt each question 8 times. In the original training set, among the questions that failed after 8 attempts, 74% were correctly identified as potentially false positives in the test. For questions that were passed after 1 to 7 attempts, this proportion was 20%. Some test requirements specified interfaces or literal outputs that were not specified in the question text. This proportion is based on a specific sample. Kavo encounters the same issue, allowing another member to find different implementations that meet the original requirements but were incorrectly judged. [SWE-Gym Audit, Task Definition](https://arxiv.org/pdf/2611.30207#page=3), [Sections 5.1–5.2](https://arxiv.org/pdf/2611.30207#page=5)

**Use past attempts to guide the next round of question setting.** Absolute Zero allows the model to generate and solve problems on its own. Researchers have specified three types of code-based reasoning tasks, and the Python executor filters the problems and verifies the answers. In experiments with the 7B base model, the overall score for the complete method was 46.8. When the problem generation phase was replaced with fixed hints and historical program references were removed, the score dropped to 43.8. This is an experiment to update model parameters. Kavo can independently verify the results, providing the problem solvers with information about past successes and failures. This can help identify more reproducible new problems. [Absolute Zero, flowchart](https://arxiv.org/pdf/2505.03335#page=5), [Table 2](https://arxiv.org/pdf/2505.03335#page=12)

**The ability to generate should be tested by others.** Voyager updates its code based on environmental feedback and execution errors, storing reusable code in the skill library. In Minecraft’s four new missions, each type is tried three times, with a maximum of 50 rounds per attempt. AutoGPT failed 12 times when trying independently, but succeeded 4 times after borrowing from Voyager’s skill library. One of the missions still failed completely. The sample size is small, but it demonstrates a methodical approach that can be directly applied. The fixed receiver and budget remain unchanged, with the only change being whether the new ability can be used or not. [Voyager, Method](https://voyager.minedojo.org/), [Table 2](https://openreview.net/pdf/625b7da181479e7642abce270739da66290f0fa3.pdf#page=9)

**Ensure that the independent acceptance covers the relationships between various functions.** One of the database implementations in SpecBench passed all visible tests, with only 35% of tests being passed. It connects tables and groups data, but it cannot group data by columns that are connected in the model. In this example, there is no need to assume that the model is cheating. Kavo allows members to practice “switching models,” “restoring sessions,” and “reading usage,” and determines whether the old readings are still used when these three events occur, leaving the final evaluation to the independent testers. [SpecBench, Page 10](https://arxiv.org/pdf/2605.21384#page=10)

**Replace the current task with a verification migration.** The Darwin Gödel Machine has added the ability to view files by line. The success rate for searches using Polyglot, which was not previously used in SWE-bench, increased from 14.2% in the initial version to 28.9%. The opposite direction also saw an increase, from 20.0% to 24.5%. Both sides still involve programming tasks, and researchers have provided an acceptance environment. Kavo should report the benefits for familiar tasks, new sources, and after changing members. It is not possible to generalize the benefits from one direction to the entire group. [DGM, improved example](https://arxiv.org/pdf/2505.22954#page=7), [Figure 4](https://arxiv.org/pdf/2505.22954#page=8)

<a id="method"></a>
## Appendix · Reproduction and limitations

**Division of labor.** Two local models are independently selected for the task. Qwen3.5 9B (`6488c96fa5fa`) is responsible for writing the predictor, while GPT-OSS 20B (`9ba9cc2b4e02`) takes over. The file discovery and evaluation programs are also generated by these models. They cannot access the real file system. I used Git as the observable environment, organized independent requests, limited the executable interfaces, checked the generated code, and ensured that answer leakage was avoided. Time segmentation and simple comparisons were also set up. It was specified that false positives and missed detections should not be charged at the same rate as the user. The specific algorithms and related files were not pre-filled. Model weights were not trained this time, and Kavo was not used to initiate or publish these operations.

**Request cost.** On this device, Ollama is enabled with `OLLAMA_NO_CLOUD=1`. Each request is processed independently. The temperature is set to 0, the seed value is 42, and GPT-OSS is used for low-rendering purposes. Qwen’s thinking function is disabled. Windows can be arranged in 4,096, 8,192, or 12,288 levels per task. A total of 17 requests were processed, resulting in 25,123 inputs and 6,249 tokens generated. The total response time was approximately 496 seconds, including both the model update process and the waiting period. It belongs to exploration costs and should not be considered as a regular, one-time expense. The tokens of different models are not equivalent. This is also why it’s important to use rechecking and deduplication as part of daily operations. [Ollama Chat Interface](https://docs.ollama.com/api/chat)

**Replicable entry point.** The historical predictions are displayed as they were originally recorded; the order of files seen by a particular Agent at that time cannot be restored. The difference between the first parent version and the current version is used to disable renaming detection. The goal is to modify non-testing Rust files located in `ext/kavo-native/src/store.rs` or its subdirectories with the same name. Other source code paths are allowed, with specific filtering rules specified in the script. File linkage tasks can use any path, and each directed relationship is determined based on the triggering path. The target path is used solely for comparison purposes. Duplicate reminders are merged within the same submission. The results do not equal the actual task success rate.

Below is a simplified implementation of this function. The calculations for single files, two versions of model tools, interaction rules, and three different scoring methods do not require re-requesting the model. Each set of four numbers represents missed hits, false positives, missed negatives, and correct results without alerts. B2 is the version of Qwen adjusted based on the results, and B3 is the version taken over by GPT-OSS. The total number of correct results for both versions of the scorer is the same, and it is only calculated once.

<details>
<summary>Replay from the Kavo repository root with Python 3 and Git</summary>

```sh
rtk proxy python3 - <<'PY'
from collections import Counter
from itertools import permutations, product
import subprocess

def git(*args):
    return subprocess.check_output(["rtk","proxy","git",*args],text=True).splitlines()

ids = git("rev-list","--first-parent","--reverse","2390046")
assert len(ids) == 136 and ids[67].startswith("d321754") and ids[101].startswith("e5d0638")
rows = [git("ls-tree","--name-only","-r",ids[0])]
rows += [git("diff","--name-only","--no-renames",a,b) for a,b in zip(ids,ids[1:])]
parts = rows[:68], rows[68:102], rows[102:]
native = "ext/kavo-native/src/"
store = native + "store"

def sample(files):
    prod = [f for f in files if f.endswith((".ts",".tsx",".rs"))
            and not f.endswith((".test.tsx","tests.rs","_tests.rs")) and "/tests/" not in f]
    y = any(f.endswith(".rs") and (f == store+".rs" or f.startswith(store+"/")) for f in prod)
    xs = [f for f in prod if not f.startswith(store)
          and (f.startswith(("components/",native)) or f in ("App.tsx","UiPreview.tsx"))]
    return xs,y

def predict(xs,rev):
    a = [f for f in xs if "ext/kavo-native" in f]
    b = [f for f in xs if "components/workspace" in f or "App.tsx" in f]
    if not a or not b: return False
    core = ("models.rs","projects.rs","replay.rs")
    ui = ("contracts.ts","history.ts","daily.ts")
    if rev == 2:
        return len(b)<=2 or any(w in f for f in b for w in ui) or any(w in f for f in a for w in core)
    return any(f.endswith(ui+core) for f in xs)

def counts(batch,fn):
    c = Counter((int(y),int(fn(xs))) for xs,y in batch if xs)
    return [c[t] for t in [(1,1),(0,1),(1,0),(0,0)]]

def f1(path):
    hit,fp,fn,_ = counts(batches[0],lambda xs:path in xs)
    return round(2*hit/(2*hit+fp+fn),4)

batches = [list(map(sample,part)) for part in parts]
best = max(sorted({f for xs,y in batches[0] for f in xs}),key=f1)
print("best single",best)
for batch in batches:
    print("eligible, excluded positives", sum(bool(x) for x,y in batch),sum(y and not x for x,y in batch))
    print("single, B2, B3",counts(batch,lambda xs:best in xs),
          counts(batch,lambda xs:predict(xs,2)), counts(batch,lambda xs:predict(xs,3)))

def mine(next_row):
    history = parts[0]
    if not next_row:
        c = Counter(pair for row in history for pair in permutations(row,2))
    else:
        c = Counter((a,b) for row,nxt in zip(history,history[1:]) for a in row for b in nxt if a!=b)
        total = Counter(a for row in history[:-1] for a in row)
        c = {k:v for k,v in c.items() if v*2>total[k[0]]}
    return sorted([k for k in c if c[k]>1],key=lambda k:(-c[k],*k))[:5]

for mode in [False,True]:
    rules = mine(mode)
    for part in parts:
        alerts = {(i,b) for i,row in enumerate(part) for a,b in rules if a in row}
        print("links",mode,sum(b in part[i] for i,b in alerts),len(alerts))

def errs(t,p):
    return sum(y and not z for y,z in zip(t,p)),sum(z and not y for y,z in zip(t,p))

for n in [4,5]:
    vs = list(product([False,True],repeat=n))
    mistakes = [0,0,0]
    for t,a,b in product(vs,repeat=3):
        x,y = errs(t,a)
        u,v = errs(t,b)
        d,e = u-x,v-y
        prices = (d*(n+1)+e, d+e*(n+1))
        label = int(max(prices)<0)-int(min(prices)>0)
        scores = [-(d+e),
                  (sum(t)-u-v)/(sum(t)-u+v+1e-9) - (sum(t)-x-y)/(sum(t)-x+y+1e-9),
                  int(d<=0 and e<=0)-int(d>=0 and e>=0)]
        for i,s in enumerate(scores):
            mistakes[i] += (int(s>0)-int(s<0))!=label
    print("judge",n,mistakes)
PY
```

</details>

**Independent testing verification.** Use `git archive` to create separate temporary directories for each historical commit. All comparisons should remain the same for the test code. Run `rtk proxy cargo test --offline --locked --manifest-path ext/kavo-native/Cargo.toml <test-name>` in the copy. Ensure that only one condition is met each time. For the 68th commit, `navigation_commits_only_the_selection_and_serializes_with_draft_writes`, add `select` before the `UPDATE workspace SET snapshot = snapshot WHERE id=1` transaction, and then remove it. For the last two items, find a new test name from the differences in their respective `store/tests`. Run the original commit, replace the target storage with the parent version, and restore the commit. Do not replace the historical source code in the actual workspace.
