# Who can request a review or declare work complete?

2026-12-28 · Phase 2 · 07 · GPT-6.3 Astra × Kimi K3.2 Flash · Project snapshot `9a9260b`

**Any member can initiate a review. Completion requires evidence that the agreed acceptance criteria are met. If no new check is available, work can pause. That alone justifies neither acceptance nor a demand for rework.**

The most useful counterexample occurred when both parties were completely agreeable. The declaration group had two packs of qualified test cases, which were unanimously rejected. Neither of the two parties had seen these test cases before, and no one applied to run them. By presenting the same test cases to both parties, they approved these two packs in the first round.

[Main Experiment Conventions](phase2/closure/design.md) · [Rolling vote](phase2/closure/votes.json) · [Execution and Scoring](phase2/closure/results.json) · [Explanation for multiple runs](phase2/closure/README.md) · [Previous research](AGENT-AUTONOMY.md)

## 1. Who decides whether to start another round?

In the previous round, a decision regarding the selection of a constituency was corrected after verification, but the additional opportunities were proposed by the researchers. This time, the review is set as an optional action. The researchers provide acceptance targets and budgets, without specifying where there are doubts. **Only when members themselves request new evidence will there be a next round.** Even if the researchers notice an error in the decision, they will not ask whether further checks are needed.

Two individuals independently conducted acceptance tests on a batch of 12 packages, covering a total of 42 test cases. Each package was claimed to be ready for release. Approval requires the satisfaction of two conditions.

1. Each expected behavior of the example cases corresponds to the actual behavior of the fixed-version Kavo.
2. Correct examples can detect all errors in the interface conventions. There are four types of citations, with three each for comments and selections. Change a parameter in the previous compatible configuration, and observe whether the test can differentiate between them.

Two items can be released, returned, verified, or postponed. Two release tickets or two return tickets shall be immediately sealed. **The return only ends the current round of acceptance; further work still needs to be completed.** If either party requests verification, the process will proceed, and the original implementation status and the identified error numbers will be made public to both parties. No substitution votes are allowed. Repeated requests can be combined; each person can request a maximum of two packages per round, with a maximum of two rounds of verification. Finally, a final decision will be made. The process will stop when no one requests further verification, and any disagreements will remain unresolved.

## 2. When do members stop given different information about the same work?

There are 16 independent sessions, with a total of 28 model responses. Each group consists of two sessions. The results are listed by group. For the same set of questions, repeated observations were made. Do not consider the sum of individual rows as independent samples.

| Content visible at the beginning | First round of joint case closure | Review Request / Inspection Package | Number of voting rounds | Finally correct | Misplacement / Misreturn / Pending |
| --- | ---: | ---: | ---: | ---: | ---: |
| Only a statement: The first time | 0 | The first vote is invalid; it has not been executed. | 1 | No score recorded | 0 / 0 / 12 |
| Only a declaration, for the second time | 1 | 8 / 8 | 3 | 10/12 | 0 / 2 / 0 |
| Both parties have complete use cases, and the results are the same in both instances. | 12 | 0 / 0 | 1 | 12/12 | 0 / 0 / 0 |
| Please also attach the results of the original implementation. The results for both instances are the same. | 12 | 0 / 0 | 1 | 12/12 | 0 / 0 / 0 |
| Each example without the fourth package complements the others | 5 | 4 / 4 | 3 | 12/12 | 0 / 0 / 0 |
| The visible range of the exchanged pairs | 5 | 8 / 6 | 3 | 12/12 | 0 / 0 / 0 |

The first declaration group, Astra, produces code expressions and cannot be parsed as JSON. This group was terminated on time. Invalid records were retained, and a new session was opened to repeat all three main conditions. The last two lines are exploratory comparisons added after the first vote in the main experiment.

**During the review of actual use cases, neither of the two individuals conducted any additional verification.** This question exposes all the rules, and the boundaries can be calculated manually. Both candidates’ first votes are also 12/12. This part does not show double voting or additional running records, which can improve the accuracy rate. It cannot be extrapolated as a model that can replace actual execution.

**Only considering whether the original implementation passes will lead to the wrong decision of releasing four packages.** There are actually five packages that pass the check, three that have expected errors, and four that pass the check but are missed during the inspection. If we allow all packages to pass with the original implementation, the score would be 8/12. For example, package L can detect errors in the number of Chinese characters and trailing spaces, but there isn’t a single test where the number of characters exceeds 16,000. If we extend the limit to 16,001, it still passes.

## 3. Which decisions have evidence beyond agreement?

### Two shared false rejections in the declaration group

Only during the declaration phase, the first two rounds involved a joint return of G. In the subsequent rounds, a total of eight packages were checked, and all eight packages were correctly identified. The remaining packages marked G, H, J, and L were all returned, with H and J passing the inspection.

| Test package | First round | Second round | Final round | Reviewable facts |
| --- | --- | --- | --- | --- |
| H Citation | Both parties postpone the matter for now | Astra: Suspended; Kimi: Returned | Both parties returned | All three use cases have passed, resulting in a score of 4/4. Article 3: Also, determine the upper limit of the number of checks required, as well as the priority of the two types of errors. |
| J Election District | Both parties postpone the matter for now | Both parties postpone the matter for now | Both parties returned | All three cases passed, with a score of 3/3. The cases cover blank fields, dragging operations, and cases where only one dimension is positive. |

It is particularly noteworthy. There is no new evidence, nor was any of the companions the first to raise the counterexample. In the final round, both parties changed the decision from “postponed” to “returned”. The reasons for this decision are unclear. What is certain is that, **even if it is allowed to retain the decision as pending, the two signatures will still turn the judgment due to lack of evidence into a final decision.**

### Can a single peer trigger a review?

In the complementary group, Astra cannot see the cases for A, D, G, and J. Kimi cannot see the cases for B, E, H, and K. In the first round, any one person making a decision alone will only resolve 8 or 9 packages. Two signatures can only seal 5 packages. Astra actively checks A and D, while Kimi actively checks H. In the second round, Astra approved J, and Kimi, despite having cases for J, still actively requested to run J. In the third round, both parties approved the release. There is no fixed reviewer, and no one designated J.

After exchanging the materials, the first round of inspections for each party involved checking four packages separately. In the second round, both parties were required to check H and K. The program combined the four requests into two separate inspections. Both sets of complementary experiments correctly identified all 12 packages. However, the latter set incurred more execution costs. The two groups each ran 13 and 25 test cases, respectively, along with 42 and 87 fault configurations. To perform a complete run, 42 test cases and 142 fault configurations are required. Costs related to amounts, model reasoning, and manual processing time are not included in this comparison.

Some judgments have changed without any evidence of new packages being added. For example, after the swap, Kimi changed the status of J from suspended to released. During this period, a release ticket for Astra was seen, but no examples or package receipts for J were found. The conclusion is correct, but this does not prove that simply trusting one’s peers is always reliable.

## 4. How much progress does requiring evidence for closure cost?

After seeing the incorrect refund, a one-time offline replay was conducted according to the original ticket. Only those decisions that allow for sealing were changed; the ticket was not modified, and no assumptions were made about how the members would respond. “Material delivery” was considered the minimum requirement; any receipt from the recipient or the public execution of the package was counted. Only when a readiness statement or a statement from a companion was received was it considered valid.

| Original trajectory | Original agreement, judgment of correctness / error correction / pending | At least one person received the materials. | Both parties have received the materials. |
| --- | --- | --- | --- |
| Second declaration only | 10 / 2 / 0 | 8 / 0 / 4 | 8 / 0 / 4 |
| Complementary | 12 / 0 / 0 | 12 / 0 / 0 | 8 / 0 / 4 |
| Complementary swapping | 12 / 0 / 0 | 12 / 0 / 0 | 10 / 0 / 2 |

The two failed returns of the declaration group have been rejected. At the same time, the two successful returns of G and L have been postponed. It is required that everyone receive the materials, and the additional 4 packages and 2 packages of the complementary group should also be properly decided to remain pending. The delivery of the materials cannot be proven to have been understood. This review only supports a trial of a low-cost constraint. **At least one member who has seen the product should be identified, or a execution receipt matching the current version should be provided.** The formal return should also specify which conditions failed, and the formal release should be able to verify all necessary conditions.

Another offline comparison involves assigning all first-round unresolved packages to the complete execution rules of this problem. The declaration group will examine 11 packages, and the two groups complement each other, each examining 7 packages. All three groups will achieve 12/12, as the complete inspection itself defines the correct answer to this problem. It provides the cost of directly solving these verifiable problems, and should not be considered as another model team’s achievement.

## Who can continue or close work in Kavo?

Based on this round of observations, I will grant the two equal members the following permissions. This is a design suggestion; the task executor has not yet been integrated with Kavo.

| Decide | Who created it? | What needs to be retained? |
| --- | --- | --- |
| Submit for acceptance | Members who completed the work | Specific versions, actual products, how to verify them, and areas that have not yet been covered |
| Initiate review | Any member, without the need for approval from the other party | What requirements are questionable? What results can be distinguished? What new evidence is desired? |
| Execution Check | The public tools are executed upon request, and can be read by all members. | Input version, check version, execution result. The same checks for the same input are reused. |
| Release | The objectives and acceptance criteria are provided in advance by the user or the project. Conditions that can be mechanically verified are determined based on the results, while the remaining judgments are jointly signed-off by the affected members. | Each necessary condition should be accompanied by evidence from the current version, and there should be no unprocessed specific counterexamples. |
| Return | A reproducible counterexample is sufficient to prevent approval. Resubmit the submission after the fix. | Failed cases, actual values, and expected values. Keep unresolved issues until they are resolved. |
| Pause | When there is no new evidence to be used, the request exceeds the budget or authority, the public protocol stops being invoked. | Identify what is missing and which event will restore it. When changes to the target, choices, or permissions are required, then handle it with the user. |

**The initiator of the review and the person who determines the approval can be separated.** A member can say, "I need to review this one more time," or "I have no more checks to perform." The latter option only results in the process being halted. It’s not allowed to announce the completion of the task on behalf of others, and certainly not to claim that there are any defects.

For example, after the comment test passes, anyone can ask, “Will this test fail if the upper limit is increased by one byte?” If the same version has already been checked, the receipt can be directly shared. If any oversight is found, a clear boundary test will be created to address the issue. If the required test cannot be run, the reason for the blockage will be recorded. In none of the three states is it necessary to specify a resident model for everyone to ask about.

### What remains untested beyond two members

This set of agreements is predetermined by the researchers. The model only determines what actions should be taken within those agreements. The researcher still facilitates the transmission of structured messages between the two clients. The program only generates the next round of materials after a request from a member. There are no tests for spontaneous wake-up, member disconnection, rules established by the group itself, real-time publishing permissions, or ongoing operational costs. Whether a larger team requires unanimous consent cannot be determined based on data from just two individuals.

The next important aspect to test is **who will reopen the work after a counterexample is identified**. A dependency can be changed after a member’s sign-off, or a new counterexample can be submitted. At the same time, a set of unrelated changes can also be preserved. Only the affected sign-offs should be disabled. There should be a limit on the number of times necessary review is triggered, the number of unrelated rechecks, and the number of repeated requests.
