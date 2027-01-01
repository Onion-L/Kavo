# Can three agents divide up the work themselves?

2026-12-28 · Phase 2 · 02 · Comparison between actual measurements and scheduling for three concurrent workers · Not yet integrated with the product

**Give priority to the member with the weakest second choice.** Three members claim work simultaneously. When two claims conflict, compare how many fewer differences each would detect by switching tasks. Across 144 arrangements, this policy matched centralized assignment in total detections. A simpler option shares effective checks with everyone and lets members pull work from a queue. In this experiment, the best reusable approach beat the best specialty match.

[Who can replace the expert in the previous article?](AGENT-PRODUCTION-RELATIONS.md) · [Experimental materials and repeated runs](phase2/README.md) · [Next article: Who should be prioritized with a limited budget?](AGENT-RESOURCE-ALLOCATION.md)

## 1. Defining the extent of autonomy

Assume that there are multiple tasks to be completed, such as handoff, input, and citation. The project only specifies three tasks that need to be accomplished and the checks that are allowed. Who will take over, who will make concessions, and who will continue to work after a conflict can all be decided by the members themselves. The objectives, budget, acceptance criteria, and task boundaries are still determined by external parties.

[Greber’s Discussion on Mutual Assistance in Daily Life](https://davidgraeber.org/articles/communism/) reminds us that members can provide help without expecting anything in return. However, when two people try to obtain the same resource at the same time, the willingness to assist may not be sufficient to resolve conflicts. [Benkler’s Analysis of Peer Production](https://www.benkler.org/CoasesPenguin.PDF) raises another issue: when members use local information to make independent decisions, who will correct any misunderstandings or integrate the contributions of others? This time, we have separated these two issues for separate testing.

**Scoring method.** Each member only knows their own historical scores, which represent the number of items found in the eight changes made in the past. Each time, one of the four tasks—H handoff, M input, Q citation, and L model display—is chosen from these four tasks. Each person can only receive one of these tasks, and each task can have only one executor. All people first choose the task they are best at, and the tasks at the top of the list are divided equally among those who chose the same task. In case of conflicts, there are three ways to resolve them.

- First come, first served. Those who are late should leave. Let’s see how much work will be missed.
- First come, first served; others will have to choose from the remaining work.
- Compare the differences between each participant’s first choice and second choice. The participant with the largest difference is retained, and the others are re-elected according to the order determined by the round. The rest will have to choose again.

Additionally, there are simpler methods such as queue-based allocation, centralized assignment, and mixed assignment methods. The centralized assignment method is covered in the full table, with six different methods enumerated, and the one with the highest adjusted score is selected. The mixed assignment method is only used when there are conflicts in the first round, and then it switches to a centralized allocation. All assignments are completed before the new modified results are seen.

| Members | H Handover | M Input | Q Citations | L model display |
| --- | ---: | ---: | ---: | ---: |
| A | 2 | 2 | 2 | 3 |
| B | 3 | 4 | 3 | 3 |
| C | 5 | 3 | 3 | 3 |

If the task sequence is H, M, Q, and the member sequence is A, B, C, then both A and C should receive H. If A switches to Q, the calibration score remains at 2. If C switches to Q, the score drops from 5 to 3. Therefore, C receives H, B receives M, and A receives Q.

This example precisely exposes the risks associated with decision-making. Both the difference in scores and the concentration of tasks predict 11 items, while the actual changes result in 14 items. By arranging the tasks in order of arrival, A is assigned H, and C is assigned Q. The prediction only shows 9 items, while the actual number is **15** items. However, A missed the changes that occurred during the handoff phase. Relying solely on the total number of items would lead to another form of trade-off.

## 2. Trying every queue and member order

There are 24 combinations of selecting three types and sorting them. There are also 6 combinations for three members each. In total, there are 144 groups. Each group consists of 3 positions, and each position is scored based on the 8 new changes in each type. Any omissions are also counted as missed detections. There are a total of 3,456 chances to detect errors, stemming from **32 different changes**. The repeated arrangements are used to check the impact of order, and should not be considered as 3,456 independent samples.

| Division of labor methods | Received / 432 | Concentrated allocation times | Total Checkouts / 3,456 | Hide changes in hidden replies / 108 |
| --- | ---: | ---: | ---: | ---: |
| Assign in order | 432 | 0 | 1,836 | 36 |
| Choose one at a time; those who conflict should exit. | 360 | 0 | 1,716 | 6 |
| The conflicting parties continue to choose | 432 | 0 | 1,956 | 6 |
| Choose and concede based on the difference in scores | 432 | 0 | **1,980** | 0 |
| Resource allocation is concentrated only during conflicts. | 432 | 72 | **1,980** | 0 |
| Assign resources collectively each time | 432 | 144 | **1,980** | 0 |

The separately tracked change 1 in H would include a hidden reply in the handoff. The same change recurs across 108 assignments. Zero misses applies only to this example.

**The first step that deserves attention is the next action after the claim attempt fails.** Only one attempt is allowed for detecting 72 missed tasks. You can reselect multiple items, up to 240 items, and then compare the differences between these selections, which results in an additional 24 missed tasks. The gain from this step is relatively small, but in this example, those 6 missed tasks are also eliminated.

### What if everyone has the same tools?

The scope of tool usage remains the same, with each person still being assigned four tasks. The various plans selected by the original responsible persons were handed over to all members, resulting in 1,836 tasks directly assigned to members, which is the same as the total number of tasks before the change. However, the breakdown has changed: the number of handoffs has increased from 540 to 648, while the number of references has decreased from 360 to 216.

After seeing the results of the first round, I asked everyone to use the **full set of checks for C, which had the highest calibrated total score**. Again, they queued and obtained 2,592 results, which is 612 more than when the tasks were assigned collectively. This comparison changed the tools that each member could use, and it was listed separately. It shows that expertise sometimes depends on replicable methods. We need to first determine whether the tools can be widely used, and then assess how much effort is needed to find experts. We still need to use another set of unknown changes to test the advantages of C.

## 3. How three workers performed the work

[Concurrent Entrance](phase2/live.mjs) launches three independent Bun Workers. [Each member](phase2/member.mjs) operates the calibration checks that are within their responsibility, and only reports the target positions and the difference between them. Each member will decide on their own whether to make concessions after seeing the declarations from other members in the same round. The winner uses atomic comparisons to determine the unique ownership of the resource. After that, a real-time check is performed on the claimed function. The main thread is responsible for managing the order of tasks, initiating them, and performing reconciliation tasks. It does not take care of selecting individual tasks.

| Actual observation | Quantity |
| --- | ---: |
| Arrangements for conflicts in the first round | 72 / 144 |
| Number of declarations, including re-selections | 504 |
| Launching inspection team | 432 |
| Number of checks performed on the new changes | 13,824 |
| Opportunities to detect differences | 1,980 |
| The result of the retrieval or inspection does not match the playback. | 0 |

Open another competition position that has nothing to do with the task. In each group, allow three members to occupy the empty position first, and then try to take it simultaneously. In 432 reading operations, all positions were empty. Ultimately, only 144 times did members actually obtain a position. This is exactly one position per group. **The presence of an empty position is not sufficient to start execution.**

Only the “score difference recognition” method ensures a complete and sequential process. Other strategies are described in the [“Same batch of test results” section](phase2/organize.mjs). In practice, each worker undergoes three rounds of synchronization; the last two rounds allow for idle waiting. There is no measurement of actual network latency, model coordination costs, or crash recovery time. The “atomic retrieval” method only protects this memory area; it cannot guarantee that external commands are executed only once.

## 4. A counterexample to the general claim

First, remove one ability score from each group in turn, replacing the missing values with zeros on both sides. In 1,296 comparisons, 252 times the score difference did not meet the expected total score as planned. Comparing the actual results after the new changes, 198 times it was better, 54 times it was worse, and 1,044 times it was the same. **Optimizing historical performance and optimizing the next delivery are two different issues.** Treating the missing values as zeros is an intentional pressure; the product should retain the unknown elements.

Apart from the achievements of Kavo, enumerate all 19,683 three-person three-task ability tables where each cell contains values 0, 1, or 2. The ranking order is fixed, and there are 2,409 tables that are less than the optimal score. The maximum difference in scores is 2 points. The following table suffices to illustrate this reason.

| Members | Task one | Task two | Work Three |
| --- | ---: | ---: | ---: |
| A | 0 | 1 | 1 |
| B | 2 | 2 | 0 |
| C | 1 | 0 | 0 |

Both B and C should get one point each. C can only get one point, so B has to give up one point. A has already gotten two points, so B can only get three points, making the total score 2. If A is also willing to switch to three points, then B can get two points, and the total score becomes 4. **In the first round, there is no conflict among A’s solutions, so A happens to have the best solution for the entire group.** This ratio comes from exhaustive enumeration of possible solutions, and does not represent the actual probability of such scenarios occurring.

## 5. Recommendations for Kavo

- **First, reuse; then, divide the work.** It is necessary to conduct checks for all executors, with priority given to direct delivery. Only in cases of unique environments, experience, or when independent judgment is required, is it worth retaining expertise differences.
- **The group allows for self-claiming and concession within the group.** If no tasks were received in the same round, you can choose other work that has not yet started. When a member’s ability drops to zero, or when there are mutual exchanges or acceptance requirements that must be met, the entire method should be re-evaluated. This trigger condition still needs to be verified.
- **Decide whether to coordinate centrally based on the task.** The three-person six-method approach is very cost-effective. If the complete results are already available on this machine, simply use the program for comparison. When local information cannot be shared and the number of members changes frequently, try the distributed claiming method. It’s not possible to claim that the process is faster just because there’s a less coordinator involved.
- **Preserve clear execution responsibilities.** Freeze an item with an [unknown outcome](../../subsystems/APP-SERVER.md). Never treat it as unclaimed. Old approvals, write privileges, and the original thread do not transfer. These experiments used independent read-only checks. Their results cannot be applied to concurrent writes in the same directory.

[ALLIANCE](https://www.cs.cmu.edu/~motionplanning/papers/sbp_papers/integrated1/parker_alliance.pdf) discusses how heterogeneous robots can adapt to changes in their members based on local information. [Task Allocation Classification Research](https://doi.org/10.1177/0278364904045564) provides a comparative approach for centralized matching. This does not involve replicating robot experiments. The next step that is more worth testing is the distribution of knowledge, serial dependencies, and the role of coordinators outside of the system. Currently, there is no evidence to show whether large models can discover tasks on their own, nor is there any evidence to support the cancellation of all task owners.
