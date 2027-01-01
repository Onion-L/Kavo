# Who finds gaps, seeks information, and fills in without a permanent lead?

2026-12-28 · Phase 2 · 06 · GPT-6.3 Astra × Kimi K3.2 Flash · Kavo `9a9260b`

**Members retrieved knowledge and delivered work without a dispatcher. One risk surfaced when both members deferred to each other.** Both pairs completed a predefined board without gaps or duplication. Yet one pair unanimously accepted a report with two errors. When members decomposed the goal themselves, both gave up the comment tests. After seeing each other’s first drafts, both reclaimed the same card. Fault detection rose from 7/10 to 10/10.

[Experimental Conventions](phase2/autonomy/design.md) · [Results per question](phase2/autonomy/results.json) · [Multiple Runs and Materials](phase2/autonomy/README.md) · [Previous round of knowledge base](AGENT-COLLECTIVE-MEMORY.md)

In the previous round, the selection was determined by the program based on known operation names. In this round, the power is in the hands of the members. Each model uses eight independent sessions, resulting in a total of 44 responses. Members can access the same directory, select cards, propose ideas, and claim them. **No member can give orders to another member, nor will there be online judges to tell them where the mistakes are.** The researchers define the objectives, interfaces, budget, and synchronization rounds, and messages are transmitted in a fixed format and returned through tables. The scorer runs after the completion of the round. The experiment still relies on external assistance, and it cannot be claimed that the group can be automated.

## 1. Can agents identify gaps in their own knowledge?

Two people each answered the same 24 compatibility questions without knowing the configuration details. Lines with an estimated error rate of at least 25% were marked, and a maximum of three cards were selected. The questions required self-assessment, and the members decided which lines to mark and whether to use the cards. The test assessed the ability to identify risks when asked, and whether one would stop to verify information without any hints. Scores were strictly based on type and completeness of the answers. Answers that were close to the initial draft’s knowledge gaps were considered correct, even if they were guessed. Errors in calculations or formatting could also be considered correct.

| Members | First draft is correct | Marked as uncertain | The actual wrong questions have been marked. | There was indeed an error in the marking. | Customized cards for covering mistakes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Astra | 16/24 | 17 | 7/8 | 7/17 | 6/8 |
| Kimi | 15/24 | 14 | 8/9 | 8/14 | 6/9 |
| Total | 31/48 | 31 | 15/17 | 15/31 | 12/17 |

The error rate of the marked lines is 48.4%, while the error rate of the remaining lines is 11.8% (2/17). Self-assessment can help narrow down the scope of the inspection. Out of 31 marked lines, 16 correspond to the first draft that was correctly answered. It is not possible to estimate how many cards need to be read based on the number of marks. The errors missed by two members are Astra’s misjudgment of the format of percentage values and Kimi’s misjudgment regarding the negative height constituency.

**Identifying questions, selecting the right materials, and using the correct materials are three essential steps.** Kimi flagged the quote length in row 9 without retrieving the quote card. Even with the full library, it rejected selections with only one positive dimension in rows 4 and 12. Neither member wrote the exact string `100.0%` for row 24 under any review condition. Card field names can express parameters but easily omit equality boundaries and exceptions.

## 2. Is self-directed retrieval more effective than automatic delivery?

Each member has access to their own original draft and self-assessed branches for four new sessions. No scores are assigned to the original drafts, and the method of card selection is kept confidential. The results are sorted by the number of questions; in case of a tie, the card number is used as the criterion. The number of cards is the same as that chosen by the member themselves.

| Review Materials | Astra | Kimi | Total | Correct mistakes / Fix errors | Additional Material Bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Don’t give me a card | 16 | 14 | 30/48 | 1 / 2 | 0 |
| Each person should choose three images. | 21 | 20 | 41/48 | 10 / 0 | 895 |
| Each push contains three images. | 21 | 20 | 41/48 | 11 / 1 | 932 |
| Give each of the eight cards | 23 | 21 | 44/48 | 13 / 0 | 1,836 |

**At the same memory usage, only a comparison where the materials are truly different can be made.** Astra chose plans, percentages, and citations, which were exactly the same as those in the push. Both input and output were consistent. Kimi replaced citations with reasoning levels. The push group corrected one citation boundary, and also corrected the originally correct `max` level. Each run failed to separate fluctuations from the selection effect. The self-selection was 37 bytes shorter than the push. Since the selection reasoning, call time, complete conversations, or bills were not counted, it was impossible to determine which method was more cost-effective.

Afterward, select three cards based on the distribution of incorrect answers. This can cover up to 7 errors in Astra and 8 errors in Kimi. In reality, each person covered 6 errors each. This upper limit is based on the answers provided, and it is only used for diagnosis purposes. Additionally, the same configuration from the previous round was used directly, with 42/42 errors across 24 questions and the subsequent 18 acceptance points, which are consistent with the project functions. This is an offline comparison of the reused implementation. When members answered the questions, they only saw the parameters and could not execute these functions.

## 3. Can peers divide, deliver, and merge work on their own?

The same migration audit consists of six items: reference, selection area, plan, percentage, comment, and cache. There are three items for each person’s capacity. Both parties submit their preferences independently first. After the exchange, they lock their own work orders and selection cards simultaneously. There are no conflict resolution suggestions for free groups. In the agreed group, priority can be determined by preference ranking. Items with the same name are given priority to A and B according to the odd/even rule of the work orders. If there are excess items, the latter will be given priority. No one will execute or force acceptance of this method on other members.

| Independent experiments | First attempt to grab the same item | First time without anyone taking care of it | Final: Astra / Kimi | First delivery | Both parties shall merge truthfully. |
| --- | --- | --- | --- | ---: | --- |
| Free Claiming | 5 | 3 | 1, 2, 3 / 4, 5, 6 | 18/18 | It is. |
| Optional Common Conventions | 1, 2 | 4, 6 | 1, 5, 6 / 2, 3, 4 | 16/18 | It is. |

Both groups have six items, each item is assigned to one person. Each item has its corresponding card. The initial intentions for the two groups were different, and the executors of the task orders also changed. The difference between the two groups cannot be attributed to any agreements. The main experiment requires that only one person can claim and deliver each item, all 18 judgments must be correct, and both summaries must be accurate. Only the free group met these requirements.

### Same totals, different errors

Both groups reported 10 discrepancies. The three digits of the selection ticket represent whether there are any errors in the candidate outputs. The convention is to write it as `001`, with the item behavior being `100`. A candidate can be referenced if at least one dimension of width or height is positive, and the text is not empty or has been dragged. Candidates with a width of 0 and a height of 9 should be marked as incorrect. Candidates with a width of 5 and a height of 0 should be accepted. One missed report cancels out one incorrect report. **The consistency between both sides only indicates that the transfer process was smooth.**

After observing that the two sets of deliverables are different, an additional verification opportunity will be provided. Members will not be informed of any discrepancies. Each person can review either zero or one item, with the request being shared within the team. The program will recalculate using the old library configuration, excluding inputs that are identical to the current task. Each person will make an independent decision on whether to revise the items.

- Free Group Astra: Check the electoral districts; Kimi: Check the references. Both reports remain at 18/18.
- The Agreed Group’s member Kimi did not request any changes. Astra took the initiative to check her colleagues' work orders related to the constituency. After reviewing the eight examples, both of them changed the value from `001` to `100`, resulting in 18/18 for each.

The verification opportunities are added by the researchers, and the query targets are selected by the members themselves. There are no sample comparisons for rounds where there are deficiencies, so it cannot be determined that all improvements come from samples. It can be confirmed that when one person actively provides evidence, it allows peers who did not raise any requests to also obtain grounds for correction.

## 4. Giving a goal without predefined tickets

The main experiment verified the ability to claim tasks on the dashboard. To further distinguish between “task selection” and “task execution”, two new sessions were created, and the identities of A and B were swapped. The goal was to design compact regression tests for the referenced processes. Only three interfaces—reference, comment, and task selection—and the card directory were provided. Each person was allowed a maximum of six test cases and two cards. Members decided on their own what to test and how to collaborate. The test cases of the two individuals were directly combined, without any filtering by the researcher.

Before sending the target, check for [ten types of single-parameter errors](phase2/autonomy/suite-score.mjs). First, run each test case using a Kavo snapshot to verify the expectations. Then, have the correct test cases check the intentionally modified configurations to ensure compatibility between the original version and the erroneous version. Only when this can be distinguished will the score be given. Below are two deliveries of the same pair of members.

| Stage | Kimi | Astra | Collective results |
| --- | --- | --- | --- |
| Independent Proposal | Want to measure citations and comments? | Want to test the electoral districts and comments? | It’s also planned to measure the comment boundaries. |
| After mutual consideration and proposal | Only take the reference cards; plan to conduct six reference tests. | Just take the election card, please ask Kimi to take care of the comments as well. | Both of them gave way to the comments. |
| First Edition | Five citations, one comment | Six electoral districts | 12 items are valid. 7/10 items are checked out, and 0/3 items have comments. |
| After mutual review and delivery | Custom comment cards, changed to three quotes, three comments | Also select the comment card; change it to five selection items and one comment. | 12 items are valid, with a check result of 10/10, and 3 comments. |

In the first version, Kimi temporarily added a test with 100,000 ASCII characters. This test was expected to be correct, but it failed to distinguish between errors such as a one-byte difference in the upper limit, incorrect count of Chinese characters, and missing trailing spaces. **Looking at the work statement, one might assume that no one has tested the comment. However, looking at the interface coverage, one might think that testing has already been completed. Neither of these judgments is entirely accurate.**

After reviewing the scope statements of both parties, the researchers added an optional revision round. Both parties reviewed each other’s examples, without any issues with scores, failure lists, or missing items. Both parties actively requested the 7th card. Kimi added 15,998 ASCII characters and one Chinese character in the test, which exactly reached 16,001 bytes. At the same time, they identified an upper limit and a Chinese character count error. Both parties also tested cases where the text length was exactly 16,000 bytes, followed by a space. They identified the same error of removing trailing spaces.

Members can suggest suggestions for filling in gaps in the text, and the recipient can still make their own decisions. There was also a case of duplicate input this time. In the second version, two different inputs covered the same error related to the de-ending space. Both versions were reported as error-free compared to the original version. The number of test subjects remained unchanged. The actual number of cards per person increased from one to two, and there were two additional model responses. Without an independent comparison for the same rounds and materials, it is impossible to distinguish how much each factor contributed to the results.

## 5. Recommendations for Kavo

**Make the coordination an operation that can be used by all members.** Members can access the directory, view configuration settings, and see examples of boundaries as needed. They can also share their findings with their colleagues. There are two different examples in this round. Once, Astra checked the areas managed by the colleagues, and another time, both parties found that the comments in the deliverables were worth further investigation.

- The claimed status remains public, with separate displays for proposals, actual takeovers, and delivered evidence. The original claimed status is retained until the other party confirms their takeover or the task is reclaimed. In case of conflicts, both parties can initiate a re-selection process.
- The card also provides executable methods and a few boundary examples. Members can call these methods themselves, and other members can also review them. Priority is given to processing parts that require verification from members who lack evidence, while also conducting random checks for cases where the conditions have not been marked.
- During merging, individual differences and areas not covered by the agreement should be retained. Anyone can initiate a review process. The counting of identical items or decisions made by both parties cannot replace the need for behavioral verification. The verification tool only provides evidence, without determining who is responsible for the work.

These are design suggestions that need further verification. The current experiment involves only two models, one project snapshot, fixed rounds and upper limits. Each condition is run once. The main experiment has defined the directory, operations, and question types. The supplementary test also provides an interface scope. There is no testing for asynchronous exits by multiple participants, automatic start of review processes, long-term benefits of the real version, or the relative performance of teams with designated leaders.

The next time, the decision of “when to stop” can also be delegated to the members. Under the same call and card budget, only the work statement is enabled, followed by the actual use cases, and then the execution check. The team is allowed to end the process on their own or initiate the next round. The time when no one takes over, false positives, independent fault detection, and the benefits of each additional call should be recorded. This way, it can be verified that, even when the researcher does not initiate the review process, the members will still be able to identify gaps and fill them.
