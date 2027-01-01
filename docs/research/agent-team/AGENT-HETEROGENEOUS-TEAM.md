# Can sharing the best complete test suite beat assigning specialists?

2026-12-28 · Phase 2 · 04 · Kimi K3.2 Flash and GPT-6.3 Astra · Fixed snapshot `8d17598`

**Sharing the whole suite caught two extra changes. A single model-name test made the difference.** After both models submitted independent solutions, I chose Astra’s complete suite using calibration scores. It caught 20 of 32 new changes. Assigning two categories to each model by specialty caught 18. Each approach used 128 function calls. Even in hindsight, the best of the six balanced assignments caught only 19.

**I support making the checkup a project asset that can be run by any member. It is not recommended to automatically assign a set of tools to everyone.** After reviewing and revising the initial drafts, a total of 14 errors were identified using the same rules. In the balanced workload allocation, 16 errors were detected. This data does not prove that multiple people are definitely better than one person. The proposal submitted by Astra alone also contained 20/32 errors. If we use the Astra draft uniformly, we will miss the reference byte limit error, which was only detected by Kimi.

[Experimental methods and repeated runs](phase2/heterogeneous/README.md) · [Scoring Details](phase2/heterogeneous/results.json) · [Previous assumption](AGENT-SELF-ORGANIZATION.md) · [Research Catalog](README.md)

## 1. Two separate actions involved in sharing

The previous round compared the entire set of checks that can be used with C language with the results of the current round of task allocation. In total, 2,592 and 1,980 errors were detected respectively. The same changes and checks were reused in this round. This time, two real models were used to test the directions proposed in the previous round. The total number of errors from the previous round and this round is not directly compared.

- **Provide everyone with the right to use the resources.** Each model is designed to generate 16 inputs from scratch. People who are in line can directly use the entire set of inputs with a higher total score. In the control group, each person can only use the checks they have written themselves, and they must share the tasks between two categories of tasks.
- **All participants have the right to rewrite the text.** A separate, independent context is created, allowing each model to revise the text twice. The first revision focuses solely on the participant’s own draft and individual feedback. The second revision allows participants to see the drafts and feedback from their peers. Both revisions can be retained, modified, or replaced with new input. The revised drafts do not participate in the main comparison process.

Two members receive the same [Black Box Behavior Description](phase2/heterogeneous/task.txt). There are no candidate answers; the model constructs its own handoff history, editing positions, reference texts, and model names. Each category has exactly four items. During evaluation, only one item per category is run for each modification. The fixed version of the real function output is used as a reference. Only one source code element is modified at a time; any other output is considered a detected issue. **The modifications are manually injected, and the score measures the difference in behavior. It cannot be converted into the number of real defects found.**

Members are responsible for writing and reviewing the documentation. Researchers submit materials, and Bun performs the reviews and assigns scores. Two versions of the revised document are submitted by Astra through their respective temporary read-only materials, while Kimi receives them through a dedicated session in the desktop application. The model does not determine when to share the results, nor does it assign tasks in Kavo. All tasks are calculated based on the same set of measured results. It can answer questions like “What checks can the team perform after the method is no longer tied to the author?” However, it has not yet verified who can correctly operate the tools or interpret the results in complex tasks.

## 2. Where the best calibrated assignment lost on new cases

The calibration and re-testing processes follow the 32 changes made in the previous round. Additionally, there are [32 new changes](phase2/heterogeneous/holdout.mjs) as the main indicators. Neither the first nor the second batch of assessment questions were provided to the model or the selection process. The [scoring and tie-breaking rules](phase2/heterogeneous/design.md) were fixed in advance, and [member adjustments](phase2/heterogeneous/pair.md) were made according to the user-specified combination. Researchers are aware of the old questions, and the independence of these changes is limited to the model and the selection process.

| Methods | handoff H | Input M | Quotation marks | Tags L | Calibration | Re-testing Old Questions | New Questions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Kimi is independent | 7 | 3 | 4 | 2 | 17 | 22 | 16 |
| **Astra is independent, and it also forms part of the entire set of shared components.** | **8** | **4** | **4** | **4** | **18** | **26** | **20** |
| Turning, Kimi first | 7 | 4 | 4 | 4 | 19 | 25 | 19 |
| Rotation, Astra first | 8 | 3 | 4 | 2 | 16 | 23 | 17 |
| **Assign tasks based on expertise** | **8** | **4** | **4** | **2** | **20** | **24** | **18** |
| Two sets of full runs, with double the budget | 8 | 4 | 5 | 4 | 21 | 26 | 21 |

The first four columns represent the subtotals for new tasks, with 8 entries each. The last three columns each contain 32 entries. The H, M, Q, and L adjustments for each person are 7, 4, 3, and 3 for Kimi, and 8, 6, 1, 3 for Astra. The only optimal solution for balancing tasks involves handing over the handoff and input tasks to Astra, while assigning citation and tagging tasks to Kimi. The two scenarios together cover 17 cases where they are both detected, and 11 cases where they are both missed. The remaining 4 cases determine the winner.

| New Questions | Which solution can be used for detection? | Reason for checking out |
| --- | --- | --- |
| L2, L3 | The entire set for sharing | Astra input `GpT-4o-fast-MINI`. Changing the matching logic to case-insensitive compatibility at the beginning, or replacing the end with a case-sensitive matching, will change the display name. |
| Q1 | The entire set for sharing | Astra can handle both 64 items and 64,001 bytes. Changing the comparison operator from `>=` to `>` will change the reason for the error. |
| Q3 | Balanced workload allocation | Kimi used 63 multi-byte characters and 64,001 bytes to bypass the character limit. When using JS string length measurement improperly, references that should exceed the limit were accepted. |

**The four differences cannot be interpreted based on equal user value.** Both versions of Q1 rejected the request, with different error messages. Q3, however, changes the decision regarding whether to allow the request. In this release, it is crucial to prevent the use of invalid drafts. Keeping “Kimi” as a check is more important than obtaining two additional tags. This priority determination is independent of the pre-agreed equal weight scoring system.

## 3. Does the selection criterion change the conclusion?

The following sensitivity analysis was performed after seeing the main result, keeping the models' initial drafts fixed.

- **Remove a calibration sample.** Hide the scores made by both individuals in the same place one by one, and re-select the entire plan and division of labor. There were 32 possible deletion methods, with 28 wins and 4 losses. The four losses resulted in a tie in the total score for both individuals. Kimi was selected according to the preset order. They shared the same set of answers, and thus cannot be considered as 32 independent trials.
- **Lift the restriction that requires each to be of two types.** Choose the highest calibration score by category. When the tags are tied, the result remains 18 when given to Kimi, but becomes 20 when given to Astra. Reducing the division of labor can also achieve a tie. It’s impossible to prove that generalization is definitely superior to flexible scheduling.
- **Change the topic composition.** Remove the tag class. Both sides are 16/24. Continue using the previous manual inspection package C. Old questions are 24/32, while new questions are 10/32. New questions include six additional items for citation count and byte verification. The old package does not have corresponding entries for these features. This also explains why it is necessary to report different question sets separately.
- **Replace with actual old code.** Two sets of initial drafts were run to produce four historical snapshots. Both individuals observed differences in two handoff versions and one reference version. No differences were found in the old tag versions. Some old interfaces no longer exist and were not included in the comparison. These changes may be due to normal iterations.

## 4. What happens when models see each other's methods?

Kimi is run via OpenCode Go’s `kimi-k3.2-flash`, while Astra is run via Codex’s `gpt-6.3-astra`. Each model is delivered with three versions of the assignment, each using a fresh context. The researchers submitted anonymous drafts and eight calibration results. The two revised drafts did not see each other. When Kimi revised the draft alone, a Boolean parameter was added. According to the agreement, only this array was corrected in the original session, with the values remaining unchanged. There were a total of six valid assignments, along with another correction for formatting. The draft received from Sol before the change in the combination was not included, and DeepSeek did not submit any assignments. Ollama was not used.

| New question detections, full score 32 | First draft | Just look at one’s own feedback | I also checked the initial drafts and feedback from my colleagues. |
| --- | ---: | ---: | ---: |
| Just use Kimi’s input. | 16 | 13 | 14 |
| Just use Astra’s interface for input. | 20 | 20 | 20 |
| Fixed rotation, Kimi first | 19 | 15 | 16 |
| Fixed rotation, Astra first | 17 | 18 | 18 |
| Re-select the entire set according to the calibration | **20** | **13** | **14** |
| Re-calibrate and balance the task allocation | 18 | 15 | 16 |
| Two sets of full runs, with double the budget | 21 | 22 | 20 |

**The most notable feature is the reversal.** After reviewing the initial draft, Kimi’s calibration score increased from 17 to 21, surpassing Astra’s 20. According to the original rules, the entire team should use Kimi’s revised draft. There were only 14 errors in the new draft, which is lower than the 16 errors in the previous balanced assignment. Even considering only our own feedback, there was a reversal in the same direction. This indicates that using the old score system to automatically replace the public version might lead the team to a worse choice. We cannot attribute the entire decline to peer interaction.

By looking at examples like this, we can understand the reasons behind this change. In Kimi’s shared revised version, the two-byte boundary checks related to zero-point calibration were replaced with features like previewing and layout adjustments. The complexity of these corrections increased from 3 to 5, while the number of new test cases decreased from 4 to 1. Astra’s shared revised version used the 63 test cases and 64,001 bytes written by Kimi, which helped to restore the functionality in Q3. However, it also resulted in the loss of the functionality covered by the original version in Q1.

**Members can learn from each other, but the team’s coverage may become narrower.** After mutual review, Kimi has 3 entries that match the original drafts of the other person, while Astra has 4 entries. When reviewing only their own drafts, there are 0 and 1 entries respectively. The overlap itself is not enough to prove imitation. Following the same rotation order, mutual review results in 1 more detection than individual revision. If both people’s revised drafts are implemented, 22 detections would be possible with individual revision, while only 20 detections are possible after mutual review. In the latter case, Kimi’s solution no longer has any unique detections for new questions. For old questions, the number of detections increases from 27 to 28.

The sample includes only one pair of models, with one answer per condition. The system’s context, reasoning budget, and sampling conditions are not standardized across clients. The thinking durations displayed on the interface for Kimi’s three responses are 6 minutes and 50 seconds, 11 minutes and 4 seconds, and 5 minutes and 12 seconds, respectively. There are no comparable billing tokens or fees between the two parties. The standard text area for shared revisions is 7,309 bytes per person, while the individual revisions are 5,839 and 5,236 bytes, respectively. **The cost of large models cannot be inferred from the number of function calls.**

## 5. Which minority view should survive a handoff?

I assigned the input for both scenarios to a [new Worker](phase2/heterogeneous/receiver.mjs). It did not receive any sessions, answer explanations, or original scores for either model. After executing each step, the entire set of scenarios was reproduced, with 20/32 for the overall scenario and 18/32 for the assigned scenarios.

After seeing the miss, I also gave it Kimi's `["limit", 63, 64001]`. Under the original rules, the input creates 21,333 Chinese characters plus two ASCII characters, totaling 64,001 bytes and 21,335 JS string code units. An implementation that uses string length to enforce the 64,000-byte limit would let this quote through.

| The same batch of new questions | Number of calls | Checkout | More than the entire set of items detected |
| --- | ---: | ---: | --- |
| Astra – First Draft | 128 | 20 | — |
| Additionally, reserve one check for Kimi. | 136 | 21 | Q3 |
| Both sets are fully executed. | 256 | 21 | Q3 |

Each modification of the Q type adds one call. In total, there are 8 such modifications. **This is a known missed detection, and 21/32 should not be considered as a prior prediction.** It is worth noting that this example did not score on any of the eight Q calibration tasks. If calibration scores were the only criterion for elimination, it is very likely that this example would have been removed.

For Kavo, I suggest handing over the **right to inspect** to the project, and the **right to eliminate** to a review process with independent authority. Each inspection should retain its applicable conditions, as well as the errors it has previously prevented. Any authorized member is allowed to reuse the results directly. When preparing to merge or delete, it’s necessary to verify that there are no lost protected user behaviors. Members’ contributions do not need to be converted into long-term exclusive rights to the module.

In the next round, these 17 items can be fixed. Compare the actual modifications that have not been seen before, and adjust and reassign tasks as needed. Prioritize recording operations that should have been intercepted but were allowed, whether user tasks are blocked, as well as the manpower and model costs involved in the review. Only when the method can be handed over and there is no additional key oversight, can there be justification for weakening the existing roles.
