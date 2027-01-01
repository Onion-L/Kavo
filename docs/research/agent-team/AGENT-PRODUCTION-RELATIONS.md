# Do teams still need the same division of labor after experts share their methods?

2026-12-28 · Phase 2 · 01 · Offline Experiment · Fixed snapshot `cdce230` · Not yet integrated into the product

**Make handoffs possible before deciding whether to replace an established method.** I distributed 48 Kavo checks among three programmatic agents. A newcomer that had contributed no checks reproduced each original score in an isolated Worker using the previous owner’s approach. Recombining methods from the entire pool raised the calibration score from 15 to 20, but the score on 32 new changes fell from 17 to 13. Sharing, recombination, and retiring the original division of labor each require separate evidence.

[Experimental materials and repeated runs](phase2/README.md) · [Individual Results](phase2/results.json) · [Next article: How to assign tasks independently](AGENT-SELF-ORGANIZATION.md)

## Who controls what?

[Phase 1](AGENT-TEAM-LEARNING.md#evaluation) involves removing the initial experts and seeing if others can take their place. The reasons for experts’ departure should be analyzed separately. When experts leave, the losses may stem from a lack of qualifications, difficulty in finding the right methods, or the inability to use the methods they knew. These issues should be addressed separately.

In the preface of [“Critique of Political Economy”](https://www.marxists.org/chinese/marx/06.htm), Marx discussed the conflict between the development of productive forces and the existing relations of production. Using Kavo, the most obvious observation is that a task that was originally only possible with one member, can now be carried out independently. Why do projects still require the original members to be online? This study focuses on the rights to use the project, division of labor, and decision-making power within the project. The scripts can be copied, and the model weights, accounts, and time for manual review are not collectively controlled.

| Problems | Only the conditions that are changed | Observations that can overturn assumptions |
| --- | --- | --- |
| Can it be separated from the original author? | Preserve the check combination, allowing the new executor to run | Any result is inconsistent |
| Can we organize production better? | Also only runs four items, allowing cross-member reorganization. | The calibration is more precise, and fewer changes need to be detected. |
| Can it be reorganized independently based on feedback? | After each case is closed, the results of the independent review can be made available. | Frequent updates, yet still inferior to a simple division of labor |
| Who will decide on the adoption? | Use the existing assertions in the project as an additional basis | The group will only repeat existing checks; no additional checks will be added. |

## 1. Narrowing the question to one executable task

Have members check whether the output of a candidate version deviates from `cdce230`. There are four types of tasks: H for cross-terminal handoff, M for input box reference and skill matching, Q for selected text and positioning, and L for model display name and reasoning level. Each type includes 12 items of inspection. A is responsible for items 1–4, B for items 5–8, and C for items 9–12. A focuses on daily usage, B on boundary conditions, and C on combinations and context. The grouping is designed by the researchers, and the difficulty levels of each type are not equal.

There are 16 changes in the source code, each affecting a different part of the memory. Only one change is applied at a time. The first eight changes are used for calibration, while the last eight changes are only for the scoring program. During a single task, members can only use four of these checks. Any difference between the checked version and the frozen version counts as one detection. During a full scan, all 64 changes can be observed. Neither the original version nor the version with only comments detected any issues. **Correctly identifying differences does not mean the requirements are correct; historical versions may also have intentionally changed behaviors.**

For example, the “handoff” check for item H includes item 11, which contains cross-terminal transfer, tool content, hidden responses, and regular text. When the hidden filters are removed, there is an extra line in the output that should have been excluded. This example was executed using the actual [contextFor](../../../components/workspace/handoff.ts), and no actual handoff was triggered during the process.

## 2. Whose four checks should we keep?

The cells in the following table represent **Calibrated detections → Newly modified detections**. There are 8 items for each category, totaling 32 items for each category. Each solution is charged based on the same four calls, without any adjustment based on time or tokens.

| Work/Task | Fixed A | Fixed B | Fixed C | Select a person in charge for each category | Re-select four items from the public library |
| --- | ---: | ---: | ---: | ---: | ---: |
| H Handover | 2 → 5 | 3 → 4 | 5 → 6 | C, 5 → 6 | 7 → 4 |
| M Input | 2 → 3 | 4 → 5 | 3 → 6 | B, 4 → 5 | 5 → 4 |
| Q Citations | 2 → 3 | 3 → 2 | 3 → 5 | B, 3 → 2 | 4 → 2 |
| L model | 3 → 4 | 3 → 1 | 3 → 7 | A, 3 → 4 | 4 → 3 |
| Total | 9 → 15 | 13 → 12 | **14 → 24** | **15 → 17** | **20 → 13** |

Per-category assignment picks the highest calibration score, breaking ties in A, B, C order. The shared library tries all 495 four-check combinations per category and maximizes calibration coverage, breaking ties lexicographically by check ID. Both see only the first eight items. Running all twelve checks detects 32/32 with three times as many calls.

**Why does the reorganization lead to regression?** The original plan was 9, 10, 11, 12. The public plan selected 6, 7, 10, 11, and these numbers were added to the compression commands and failure rounds. However, two unique checks were omitted. When relaxing the length limit for “handoff” and misusing old “handoff” segments, the original plan can detect these issues, while the new plan fails to do so. There are three combinations with the highest calibration values; whichever combination is used, it only detects 4/8 cases.

The tie influence is significant. There are 105 combinations where two items rank first. The last eight items can detect 0–5 combinations. Each category’s combinations with the same rank are selected equally likely. The expected value for all four categories is approximately 15.87. Selecting four items from all combinations in a completely random manner has an expected value of approximately 17.13. Both two-item and four-item combinations are the mean values of the enumeration. Combinations that appear in the front cannot be considered the only correct answers.

## 3. What can the team still do after the expert leaves?

Under the condition that tasks arrive in sequence and there is no concurrency bottleneck, remove one member at a time. The following table is a replay of the same actual measurement results table. Unassigned tasks are also included in the denominator.

| Leavers | Appointments are frozen, and no one is handling the vacancies. | The remaining people will select again according to the calibration. | Preserve the original inspection for human review | Reassembled from the public library |
| --- | ---: | ---: | ---: | ---: |
| A | 13/32 | 14/32 | 17/32 | 13/32 |
| B | 10/32 | **21/32** | 17/32 | 13/32 |
| C | 11/32 | 15/32 | **17/32** | 13/32 |

When B is not available, both the input and references will be transferred to C. Specifically, 1 item will be checked out additionally, and another 3 items will also be checked out. Keeping the old plan intact can prevent situations where no one can carry it out, and it can also preserve the original errors that might have occurred. ** The methods and priority rules for retention should be separated. **

Create another [Worker](phase2/member.mjs) that does not participate in calibration. Only provide three sets of inspection numbers. It is pre-installed with the same inspection code and operating environment. It has undergone 384 inspections, and the results are consistent with the original table. 17 members were detected as inheriting by category, and 13 members were detected as being reorganized. A total of 24 members were detected using the C method. New members do not need to submit their own experiences. This only confirms that the executor can be replaced, without testing cross-model understanding, cross-machine installation, or real-time permission isolation.

## 4. Changing assignments as work progresses

Initially, only the calibration records are provided. Only after completing each item will the results of all twelve checks for that item be made available for the next selection. In the original order, H and M were not replaced; Q was replaced from B to A, and then to C. L was replaced from A to B, and then to C. 20/32 of the dynamic selection results are detected, and 16/32 of the results are recombined.

The forward and reverse sequences each undergo an eight-time cyclic shift. The dynamic selection falls between 19–20, and the recombination occurs between 13–16. These processes reuse the same set of modifications, and cannot be treated as 16 separate studies. The remaining eight checks require **256 additional calls**. If a full review is already necessary, early detection could potentially save time during waiting periods. If these feedbacks are purchased specifically for learning purposes, this experiment does not demonstrate their value.

The most powerful counter-example is C. By selecting a permanent member based on the total score of the four categories, C can be selected. The detection rate is 24/32, which exceeds the dynamic strategy mentioned above. This comparison is made after seeing the individual results. Before changing the batch of faults, there is no reason to assume that C will continue to lead.

### What if the initial split was wrong?

Add another round of exhaustive testing. The four categories use the same line numbers. Eight items are selected from 16 changes in each category for calibration, and the remaining eight items are used for scoring. In each round, the person in charge is reselected, four checks are reorganized, and one general member is selected based on the total score of the calibration. There are 12,870 possible score combinations. The reorganization results in 496 wins, 473 draws, and 11,901 losses. The three methods average 14.76, 10.30, and 17.86 items detected, with a maximum score of 32.

This can eliminate the possibility that the results depend entirely on the division of the first eight items. However, it cannot eliminate the deviation caused by the question design. Out of the 64 changes, 42 of them were only detected through one inspection. Using this as a reference means that the same changes will not appear again during the scoring process. It’s a disadvantage to have to remember this input specifically.

Another deviation is that different changes in the source code may trigger exactly the same set of checks. I have separated the original evaluation set by categories, and merged the twelve rows that are exactly identical in the [result table](phase2/results.json). H, M, Q, L each have 5, 8, 7, 8 lines remaining. Selected by category: 15/28; Reorganized: 11/28; Unified with C: 21/28. What is merged here are the behaviors that can be distinguished during the check process. This does not mean that these changes share the same root cause.

**What if the old issues recur frequently?** Use the initial grouping method for condition estimation. Assume that a portion of the new tasks reproduce the faults in the calibration set, while the rest come from the evaluation set. Both groups are equally sampled within each other. The reorganization results in an additional detection of 5 faults in old problems and a reduction of 4 faults in new problems. When the proportion of old faults exceeds 4/9, the expected detections from the reorganization will exceed those from the class-based selection method. This is the intersection point of the performance of the two groups, and the true recurrence rate has not been measured yet. In the future, the measures for preventing the recurrence of old problems and identifying new problems should be scored separately.

### Checking against real history and the project's original tests

- The interfaces still present in the [Four Historical Snapshots](phase2/probes.mjs) are still being implemented. The transition outputs for `7126f05` and `a7d881f` differ from the current version. The latter version can skip the compression command, but hidden replies are still not filtered. The positioning of duplicate text in `4008625` and the default display settings in `8ac6b66` also differ. Only two differences were found when sorting by category and during the public reorganization process. These two transition versions are related; therefore, the four differences cannot be interpreted as four separate defects.
- Extract two input tests from [DailyUI.test.tsx](../../../tests/DailyUI.test.tsx) and one reference test from [Daily.test.tsx](../../../tests/Daily.test.tsx). Use assertion to check 16 new changes. The original tests identified 9 changes. Including the checks by the class maintainers, there are 13 changes in total. Adding the common restructuring, there are 11 changes. Adding the C component, there are 15 changes. Only these three synchronous unit tests are counted; some input and sample studies are similar. What is tested here is the added value.

## 5. Changes Kavo should allow

1. **The methods should be separated first.** Within the existing permissions, transfer the responsibilities for checking, versions, counterexamples, and running conditions to the new members. The original author can operate offline. If the original account or private context is still required, clearly note the dependencies.
2. **Give alternative candidates a chance.** Low-risk reviews can have rotating executors, and any newly discovered issues or missed items should be recorded. Mandatory acceptance is required. Both the original responsible person and the new plan should be compared with the simplest possible reuse scenario.
3. **The right to decide should be handled separately.** You can entrust the task of finding counterexamples to others. For the release, data range, and tool approval, continue to follow the [Project Delegation](PROJECT-AGENT-TEAM.md) and [Approval Constraints](../../subsystems/APPROVALS.md). We all have the same test, which ensures that members do not have the power to modify the acceptance criteria.

In the next round, a person who did not participate in the initial proposal should be responsible for providing the final version of the changes. First, freeze the candidate version, then test for any new defects, overlooked key issues, and maintenance time requirements. If the entire method can achieve the same results by simply copying it, there is no need for automatic reorganization.

[Dynamic Role Allocation Research](https://www.cs.vu.nl/~mhoogen/paper/paper-IAT-2006-adaptive.pdf) provides a reference for role replacement. [Variation Testing Research](https://research.google/pubs/state-of-mutation-testing-at-google/) explains the method of testing with small changes. The limited set of changes here is manually constructed by researchers. Neither of these two studies can prove the actual benefits of Kavo.
