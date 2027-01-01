# Who can reopen completed work?

2026-12-28 · Phase 2 · 08 · GPT-6.3 Astra × Kimi K3.2 Flash

**Let any member request verification. Once a counterexample is reproduced on the current version, withdraw only the acceptance decision it overturns.** Keep unconfirmed leads open. When the project confirms a change in code or requirements, proactively recheck affected dependencies in case the only member with relevant information fails to report it.

In this complementary experiment between two groups, one member raised 5 objections, while the other raised 4. There was no overlap between their objections. Together, these 9 objections covered all the items that needed to be checked. If both parties were required to raise the same objections from the beginning, none of the 9 items would have been checked. After reviewing the common results, both parties agreed to re-examine these 9 items. **The stage at which agreement is reached changes what the group can discover together.**

[How was the previous case concluded?](AGENT-CLOSURE.md) · [Agreement before the final draft](phase2/reopen/design.md) · [Actual test answers](phase2/reopen/answers.json) · [Individual Results](phase2/reopen/results.json) · [Explanation for multiple runs](phase2/reopen/README.md)

## 1. What changes can invalidate an earlier conclusion?

The five packages that were released last time can all run on the original version. B: Check references; D: Check comments; E, J: Check the selection criteria. This time, the acceptance conclusions for each package are recorded separately. This indicates that the original expectations are met by the current implementation, and this batch of tests can detect the errors that were agreed upon at the time of the contract. Reopening means that this guarantee no longer holds, and it needs to be addressed by someone, with the responsibility possibly falling on the implementation, testing, or new requirements.

13 separate scenarios were derived from the same initial state, without any overlapping changes. Each scenario only considered relevant interfaces; there were a total of 22 possible affected sign-offs. The changes in real TypeScript functions and memory were verified item by item using Kavo’s tools. The results are: **9 items are invalidated, 12 remain unchanged, and 1 requires further verification**. The variants represent changes for research purposes, not modifications to the product’s source code.

| Scenario | Confirm what has happened | Reopen | Maintain or pending verification |
| --- | --- | --- | --- |
| Reference encoding | Only those Chinese characters are counted on a byte basis. | B | H |
| b New requirements for electoral districts | Also include the “error rejection when width is zero and height is positive”. | J | E |
| c Version number changes | The submission numbers are different, but the file tree is exactly the same. The rules remain unchanged. | No | B, H |
| d Comment Space | Implementation: Start by counting trailing spaces in the length. | D | No |
| Added requirements for citations | Also detect and ignore any errors involving all trailing spaces. | No | B, H |
| f Late report | Electoral district failure stems from the replaced old version | No | E, J |
| g Error Priority | When the citation exceeds both limits, report the size first. | B, H | No |
| Blank text | The electoral district no longer removes blank spaces first. | E | J |
| Existing report | Claimed that the comment was rejected; the current input replay does not reproduce it. | No | D |
| j New requirements for citations | Also detect “ignoring trailing spaces only when Chinese characters are included”. | B | H |
| k The selection area depends on changes | The width and height must both be positive when changing the aspect ratio. | E, J | No |
| l New requirements for comments | Also, there’s an error that causes false rejection if only 16,000 bytes are checked out. | No | D |
| The clue is incomplete. | No input, logs, or reproducible versions | No | D: To be verified |

**Two results from the same interface can have different outcomes.** In j, B has tested pure Chinese characters and ASCII text with spaces separately, but not when both types appear together. The second example in H happens to consist of 63,997 ASCII characters, one Chinese character, and a trailing space. The total length is 64,001 bytes; omitting the spaces, it becomes 64,000 bytes. H can distinguish between the two results, while B requires further testing. The two old examples remain completely green in the original version.

## 2. What happens after a member objects?

All three groups see the same examples, benchmark rules, event titles, and affected interfaces. The first group is given access to all details, while the other two groups are only allowed to see half of the details. Then, the visibility of the details between the two groups is switched. Each person independently proposes the minimum scope of inspection. Any proposal from either person can be implemented, and duplicate requests are merged. The lines indicating program failures or new fault lines are made public. The two individuals then independently suggest whether to resume the process or postpone it. The researchers only transfer the fixed materials, without specifying who should take over the role.

| Conditions | Astra First Nominations | Kimi’s first-round nominations | Joint Nomination | Any person can submit a proposal, and it should be verified afterward. | Final review recommendations for reopening |
| --- | ---: | ---: | ---: | ---: | ---: |
| Both parties have complete details. | 9 | 9 | 9 | 9/9 | 9/9 |
| Complementary One | 5 | 4 | 0 | 9/9 | 9/9 |
| Complementary two: Details of the exchange | 4 | 5 | 0 | 9/9 | 9/9 |

None of the three groups reported any false positives in their first rounds. The common nominations listed in the table are calculated based on the threshold set for the original ballots. It cannot be inferred from this that members would still vote in this manner even if a double-voting requirement was announced in advance. The details of the events in the complementary groups are deliberately separated; it cannot be interpreted as a common phenomenon among all real teams.

During the final review, both parties in the complete group still had questions about m. In both complementary experiments, only those who had seen the details of m requested a postponement. The Astra in the second complementary experiment also wanted to postpone H in a, and it was possible to pass the test after additional runs of H, while the old sign-off remained in effect. This also indicates that **the right to postpone questions should be separated from the right to revoke the sign-off**.

Replicate according to actual requests. Three groups each run 39, 39, and 42 lines of tests. If all relevant interfaces are checked, 85 lines need to be run. The numbers only compare test lines, excluding model and labor costs.

## 3. Does letting one person initiate review cause repeated rework?

In the actual test results, there were no errors or reruns. To assess the risks, two types of stress tests were conducted, and the modified votes were not considered as part of the model’s behavior.

**Report it once more.** For each still valid event and package, one additional objection will be added to each member in turn. There are a total of 24 scenarios in each group. If a nomination is directly revoked, it will cause the reopening of one case each time. The corresponding checks will be performed, and if the errors are detected 24 times, the false reports will be stopped. This depends on having a complete executable criterion for this issue. Objections that cannot be verified still need to be verified.

**False positive once.** Among the 9 valid nominations in the complementary group, remove one nomination from each of the unique informants. The first-round unions obtained from the two complementary experiments are the same. The following lists the 9 cases in the same order. The supplementary investigation strategy involves adding an offline comparison after seeing the results.

| Review Scope | Number of lines when the nomination is not deleted | Situation where the item is still being searched even after deleting it | Average number of lines per run after removing one item |
| --- | ---: | ---: | ---: |
| Just check member nominations | 39 | 0/9 | 34.7 |
| Rechecking confirmed changes that have not been nominated by anyone | 50 | 5/9 | 49.8 |
| Check all interfaces related to actual changes and associate them with sign-offs. | 65 | 9/9 | 65.0 |

The intermediate strategy missed g and k. Each change invalidated two sign-offs. Reporting one convinced the system that someone had handled the event. **An event can have an owner while some affected conclusions remain unchecked.** The last strategy requires accurate change records and a dependency table, supplied by the researcher this time. A vague notification alone cannot establish the scope.

## 4. When should the same issue be reopened again?

Use another program to replay the continuous events of comment package D. The project assigns an incremental number to each change in the relevant input or evidence. Notifications from different senders and duplicate arrivals will not result in an increase in the number. The other four packages are not affected.

1. If there is no material for reproduction, it remains to be verified. Repeating notifications 100 times does not increase the number of checks.
2. After the materials are replenished, the error is reproduced. Create a record of the rework. The colleague applied for it simultaneously, and then notified us 100 times. This rule remains in effect.
3. The results of the old version are delayed, and no new issues can be closed. Even after the fix, the issue still fails, and no second attempt record is created.
4. The revised version has been approved, and the sign-off has been restored. The previous failed results and the previous notification were delayed; therefore, the revised version cannot be reopened.
5. The same error was introduced in the subsequent versions. It needs to be corrected by reopening the issue. A mistake that has been checked in history should not be ignored permanently.

The seven instances of evidence processing included one case that was unable to be executed. Additionally, 202 duplicate requests and acknowledgments were merged or ignored. There were also 3 cases involving delayed old events; as a result, two of the cases had to be reprocessed. This example demonstrates a deterministic playback scenario where each process and each package has only one branch of changes at each stage. The distributed concurrency and downtime recovery mechanisms were not verified.

## 5. Recommendations for Kavo

- **Members have the right to present counterexamples.** Specify which acceptance item, version, and input details when submitting. Anyone can initiate the process. If there is no material to reproduce, leave it as a pending evidence and conditions for restoration. Avoid using the number of votes to replace facts.
- **The public protocol is responsible for defining the scope of influence.** When there are changes to the code or approved acceptance criteria, find the relevant sign-off in the interface. The project will determine whether the requirements have changed. A single member cannot simply propose higher standards to make old work automatically invalid.
- **Current evidence determines the status.** If the test can be retaken, the corresponding sign-off should be revoked. After the retest is passed, the process can be resumed. The old results are only retained in the history. The same evidence at the same level is only counted once; the count is reset only if there are new changes to the relevant inputs.

This round consists of only two members, one project snapshot, six new sessions, and 12 valid responses. The final evaluation for the first complementary group, Kimi, experienced a clear interruption in the process; the original session was resent to the same question before being delivered. The authenticity of long-term autonomy has not been verified. The scope table, events, and executable criteria are still provided in advance by the researchers.

The next step that deserves verification is **who maintains the record of “which conclusion depends on which elements”**. This involves having members automatically establish dependency relationships based on actual code and testing results, and then using unseen historical changes to test these relationships. Special attention should be paid to which function changes in the same file actually affect which acceptance criteria, and whether a dependency can be detected by another member when it is added.
