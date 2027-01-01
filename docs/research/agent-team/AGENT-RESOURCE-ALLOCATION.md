# Who gets help when computing resources are scarce?

2026-12-28 · Phase 2 · 03 · Demand replay across 149 commits and measurements of check ordering · Not yet integrated into the product

**Two schedules each completed 49 tasks, yet coverage of the least-served category was 15.4% in one and 53.8% in the other.** When a category disclosed no demand to the scheduler, reserving one slot per period completed 7/13 tasks. Carrying unused slots forward raised coverage to 11/13, but peaks required more parallel capacity. Budget and concurrency are separate constraints.

[Changes in the division of labor](AGENT-PRODUCTION-RELATIONS.md) · [Claiming work](AGENT-SELF-ORGANIZATION.md) · [Reproduction instructions](phase2/README.md) · [Allocation script](phase2/allocation.mjs)

## 1. Three testable questions about allocation by need

In the [First Phase’s registration website](AGENT-COMMUNISM.md), the club with the most funding wants to change the copywriting, while a resident who has never made any contributions cannot register. Now, the decision-making process is placed within Kavo. If a type of work rarely occurs, has no alternative methods, or even cannot be reported externally, does it still have a chance to be reviewed?

Marx also discussed in the first part of [“Critique of the Gotha Program”](https://www.marxists.org/chinese/marx-engels2/03/17.htm) the maintenance and expansion of production, reserves, and the deductions required for common needs. This serves as a starting point for discussing public investment. The priority rules under limited computing resources can only examine some of these choices.

1. **Who will get the service first?** Simulate different situations by working categories, and observe the minimum amount of help that can be obtained in one category, as well as the costs incurred in other categories.
2. **Who can help without revealing their own needs?** Separate views allow the local machine to see the request, with no transmission of the data at all, and local retention of the quota.
3. **How much production capacity should be put into play to improve the future?** The actual execution of a learned check sequence is counted as part of the cost associated with its creation.

The “need” of this round is specified by the researcher. The system has no ability to infer who will suffer the most from the file name. The historical contributions of members do not contribute to the sorting process. **It is up to the person to decide which consequences must be avoided first, and the program is responsible for enforcing this agreement within the budget.**

## 2. Applying five rules to the same project history

We used file changes across 149 first-parent commits ending at `cdce230` to identify opportunities for checks. A commit touching two files in the same category counts once. We counted both direct file changes and changes to one related entry point, selected manually as a stress condition.

| Categories | Direct files | Associated Entrance | Number of opportunities |
| --- | --- | --- | ---: |
| H Cross-terminal Handover | `handoff.ts` | `history.ts` | 13 |
| M Input and Skills | `daily/mention.ts` | `daily/Composer.tsx` | 34 |
| Q: Citations and Positioning | `daily/quoteState.ts` | `Conversation.tsx` | 24 |
| L model display | `daily/modelLabels.ts` | `daily/ModelPicker.tsx` | 18 |

All paths are relative to `components/workspace/`. The 89 opportunities are only reused in the order and degree of aggregation of actual submissions. Early changes may occur earlier than the actual functionality being tested. It cannot be claimed that Kavo has had 89 defects, 89 user requests, or 89 cases of missed testing in its history.

**Rules.** Every ten submissions count as one session, and the last session consists of nine sessions. Upon expiration, the current queue and cumulative requirements are displayed. Each session has four quotas, with one quota allowing the execution of four checks. Work that has expired is counted as unmet; quotas cannot be carried over from one session to another. Sorting is based on arrival order, and for the same submission, it is sorted by H, M, Q, L. There are 60 quotas in total, with 11 quotas not available during low-load periods. The 40 opportunities expire upon expiration.

| Distribution method | H / 13 | M / 34 | Q / 24 | L / 18 | Minimum coverage | Detection under balanced injection / 712 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| First come, first served | 6 | 20 | 13 | 10 | 46.2% | 202 |
| Priority should be given to categories with a large cumulative demand. | 2 | 33 | 10 | 4 | 15.4% | 213 |
| First, address the category with the lowest cumulative coverage rate. | 7 | 19 | 13 | 10 | **53.8%** | 203 |
| H – Give priority to all; the rest can be covered later. | **13** | 16 | 12 | 8 | 44.4% | 214 |
| Each issue ensures one item first, and then additional items are added for coverage. | 8 | 18 | 13 | 10 | 52.9% | 204 |

The cumulative coverage rate is calculated as the number of services provided up to this period divided by the number of units that have been reached. The score for each opportunity is updated immediately after each division. The last column presents each opportunity within eight categories of new changes, with scores based on the [original responsible person’s test results](AGENT-PRODUCTION-RELATIONS.md). No score is assigned for services that have not been provided. This is a calculation based on fixed faults and should not be considered as a real defect prediction.

**The total detections also have blind spots.** The major category has 10 more detections than the supplementary category, but H only gets 2 spots. L didn’t get any spots during the 6 consecutive periods when there was a demand for it. If H were given priority, H would get 6 more items compared to the supplementary category. M would get 3 fewer items, Q would get 1 fewer item, and L would get 2 fewer items. Whether to accept this trade-off depends on whether H has indeed blocked the user.

### Which results depend on the experimental setup?

- **Adjust the budget.** When there are only two spots available per issue, the allocation will be based on demand. In this case, H becomes 0/13. To cover the remaining needs, 4/13 will be allocated. If one item is prioritized, 7/13 will be allocated. Even if all H resources are prioritized, the total allocation will still be 11/13. High-priority items will not guarantee sufficient capacity.
- **Move the boundary.** We tried ten period offsets, retaining partial periods at both ends. Minimum coverage ranged from 50.0%–53.8% for filling coverage gaps, 27.8%–46.2% for first come, first served, and 5.6%–15.4% for allocation by demand. Total completions ranged from 46–50 per run. Changing period boundaries creates no new samples.
- **Change beneficiaries.** Change the priority category from H to Q. With Q, the reward is 24/24, and the minimum coverage rate becomes 33.3%. The estimated number of detected issues is 172. Even if we increase the coverage of the protected items, we still need to check whether the tools used to detect them are effective. The original Q solution can only identify 2/8 types of new changes.
- **Delete the associated entry.** Only four direct files are considered; the requirements have changed to 4, 3, 2, 4, totaling 13 times. Four spots per issue are sufficient, and all five rules have been completed. If there is no resource contention in the actual project, a simple queue should be sufficient.

## 3. Distinguishing nonparticipation, inability to report, and lack of need

[Isolated shared research](AGENT-ISOLATED-SHARING.md) allows projects to only receive capacity, without transmitting usage information. In this simulation, H does not send any requests at all. Public schedulers only receive queues for M, Q, and L, with allocations made based on coverage. H uses its reserved quota locally; if the quota is not used up, no notification is sent to the public side. The following table shows the reconciliation after the research process is completed. Schedulers cannot see the arrival of H.

| A fixed share given to H each period | H Completed / 13 | Other tasks completed / 76 | Total / 89 | H: Vacant seats |
| --- | ---: | ---: | ---: | ---: |
| 0 | 0 | 47 | 47 | 0 |
| 1 | 7 | 38 | 45 | 8 |
| 2 | 11 | 27 | 38 | 19 |
| 3 | 13 | 14 | 27 | 32 |
| 4 | 13 | 0 | 13 | 47 |

Each issue reserves one copy; H ranges from zero to 7 items. Other categories have decreased from 47 to 38. Providing three copies would fully meet the requirements, but there are 33 fewer items in other categories. It can also be seen that allowed requests and allowed contributions should be independent choices. Some projects are willing to express their needs to the local scheduler, but they cannot share their experiences with the public library.

**Change the reserved share into a cumulative quota.** Each period still provides one copy for H, without borrowing from the future budget. H can save a quota for the early stage, completing 11 items. Other categories remain at 38, totaling 49. There are 4 copies remaining out of 15. The cost is that in some periods, H may need up to three copies, plus three copies from the public pool, totaling six copies. This arrangement maintains the overall budget, reducing the peak capacity per period. It is suitable for calculation quotas that can be used across periods. The expiration time of human review and fixed concurrent slots cannot be stored in this way.

If the project does not allow any form of feedback, then global-level targeting based on real-time urgency cannot be used for targeted assistance. A common tool can be pre-available, allowing local programs to make independent judgments. Alternatively, it can be granted to the local program as a carry-over budget. Here, the function’s input parameters are used to isolate two queues. However, there is no verification regarding process isolation, billing-related channels, or anonymity.

## 4. How much of today's budget should we invest in tomorrow?

I have chosen the test sequence recommended by the [Self-Evaluation Study](AGENT-AUTONOMOUS-EVALUATION.md). Each category of 12 checks is executed with 8 calibration versions, resulting in a table showing the number of times differences occurred. Those checks that hit more occurrences will run first, with the same priority based on their numbers. The benchmark is rotated in three groups: A, B, and C, in six different sequences, with each group fixed. Eight new changes were thoroughly tested on both sides, and the total number of checks from the first discovery of the difference to the end of the process was recorded, including the time when the difference was first identified.

| Categories | Six Fixed Order Average Call Counts | Calibration Sort Call Count | Each task with differences saves |
| --- | ---: | ---: | ---: |
| H | 35.33 | 32 | 0.42 times |
| M | 41.33 | 45 | Use 0.46 times less |
| Q | 46.17 | 55 | Use 1.10 times |
| L | 40.83 | 55 | Use 1.77 times |

H has six different benchmarks, each with occurrences of 37, 31, 41, 41, 27, and 35 respectively. The calibration sorting process was also outperformed by two of these benchmarks. On average, H saves 5/12 occurrences per item. If we consider the 96 calibration calls dedicated to this purpose, the cost would require **231 tasks with differences** to offset the overhead. In historical agents, H only had 13 opportunities. Tasks without differences are fully utilized, resulting in no savings. If the calibration records come from acceptance processes that were already planned, then this additional cost should be calculated separately.

If all four categories are upgraded, and assuming a weighted average of 89 checks per category, with each new change occurring with equal probability, it is estimated that approximately 68.54 more checks will be required. This does not include any calibration efforts. The unit here refers to the number of function checks, and it cannot be converted into actual monetary or time units. When all requirements are met, the rearrangement will most likely alter the timing of the first feedback, but it is not possible to directly reduce the total number of calls.

**In this round, no evidence has been found to support the use of a fixed percentage for autonomous evolution.** It simply denies the indiscriminate promotion of this sorting method in this batch of work. To prevent critical failures and retain alternative executors, it is necessary to measure what risks have been reduced.

## 5. What implementation in Kavo would involve

1. **First, determine which items require evidence.** Let others determine the specific actions that are obstructed, the deadline, alternative solutions, and the affected parties. Whoever contributes funds, provides tools, or sends more messages will not have a higher priority. The agent claims that the urgency is not sufficient to require emergency funds.
2. **When allocating resources for visible requirements, first check if there is any contention.** If there is no congestion, proceed in order. During congestion, give priority to those items that have been verified as blocked. Then address categories that require long-term coverage. Also, indicate what will be postponed. If an item is a mandatory acceptance, if resources are insufficient, it should be reported as incomplete. The requirements should not be lowered.
3. **Separate the project’s available budget, immediate concurrency, and time required for human review.** Recorded: Reserved, in transit, settled, and unknown. When there is no actual usage, only the number of rounds and time that can be controlled are promised. External results are unknown, so no re-issuing quotas are released. The approval always returns to the original request.
4. **Learning should first utilize existing evidence.** Within the limited trial budget, a silent comparison should be conducted first. The old order should be retained, and the number of opportunities required to offset the costs, as well as any misjudgments and work that is sacrificed, should be reported. The budget cannot be increased by the candidate methods on their own.

In the next round, we should use actual user-sourced information regarding the degree of congestion, replaceability, and duration of the tasks. We should also record why those who did not submit requests did so. If the approach focuses only on balancing the workload by categorizing tasks, it may not help anyone achieve what they originally couldn’t do. Therefore, we should stop referring to this as “demand-based allocation.”

[Research on Fair Allocation of Multiple Resources](https://people.csail.mit.edu/matei/papers/2011/nsdi_drf.pdf) can be used as a reference for the next round of processing when dealing with resource bottlenecks. This approach prioritizes minimum coverage, and there is no algorithm implemented based on this approach. Additionally, it does not inherit the fairness guarantees provided by the original paper.
