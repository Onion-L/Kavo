# Who evaluates an agent team that can change its own scoring rules?

2026-12-27 · Local Offline Experiments and Design Recommendations · Kavo History as of `b4f2791` · Not integrated for daily operation

**Let the team decide what to test next. Kavo should record each judgment before the outcome is known.** Any member can propose sampling rules, isolation procedures, or scorers, and look for evidence that invalidates an existing scorer. Each change must prove itself on a future batch whose outcomes are still unknown. Daily work requires no manual handoff notes, question assignments, or case-by-case acceptance.

[The previous experiment](AGENT-CAPABILITY-DISCOVERY.md#hold) involved dividing the history into 68, 34, and 34 segments. This time, we need to determine which records should be used, when the model should start learning and validate the results, and how to compare the old and new versions. Additionally, we need an independent entity to create questions and evaluate the scorer. The two results are particularly worth preserving.

- The sampler in the model first excluded all 137 submissions. After correction, 51 submissions that lacked corresponding tests were filled in with other files. By directly comparing with Git, it can be found that **one role can identify good samples, but may also create bad answers.**
- In the 88 inspections for model selection, the new version was correct 27 times, while the old version was correct 20 times. The new version also received 30 additional suggestions that were not matched by the old version. When both versions were considered, the new version was correct only 17 times, while the old version was correct 20 times. **There is reason to study when it is worthwhile to switch to the new version, and there is no evidence to replace the old version for all members.**

[How to automatically determine](#autonomy) · [Experiment](#trial) · [Validation Scorer](#judge) · [Retry](#repeated) · [Connect to Kavo](#kavo) · [External evidence](#papers) · [Reproduction](#repeat)

<a id="autonomy"></a>
## 1. What counts as independent evidence when nobody assigns problems?

Suppose the assistant reminds the developer to check a certain file, only to find out that the file has been modified later. It might be that the assistant detected issues that needed to be fixed in advance, or it might have caused the developer to make unnecessary changes. If only the records of “reminders and modifications” are shown to the group, the two worlds remain exactly the same. No matter how many judges are added, it’s still impossible to determine whether this assistance was useful or not.

This limitation makes **finding the next observation that distinguishes two explanations** a priority for the team. For example, record recommendations silently, run the existing checks independently, then see which files' tests actually failed. To show that alerts reduce rework, compare later outcomes with and without visible alerts.

| Decide | Agent groups can be created independently. | What can the operating environment verify? |
| --- | --- | --- |
| Data Range | Identify repetitive work, missed inspections, and redundant operations from the list of events within the existing scope of authority. Determine which tasks belong to the same category, when they can be predicted, and which fields are sufficient. | Prioritize opportunities based on original job registration before filtering. Keep the reasons and quantities for exclusion; improvements cannot be claimed outside the scope. When the scope changes, compare the old and new strategies again for the same new job. |
| Acceptance Isolation | Select groups based on the causal relationships of tasks, identify paths that may reveal results in advance, and generate replacements, delays, and replay probes. | Kavo controls the reading, writing, and order of operations. There are no results available before freezing the prediction; unclosed data cannot be stored in shared memory. The same task cannot be re-performed or reassessed by changing the Agent. |
| Scoring Principles | Propose various competing explanations for the original task, existing acceptance, and subsequent results. Write an executable scorer, and actively find samples that can refute it. | Verify whether the events are genuine, whether the scorer can distinguish known differences, identify draws, and handle missing data. Use subsequent independent results to test whether the versions selected fulfill the promised outcomes. |
| Adopt and withdraw | Decide what changes need to be made next, narrow the scope of application, whether to add additional observations or even discontinue the experiment. Prioritize experiments that can eliminate key discrepancies in the budget. | Existing permissions, budgets, and user objectives remain valid. If there is insufficient evidence, continue offline learning or silent trials, and continue using the existing working methods. |

These four lines represent the division of responsibilities. It’s also possible to experiment with calling the model four times. Changing the model can lead to different approaches. Independent evidence cannot be obtained solely by changing the model. **The smallest external conditions include the already authorized targets, as well as a consequence record that cannot be rewritten by the candidate solutions.** If there is no basis for questioning whether “it’s worth bothering multiple times to achieve a hit”, the boundary point can be automatically calculated. Keep both solutions and continue to assess the true costs. User preferences cannot be derived from the number of hits.

### Finding new problems each day

1. **Register first, then filter.** For each task that starts within the authorized scope, the host only needs to register the task identifier, parent task, current version, and available observation types. The group should use the closed-case records to identify any omissions and propose the applicable scope for the next section. The task ID, remedial relationship, and retry relationship take precedence over text similarity. If a newly discovered association crosses between two groups, it will be merged and re-calculated. If it cannot be reconstructed, the related conclusions will be revoked.
2. **Settle based on opportunities.** When the task arrives, the fixed rules, candidates, comparison objects, result sources, scorers, and termination methods are uniformly applied. The old and new methods only read the input that was visible at the time of the task. First, the prediction is provided, and then the results are obtained. Cases where no feedback has been given, the prediction times out, there is no active silence, and there is no actual hit on the object are recorded separately. If the feedback is late, the results are calculated in the order of work completion, or a pre-verified delay handling method is used to prevent only counting successes that come back quickly.
3. **Each new task should only be considered as new evidence once.** After the project is completed, it can be immediately transformed into experience, training examples, or regression tests. The updated versions will accumulate new evidence throughout subsequent work. When continuous learning is required within the same group, the algorithm to be updated is frozen in advance. Both methods are updated in the same chronological order. It is not possible to reverse the final version into a state that could have been achieved in the past. [Apache SAMOA’s “First Test, Then Learn” process](https://svn.apache.org/repos/asf/incubator/samoa/site/documentation/Prequential-Evaluation-Task.html)
4. **Proactively identify any omissions.** All items can be safely replayed; however, when computing power is limited, opportunities are allocated based on the expected information volume and costs within the authorized budget. Opportunities are reserved for categories that are rarely seen, those that have been excluded, or those that are new. The host should record the actual probability of success before the results are revealed. The overall estimate is only restored based on probability, provided that there is sufficient coverage and the sampling mechanism is reliable. Categories that are never likely to be seen should be marked as “unknown”.

**The sampling rules are also an ability that needs to be tested.** Assuming the new rules only handle the easiest tasks, the success rate within the group seems to increase. Let both the old and new rules handle the opportunity to answer “to handle or not to handle”. List the numbers of cases where both sides handle the task, only one side handles it, and neither side handles it. For the tasks that are refused by both sides, continue with the original process, and include the consequences of the original process in their overall performance. If the actual implementation only covers one group, then only that group can be reported as successful; other groups cannot be considered successful.

The control group can also learn. In the same comparison, both groups are provided with the same version of the common experience. The new skills to be tested are only introduced to the experimental group. If another member in the control group receives it in advance, they can be combined into the same working group. Alternatively, the changes in the entire group can be reported, rather than focusing solely on individual attribution.

<a id="trial"></a>
## 2. Letting models choose records and when to evaluate them

Use the [Kavo’s test work](../../DEVELOPMENT.md#verification) to construct a reproducible problem. Given a set of changes, first check which existing interface test files have been modified. What can be directly verified afterward is whether the same commit has modified these files. **This can only test predictions of common changes.** It’s possible that modifying, deleting, or adjusting test descriptions all count as hits. Even if no files have been modified, a significant failure could still occur.

### What else did the experiment hold constant?

I have selected the above issues, the current project, the mainline integration events, and at most one existing file per time. Additionally, I have identified verifiable Git facts. The runner first locks all `.test.tsx` paths, and then the model determines the input, scope, and acceptance timing. I have reviewed the program written by the model, and the retries and combinations are organized by me. The pre-checking is performed using a pre-checking program. The model has not seen any real records, real rankings, or any conversations between each other. **The experiments have verified several steps, but the entire process still requires someone to organize it.**

- The data comes from all 137 events generated by `git rev-list --reverse --first-parent b4f2791`. There are a total of 155 reachable commits, which are counted together during the merge of branches. The root commit uses the file tree at the time of creation; for the rest, the path difference from the first parent commit is used. The input does not include authors, text, commit descriptions, or future directories. The actual commit path used at the end of the process may include files that were changed during the remediation process, which is more than what would be known if we knew about the actual start of the work.
- Request GPT-OSS 20B and Qwen3.5 9B separately for sampling, recommendation generator, scoring engine, and auditing tasks. For the sampler, the first two attempts require the answer to appear in the input; pre-checking twice yields zero chances. The first version only allows visible input for 48 records. The feedback to the model includes quantity and field constraints, but no actual scores.
- The third version selects all non-empty inputs, and the event sequence numbers start from zero. The “only learn, only evaluate, evaluate first then learn” principle is followed. The answer extractor in this version will assume an empty file if no data is found. Examples such as empty sets, unseen files with the same name, and subdirectories can be used to reject the results. A post-event verification of the entire history revealed 51 instances of discrepancies, all of which resulted in empty files being filled in. The runner selects the sampling scheme with **the first chance of acceptance** and the extractor that passed the synthetic fact check **the first time**, from the first version. A detailed comparison with the Git intersection showed that all 137 instances were consistent.
- In total, 133 cases were included. Of these, 45 cases involved only learning, 45 cases involved only evaluation, and 43 cases involved evaluation first and then learning. The 4 cases that were excluded had all already been tested. If we only looked at the selected cases, we wouldn’t notice this blind spot. Out of 88 acceptance cases, 34 cases confirmed that no changes were made to existing tests. In 54 cases, changes were made, and 15 of these cases involved multiple changes. Each occurrence was counted as one hit. For the older version, the first answer in the sorted list of allowable learning events was used; if there was no such answer, it was left blank. For the new version, the ranking was based on the number of occurrences; tests that appeared last in the history were given an additional 2 points. A check of the code revealed that neither version used the current change path, although the new version’s comments claimed that it was considered.

### Where did the apparent winner earn its 7 wins?

| The same batch of work | Number of times | Legacy versions | New Version | What can it explain? |
| --- | ---: | ---: | ---: | --- |
| Both versions are recommended. | 51 | 20 | 17 | Also hit 14 times, with 6 and 3 hits each. |
| Only the new version is recommended. | 37 | 0 | 10 | Additional coverage results in 10 hits, while 27 hits do not have corresponding coverage. |
| Total | 88 | 20 | 27 | The old version contains 51 suggestions, while the new version has 88 suggestions. The corresponding numbers for the old and new versions are 31 and 61 respectively. |

Multiple hits of 7 times and 30 instances that do not correspond to any recommendations are considered simultaneously. If the value of a hit is 1, the cost of not corresponding to any recommendations is `c`, and the silence value is 0. Only these two factors are considered in calculating the relative value of the new version, which is `7 − 30c`. This value is equal to `c = 7/30`. This is a **value that can be calculated from data**. The actual cost of interference, the cost of missed detections, and the time saved have not been measured. The subsets recommended by both parties are also determined by the method itself. These subsets are used to explain the differences, but they cannot replace the full set of results.

### Testing the same rules against counterfactuals

| Changes | Legacy versions | New Version | New Version Duc Zhong / Old Version Duc Zhong |
| --- | ---: | ---: | ---: |
| The model’s scheduled rotation is 88 times. | 20 | 27 | 13 / 6 |
| Rotate the starting point one grid position to the right, 90 times | 21 | 21 | 9 / 9 |
| Rotate by two columns at the starting point, 88 times | 23 | 26 | 10 / 7 |
| 133 times: evaluate first, then learn. | 35 | 36 | 14 / 13 |

List the other two starting points, and run the process from scratch each time. The rotation also changes who is rated and which records can be learned. The difference cannot be attributed to a single reason. The last three lines are sensitivity checks; they reuse the history from the first line and cannot be considered as new evidence for the three rounds. In actual deployment, priority should be given to evaluating and learning each playable task first. Work should be grouped based on causal relationships. There is no need to permanently deduct one-third of the data with a fixed interval.

**To check whether the isolation is effective, you can also perform hands-on tests.** The recommenders operate in restricted processes, receiving only the visible path, the test directory from the previous step, and the historical data allowed for learning. The independent processes extract the answers only after both parties have submitted their submissions. Reading the sentry file, original event files, workspace description, and writing to temporary files is all rejected. In the copy, only 45 answer records are replaced; the directory and input remain unchanged. There is no change in the 88 pairs of predictions. The program that deliberately reads the current answer records has 45 changes. Another duplicate acceptance marker is created, and the runner refuses to include it again.

These checks cover direct file reading, direct dependencies being replaced with alternative answers, and duplicate counts with the same identifier. The order of these checks is maintained by the runner in memory, and the history of these checks is already existing. Related submissions, directory changes, task identifier changes, shared caches, or leaks after a restart may still occur. **After these checks are performed, it is still necessary to continuously monitor for new leak paths.**

<a id="judge"></a>
## 3. Evaluating both the scorer and the question writer

The scoring roles are aware of the test objectives and the input format. Each record includes the actual changes made to the test set and the recommendations made at the time of the evaluation. An empty set indicates that it is known to not exist; results not reached are represented by `None`. It is required to output a judgment for the entire record, such as new version, old version, or unknown. No hit formulas, costs, or winning thresholds are provided. In case of failure, only API errors or synthetic comparisons are returned.

| Rater | It decides how to evaluate. | What actually happened? |
| --- | --- | --- |
| GPT-OSS Version 1 | Each hit is judged separately | Return to the list. It is not possible to answer whether the entire version has improved. The method of comparing items one by one can still be retained. |
| GPT-OSS Version 2 | In the prediction, how many times will `old` and `new` appear? | Misidentifying the file name as identity; 100 wins and 100 losses are both unknown. |
| Qwen, Third Edition | Check that all targets are the same. | Treat the file list as a set of elements; any non-empty normal sample will trigger an error. |
| GPT-OSS Version 4 | If one side hits more than the other and the other side hits zero times, then the first side is declared the winner. | The system will crash if the missing results are encountered. In the real playback, it is recommended to use the new version for the first four time points. From the fifth time point until the end, the result is considered unknown. |
| GPT-OSS Version 5 | Only count when the feature is available; use two independent Beta distributions to estimate the probability of the new version being more accurate. Only choose the new version if it exceeds 95%. | In the replay, 88 time points were judged as unknown. The comparison was based on the hit rate after each utterance. The impact of 37 silent moments was not counted as a burden. The correlation between tasks on both sides was also not modeled. |

**Let the question generator make a mistake itself once.** The independent GPT-OSS request generated 20 audit questions. After deduplicating the inputs that were actually passed to the evaluator, only 17 sets remained. Questions 3, 15, and 16 both used the same input `[([A, B], A, B)]`, but required answers that were different for unknown, new version victory, and old version victory. The notes mentioned an update to a certain file, and the input did not contain a time field. Any function that only considers these inputs cannot answer all questions correctly at the same time. The machine only needs to group the expected values of identical inputs to identify conflicts; no more powerful judge is required.

If we blindly trust this test, the fourth edition will be more attractive than the fifth edition. The numbers that match the expectations of the question setter are 11/20 and 5/20 respectively. However, among the two methods with equal strength, there is always exactly one winner in each round, with each side having a 50% chance. By enumerating 4,096 sequences 12 times, it can be seen that in the fourth edition, there is only 1 sequence where the new version is announced as the winner in the last round. In each round, there are 2,048 sequences where the new version has been announced as the winner. **Winning the first round by chance can result in a selection.** This explains why it is not possible to reward a judge or question setter based on their consistency rate.

The runner showed Qwen its contradictory answers for identical inputs and asked it to independently regenerate the test suite. The second suite used the wrong record format for all 6 questions and included an invalid verdict. Even after receiving structured errors, the third suite still represented all 6 questions as pairs, omitting the required third field. None of the three suites was usable for acceptance. An implementation could ask the model to fill in a typed structure and have the host expand it into runnable cases. Even when the structure parses, the answers still need a consistency check.

### How scoring principles emerge

Consider “Who will be selected by the scorer” as a prediction for the future. For each scoring criterion, write down **who can change this number, what consequences it predicts, and what observations can refute it**.

1. **Find a basis for the existing work.** The group reads the existing task contracts and verifiable result sources. For example, three types of competitive explanations are proposed from the test requests: predicting common changes, identifying existing failures, and reducing the total debugging time. Each item can only be used within the scope of its observability. Only when the first item is recorded, the conclusion of the first item will be published.
2. **Create known differences using the environment.** Copy the same policy in the isolated copy, switch identities, delay evidence, remove a necessary step, and repeat the same work. Groups can generate these operations on their own. First, the existing execution environment must confirm what changes have indeed been made. The identical negative control test preferences on both sides have been confirmed to be degraded by independent checks. Simply changing the code randomly does not guarantee the elimination of errors.
3. **Focus on the areas where the graders have differing opinions.** For example, the new version is chosen based on the number of hits, while the old version is chosen based on the hit rate per suggestion. First, lock in the choices made, and then conduct independent checks on new tasks to determine the time when the first failure occurred, the total execution cost, and any missed detections. Try both approaches that can operate without side effects. When only one side can be displayed, assign tasks randomly within the authorized range and retain the probability of display. Unadopted suggestions will remain in the original group. When increasing the proportion of random checks for conflicting tasks, it is still necessary to keep records of the overall sampling process.
4. **Eliminate ineffective proxy metrics as a result of their use.** If the reward always selects the version with slower positioning changes, it automatically disqualifies it from the “time-saving” proof. The use of this feature for predicting common changes is also retained. The scoring system also needs to record the new version and re-await subsequent results. The work used to select the scoring system cannot be used to prove the effectiveness of the selected capability.

**The scorer also has its applicable scope.** When the conclusion can be reversed simply by changing the sample range, first test the sampling method. When the conclusion can be reversed simply by changing the presentation strategy, first test the intervention. When the advantage disappears after changing to an independent outcome, first test the proxy indicators. Let the group choose the next experiment based on the divergence, to avoid having to rewrite the problem-solving tool every time.

The recursion can be stopped here. The number of times the program has run, whether a certain test was executed, and whether the snapshot can be reopened can be verified using records that cannot be modified by candidates. As for how much value these facts are worth, we will first use the authorized targets. When there are no clear preferences, the differences and trade-off intervals will be provided. Model voting can be used to arrange the order of surveys, but it is impossible to fill in the missing business facts.

<a id="repeated"></a>
## 4. Daily trials eventually produce a high score by chance

Here, we will conduct a pressure test with known truths. Assume that both parties have equal strength. In 100 independent trials, there is only a 50% chance of one side winning each time. The table below shows the probability of “there being at least one victory for the new version” by recursively calculating the probabilities of no overshoot at each step. The exact numbers for the 20 items are assumed to be independent. 5% is just an example for easy comparison; no specific threshold was set for Kavo.

| Decision-making method | A candidate of equal strength was mistakenly selected | At least one of the 20 candidates with equal strength was incorrectly selected |
| --- | ---: | ---: |
| Unilateral exact binomial test, only performed on the 100th observation, with a cut-off point of 5% | 4.43% | 59.61% |
| Same test, every time. When the first line crosses the boundary, select it. | 20.21% | 98.90% |
| Allow for continuous review of evidence, single-item threshold 20 | 4.09% | 56.61% |
| 20 items share the same error quota, with a threshold of 400 for each item. | 0.20% | 3.87% |

Additionally, a check was conducted on the fifth version of the model. It actually uses 2,000 random samples to estimate the posterior probability. To remove sampling noise, we use the same two independent `Beta(1,1)` priors and a 95% threshold. The posterior probabilities for each step are calculated analytically. In this set of data, where each pairing involves exactly one side hitting the target, the results of both sides are completely negatively correlated. If we only consider the 100th item, the probability of selecting the new version incorrectly is 13.56%. However, if we continue to select items all the way up to the 100th item, the probability of selecting the new version becomes 50.14%. Here, we are counting single-direction out-of-bounds situations. It is allowed to deviate slightly towards the older version before making any changes. It indicates that the posterior threshold of this model does not control the rate of long-term mis selections under such data and usage conditions. This cannot be generalized to all Bayesian methods.

### An example the host can verify

Starting from `E = 1`, the new version has a winning probability of 1.5 and a losing probability of 0.5. In a draw, the situation remains unchanged. If, after considering all previous outcomes, the probability of the new version winning in the next round under the original assumptions is at most half, then the maximum multiple of the conditional expectation for each step is 1. According to the Ville inequality, the probability of exceeding or reaching `1/α` at any time is at most `α`. This is a stronger requirement than simply having a long-term winning rate of exactly half. If the goal is to minimize the difference in average returns over time, it is necessary to choose a different confidence sequence for the goal. [Continuously monitor the inference](https://arxiv.org/abs/2210.01948) · [Comparison between Choe and Ramdas’ predictions for sequences](https://arxiv.org/abs/2110.00115)

- **It’s not possible to start over just by changing the name.** For all candidates, retries with different indicators, and evaluations for selection purposes, keep a cumulative record of the same data. For example, the `j`-th item is reserved at `α / (j(j+1))`, and the total does not exceed `α`. Each item is determined before new evidence is available, and the conditions remain valid. The upper bound of the union does not require the candidates to be independent of each other. If there is no risk authorization, evidence and applicable conditions are automatically provided; do not arbitrarily select a number to change the user process.
- **You can’t become stronger by just copying others’ work.** The result of the calculation is calculated eight times in this case: `1.5⁸ ≈ 25.63`, which is already above 20. If each task is only counted once, the result remains 1.5. When the relationships between tasks are unclear, the evaluation can change the result, and when only one side is observed or feedback is selectively absent, the above guarantees cannot be used directly. If there are `u` unresolved items and the known difference between wins and losses is `d`, the final difference may fall within the range `[d−u, d+u]`. A lack of information cannot be assumed to be a draw.
- **Being more cautious also comes with a cost.** When the new version has a true-win probability of 65%, in the above independent model, the probability of achieving 20 outcomes within 100 trials is 67.75%, and the probability of achieving 400 outcomes is 36.51%. It is advisable to prioritize verifying a small number of practically valuable candidates, to avoid initiating a new trial for every minor change.

These probabilities come from the construction of comparisons. The 137 submissions have temporal correlation, sampling selection, and lag information, but there is no proof that these assumptions are met. Therefore, they cannot be converted into a confidence level for the current Kavo improvements.

<a id="kavo"></a>
## 5. The first everyday capability to add to Kavo

I will start with **silent adjustment of test execution order**. The executor already has the checks that are scheduled to run. It is recommended that any changes only affect the order of isolated experiments, and no changes should be made to the existing checks, the passing conditions, or any modifications for users. This approach is closer to the result that developers truly desire, compared to using “which file was touched in the same submission”.

### How one routine task benefits the whole team

| moment | Automatic actions | If the evidence is insufficient |
| --- | --- | --- |
| Initiate planned verification | Document the sources of the work, historical attempts at solving the same problem, project snapshots from the time, and the original checklist. Identify which tasks took time to complete, and which failures occurred at later stages. | When there is no verifiable source, only local records remain for verification. |
| Before starting the execution | Current method, candidate method, and the simplest historical frequency baseline are presented in the order they were proposed. The host’s frozen list, recommended and evaluated versions, and timeout records are listed as absent. | It does not affect normal execution. The new list cannot inherit the achievements of the old list. |
| Completed | Independently record the actual execution, results, and time taken for each original check. Verify whether the same checklist is indeed executed. The team can also set metrics such as "items to be checked before the first reproducible failure", "total time taken", and "number of failures missed". | The total overhead for tasks that are all passed and any unnecessary interruptions. If there are fluctuations in the results or the execution is canceled, these cases will be listed separately and cannot be compensated as passed tasks. |
| When there are new disagreements | If the new version fails to detect the issue earlier than the old version, but the process is slower than simply sorting by frequency, then switch to a simpler benchmark for further comparison. If a certain model fails to find the correct test result, perform additional searches first, and then determine whether the tool has any additional benefits. | When tasks interact with each other, run in parallel, or involve caching, it is not possible to simply add up the old time measurements to pretend that there is an improvement in speed. It is necessary to run isolated copies of the task again, or only report the ranking. |
| Other members take over | Share the callable version, applicable conditions, counterexamples, costs, and sources of evidence. Observe whether there is any improvement after obtaining the other member’s version, based on model, backend, and task type. Conduct silent comparisons for combinations that have never been tried before. | The scope is limited only when the original model is still valid. If counterexamples occur in the future, the skills, tools, and tests that depend on this judgment need to be rechecked. Affected references need to be rolled back, and counterexamples along with old evidence need to be retained. |

The runner also needs to distinguish between diagnostic exercises and formal acceptance tests. A test that can reproduce previous faults should pass first in cases where the error snapshot fails, and only after the snapshot has been confirmed as fixed. It should also be checked to ensure that it does not reject other known solutions. A successful pass can serve as a regression protection. **The same test generated for this fix cannot alone prove the effectiveness of this fix.** Whether it can prevent subsequent independent problems determines the extent of its role in future acceptance tests.

### Minimum state to retain

| Record | Generator and saved content | Who can make changes? |
| --- | --- | --- |
| Job Opportunities | The host should record the original work, its context, version history, reasons for inclusion or exclusion, as well as the probability of random checks. | The agent can propose merges or corrections. The host should add the basis for the corrections, and the original statistics should be retained. |
| Pre-determination | Host saves the visible input version, candidate and baseline, prediction or vacancy information, rating and stop rule versions, and budget attribution. | Only subsequent versions can be created after submitting the assignment. |
| External Results | The original executor independently writes about check identities, snapshots, execution status, results, and observable costs. The results can be delayed. | Corrected results are added as new records, and the affected conclusions are recalculated. Candidate submissions of reported success instead of execution results are prohibited. |
| Capability Version | Purpose of group maintenance, counterexamples, evidence references, and dependencies. The host records the current applicable scope and rollbackable versions. | Candidates can be freely created and improved, but users cannot modify the history or obtain additional permissions. |

Kavo has already [saved the transaction](../../../ext/kavo-native/src/store.rs) and [issued a receipt](../../../ext/kavo-native/src/store/records/receipts.rs). The receipt is used to determine the relationship between a particular request and the conversation, as well as the possible delivery status. However, this cannot be used to determine the test's success. It is recommended to record the local evaluation status on the native side first, to avoid modifying the editable conversation snapshots during the acceptance process. The [restoration logic](../../../components/workspace/history.ts) only displays the settled summary. If the work is interrupted, the existing results can be checked according to the original work. If it cannot be restored, it is marked as unknown. Follow the [approval constraints](../../subsystems/APPROVALS.md) and [convention for unknown results](../../ARCHITECTURE.md#adr-007-unknown-outcomes). No automatic resending, proxy approval, or thread switching will occur.

The execution candidate process does not have access to the acceptance repository, external network, original working directory, or the full Git history. It can only read inputs that are explicitly delivered. The generated checks and executors are placed under different permissions. [Existing test isolation](../../DEVELOPMENT.md#test-isolation) protects the daily repository and accounts, but it cannot independently handle the isolation of untrusted code. If any participant has the right to modify this execution environment, the results can only be used for internal diagnostics. When the permissions are revoked, the collection and distribution are stopped. Materials are removed according to the project deletion agreement. The ability to verify the source is lost, and the items are returned for verification.

### Passing on only proven results

Following the [Experience-Based Retrieval](AGENT-EXPERIENCE.md#budget) approach. For the context of the next member, only one behavioral recommendation relevant to the current task, instructions on when not to use it, the callable version, and necessary evidence references are added. Audit records are kept locally. In the example, the “Common Changes Prediction is sensitive to the starting point of rotation; it is not used to change the execution order” is automatically shared, and the “Comparison of the first failure position of the original independent test” is automatically initiated. This way, even if no winner is selected in a single experiment, the entire team can avoid making the same mistake once again.

The first version only serves for silent records, comparisons, and regression. There are already internal options within the existing license that are reversible. For example, the next candidate to be verified can be automatically updated. Any changes related to the actual workflow must meet the requirements of the original license and independent proof of benefits. In cases of value conflicts, the group can continue to find observations to resolve the conflicts. Daily operations continue as usual, and there is no requirement for users to propose new issues.

<a id="papers"></a>
## External evidence and scope

**The self-designed exercises will first go through the environment check.** A self-testing study allowed the model to generate Python programmatic problems and predict their outputs. When both the problem generation and problem-solving processes used execution results for scoring, only those problems that could be executed and had identical results twice were considered. The verification accuracy was 71%. When all solvable problems were included, the accuracy was only 0.2%. When outputting results in a language with strict constraints, the degradation is much smaller. Kavo can first confirm that new problems can be reproduced in isolated copies. Real problems that cannot be reproduced remain in the work records, and they are listed separately as unverified. [Survive or Collapse, Section 2.3, and Table 1](https://arxiv.org/pdf/2605.22217#page=5)

**The work that is overlooked may change the winner.** In an experiment where 100 simulated decision-makers each handled 500 cases, it was observed which results were influenced by previous decisions. When hidden factors affect both decisions and outcomes, focusing only on cases with results can lead to an underestimation of the failure rate. Some estimation methods even place systems that perform worse in reality ahead of others. If Kavo only reviews after an agent’s reminder, it is impossible to detect missed detections during periods of silence. All opportunities should be recorded first, and unremembered items should be randomly checked within the authorized scope. Parts without comparable evidence cannot be guessed by the model. [The Selective Labels Problem, Section 5.1, and Figures 3 and 4](https://www.cs.cornell.edu/home/kleinber/kdd17-selective.pdf#page=7)

**Changing the model may still lead to errors in the judgment.** On 1,000 natural language inference questions, all 9 judges from 7 model families got 51 questions wrong together. Error correlations suggested about 2.18 effective independent votes. This depends on the questions and judges. Kavo can use tasks with independent conclusions to identify members who often fail together. For another check, change evidence sources first, for example by reopening the app instead of reading the patch. [Nine Judges, Two Effective Votes, Table 2 and Figure 1](https://arxiv.org/pdf/2605.29800#page=5)

**Even just by looking at the total score, one can gradually get used to the exam questions.** Ladder research uses 4,000 tags, with feedback scores being adjusted based on these scores. Submitting results based on these scores can make the public performance seem like progress, while still remaining close to random guesses for the other 8,000 tags. Only new scores are published when they significantly exceed the previous best score, thereby reducing the bias in this experiment. During Kavo debugging, the complete differences between old and new versions can be provided. Formal acceptance requires a limited number of feedbacks and detailed descriptions. Questions that have been used for revision are considered as part of the return, and will be handled separately in the next version. [Ladder, Section 5.1, and Figure 1](https://proceedings.mlr.press/v37/blum15.pdf#page=7)

**The final revenue should be measured based on actual tasks.** METR randomly assigned 246 tasks from 16 developers to categories allowing or prohibiting the use of AI. Participants estimated a 20% time savings, while the study found that allowing the use of AI actually resulted in a 19% increase in time. The results were limited to tools from early 2025 and developers familiar with these projects. Kavo can verify optional alerts by randomly deciding whether to display them within the existing authorization framework. By comparing the total time spent and the amount of rework in the original groups, tasks that were not adopted can be retained. The original security checks continue to be performed in both groups. [METR, Figure 1 and Section 3](https://arxiv.org/pdf/2507.09089#page=2)

<a id="repeat"></a>
## Appendix · Reproduction and limitations

Both sampling and scoring involve English-based single-request processes, with independent contexts. The local Ollama model, `gpt-oss:20b` (`9ba9cc2b4e02`, low), and `qwen3.5:9b` (`6488c96fa5fa`, disabled), have a temperature of 0. The request seeds are 42 and 6,144, respectively. The two models have overlapping roles, and independent requests should not be considered as separate evaluations. The recommended model is generated from the same request by Qwen, and its performance may be relatively weak. The interface and purpose provided by the dialogue are examples of items such as file names, which are only for reading by the local playback process as needed. The fifth version of the scoring tool uses a random seed of 42 for 20 questions, and the random seed for this program is not fixed during the Git playback process. The program generated by the model may not be identical.

Below is the equivalent calculation based on the logic used in this generation. The calculation rules remain unchanged after final approval, facilitating verification of the results. This does not involve re-requesting the model, starting an isolated environment, or verifying actual user benefits. Execute the script from the root directory of the repository using `rtk proxy python3`. It requires the presence of Git history and a Python 3.8 or higher version of the standard library on the local machine.

The first four lines represent the originally scheduled rotations, two additional starting points, and all evaluations followed by learning. In each line, the values inside the parentheses represent the evaluation numbers, the hit rate of the old version, the silence rate of the old version, the unique occurrence rate of the new version, and the unique occurrence rate of the old version. The next four lines provide the single-item error rate, the probability of selecting at least one item from 20 independent items, and the single-item detection rate when the true success rate is 65%. The last line contains the results calculated from the analysis of the fifth version. In the `i`-th iteration, the new version won `w` times. The posterior probability can be expressed as the product of the `w+1`-th and `i−w+1`-th smallest values among the `i+1` independent uniform samples. After sorting, check whether the number of items from the new version in the first `i+1` items is at most `w`. This leads to the combination formula in the code.

```python
from collections import Counter
from math import comb
from subprocess import check_output

def git(*args):
    return check_output(["rtk", "proxy", "git", *args], text=True).splitlines()

ids = git("rev-list", "--reverse", "--first-parent", "b4f27919df0d9d8e91f63eebdcc240d396874fa6")
events, catalog = [], []
for i, rev in enumerate(ids):
    paths = (git("diff", "--name-only", "--no-renames", ids[i-1], rev)
             if i else git("ls-tree", "-r", "--name-only", rev))
    events.append((i, paths, catalog))
    catalog = sorted(x for x in git("ls-tree", "--name-only", rev) if x.endswith(".test.tsx"))

def replay(shift):
    freq, last, rows, seen = Counter(), [], [], False
    for i, paths, prior in events:
        if not any(not x.endswith(".test.tsx") for x in paths):
            continue
        phase = (i + shift) % 3 if shift < 3 else 2
        if phase != 0:
            old = last[0] if last else None
            new = max(prior, key=lambda t: freq[t]+2*(t in last), default=None) if seen else None
        y = sorted(set(prior).intersection(paths))
        if phase != 0:
            assert old is None or old in prior
            rows.append((old in y, new in y, old is None, new is None))
        if phase != 1:
            freq.update(y)
            last, seen = y, True
    return (len(rows), *map(sum, zip(*rows)), sum(b and not a for a,b,_,_ in rows),
            sum(a and not b for a,b,_,_ in rows))

for shift in range(4):
    print(shift, replay(shift))

def cross(mode, m=1, p=0.5):
    live = {0: 1.0}
    for i in range(1,101):
        nxt = Counter()
        for w, q in live.items():
            nxt[w] += q*(1-p)
            nxt[w+1] += q*p
        for w in list(nxt):
            if mode == "E":
                hit = 3**w >= 20*m*2**i
            elif mode == "beta":
                r = i+1
                hit = 20*sum(comb(r,k)**2 for k in range(w+1)) > 19*comb(2*r,r)
                hit = hit and (m == 1 or i == 100)
            else:
                hit = (mode == "peek" or i == 100) and 20*sum(comb(i,k) for k in range(w,i+1)) <= 2**i
            if hit:
                del nxt[w]
        live = nxt
    return 1-sum(live.values())

for mode,m in [("fixed",1),("peek",1),("E",1),("E",20)]:
    q = cross(mode,m)
    print(mode,m,q,1-(1-q)**20,cross(mode,m,0.65))
print("beta",cross("beta",0),cross("beta",1))
```
