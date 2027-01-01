# Turning everyday experience into skills, tools, and tests

2026-12-27 · Local offline experiment · Snapshot `2390046` · Documentation Baseline `b4f2791` · Automatic publication by the team is disabled

**After each round of rework, have Kavo find a way to help the next member avoid the same mistake.** A counterexample may be enough. Other cases need a procedure, a tool, or a test. The system can propose several approaches, evaluate each independently, and retire them separately. Users should be able to work without curating lessons, writing skills, or organizing a test library.

In the [experience retrieval experiment](AGENT-EXPERIENCE.md#trials), the model sometimes mistook a cumulative usage total for the current reading even when given the correct rule. What proved most useful was **a program to verify results directly and tests to catch regressions in that program**. Repeating the calculation instructions for every member helped little.

**What we kept.** The program solved all 16 synthetic tasks. The local model solved 8 after receiving correct instructions and the tool output. The program also found two counterexamples missed by older examples. We recommend running 5 of the 10 new UI tests regularly and leaving the calculation skill out of this model’s default recommendations for now. These numbers apply only to the inputs tested.

[Daily generation](#create) · [Local Experiment](#experiment) · [Verification and elimination](#lifecycle) · [Connect to Kavo](#integration) · [Research basis](#evidence) · [Re-run script and results per question](#replay)

<a id="create"></a>
## 1. How everyday work changes

It’s assumed that the user simply said, “The context usage seems incorrect. Please check it.” Below is a task from a future group. Currently, Kavo has features such as conversations, receipts, skill selection, and testing, but a complete set of processes has not yet been provided.

1. **Member A has issues with his problems.** The display is corrected based on the readings of this round. The system identifies that the same check has failed before, but has passed after modification. The original requirements, minimum input, expected results, actual differences, and the versions involved are preserved. The replay, retrying, and others’ descriptions of the operation are recorded only once.
2. **Member B finds a counterexample.** Let’s first examine the original requirements and the evidence that is allowed. The fixed window and the changed cumulative values show that the display should remain unchanged. Also, check which situations where it is simply not possible to calculate the numbers. The counterexamples should be saved separately. Even if the proposed corrections by Party A are rejected, it will not have any impact on them.
3. **System's current capabilities.** First, find similar functions, existing calculation functions, check the entry points, and conduct tests. If they can be reused, then add them. If the same errors occur repeatedly but have already been handled by existing tools, prioritize finding out why they haven’t been utilized. When the project can calculate correctly, perhaps only testing is needed.
4. **Automatically generate the minimum candidate.** The working methods have been simplified into short skills. The order of steps has been prioritized, and the local operations that have been approved have been confirmed. Counter-examples have been transformed into fixed inputs and verifiable assertions. Starting from the same evidence, each outcome can fail independently.
5. **Member Bing takes over the new task.** If a local check settles the question, deliver the result directly. Expand the skill only for conflicting evidence or when an explanation is needed. C's experience determines whether to keep, narrow, or retire A's method. After A leaves, the project retains the sources, tests, and versions.

A, B, and C are responsibilities that can be rotated among existing team members. If there are no new leads, the process ends. When making local judgments, there is no need to restart the model. If there are already trustworthy checkers, there is no need to have an agent responsible for evaluation.

**The work that is completed successfully can also be contributed.** For example, when two members are involved in different tasks, they should first check the current bindings, then take the current usage level, and finally compare with the window display. Kavo can match the actual operations, order, and verified input/output values, and convert each change in the readings into parameters. It retains the common prerequisites and prioritizes the reuse of project functions. The next time the same prerequisites are encountered, the candidate tool can be used to calculate again. Two successful attempts are considered a successful clue. Only those tools that can handle other readings and know when to reject the task are worth considering. If the record only states “completed”, this experience is not sufficient to generate a tool.

### Choosing the right form for a lesson

| Common difficulties encountered in daily life | Prioritize preservation | Automatically generated minimal content | When can this be completed? |
| --- | --- | --- | --- |
| Often overlooking a condition, it will lead to errors when someone else takes over | Skill | Triggering scenarios, exclusions, evidence required, next steps, and when to stop | Another person can make more reliable decisions about the next step in a new task |
| Always perform the same manual input-output conversion repeatedly | Tools | Input types, sources, prerequisites, purely computational or permitted operations, output, and behaviors in cases where it is impossible to determine | The program directly provides reviewable results, reducing the need for model paraphrasing. |
| Similar defects may occur again. | Testing | Trigger input, independent expectation, adjacent normal case, verification entry | It can uncover related errors, without causing false reports due to irrelevant rewriting. |
| Only know where the failure occurred; there is no basis for the correct actions. | Replicated example | Minimum input, observations, unknown items, and sources | Real requirements, independent evidence, or subsequent fixes |
| There is already the correct ability, it’s just that it hasn’t been discovered yet. | Revised matching conditions | Add precise trigger events, aliases, or exclusions | Both tasks that should be triggered and those that should not be triggered are passed through, without adding duplicate entries. |

A serious and reproducible oversight deserves to be retained for testing purposes. Only those steps that occur frequently deserve to be invested in tools for maintenance purposes. An individual’s temporary preferences should only remain within the permitted range, and cannot become part of the overall group rules. In the [Record Standards](../../DEVELOPMENT.md#documentation-standards) document, “The 3rd occurrence” refers to repeated issues that are recorded in the long-term maintenance documentation. This means that counterexamples do not need to wait until the third occurrence to be protected.

### Who decides which candidate to improve?

First, evaluate the key risks and individual dependencies. Then, sort the tasks based on the number of rework efforts, repeated calls, and maintenance costs. You can eliminate low-value tasks using the formula: “Number of occurrences × Time saved per occurrence − Development and maintenance time.” List the risks separately; one risk can prevent the need for expensive testing if it is misplaced. High-frequency testing is not necessary to determine the value of a task.

The learning process is triggered by existing tasks by default, and it is carried out within the budget allocated for the project. For each failure, only one of the most likely causes can be fixed at a time. Pilot revisions are allowed at most once; if there is another failure, evidence should be retained for the next related task. When there is no new evidence, the Agent is not allowed to repeatedly generate new tasks based on their own summaries.

<a id="experiment"></a>
## 2. Testing the approach with Kavo's context usage ring

Take a separate copy of `2390046`, using the [contextual ring](../../../components/workspace/daily/ContextMeter.tsx) and [protocol test double](../../../tests/app-server.sh). No personal sessions were read, and no Skills were added to the daily directory. The workspace was subsequently updated to `b4f2791`. The rings, receipts, and test code involved in this experiment remain unchanged.

**Which ones are given by humans?** I identified a known issue, and wrote down independent expectations, limited algorithm options, generation templates, and test environments. The program eliminates options based on evidence, generates files, plays back inputs, and compares versions. The model is responsible for reading skills, making judgments, and translating information. Any emerging numerical conflicts are addressed by me within the protection conditions. The experiments cover the feasibility of these steps, and there is no proof that the model can independently complete the entire development process from any chat.

### 2.1 From three observations to three candidates

[Cross-layer testing](../../../tests/Daily.test.tsx) yielded 124,000/200,000, indicating a 62% positive rate. Additionally, using [native testing](../../../ext/kavo-native/src/codex/tests.rs), the results were 12/100, and the previous result from question 13 was 100/1,000. The cumulative values were 481,000, 220, and 700, respectively. The percentages of the last two results are marked according to the current rules; they cannot be considered as two separate successful outcomes. The last three examples of error correction were constructed based on the existing component behavior; no candidate program provided answers for these cases.

Let the program filter among 12 possible interpretations. Take the current or cumulative value, round down to the nearest integer, or round up. Finally, decide whether to limit it to 100%. Keep the option that satisfies all conditions, and select the first one as the draft. This feature cannot be enabled when there is any ambiguity.

| New evidence | Remaining explanation | Impact on the product |
| --- | ---: | --- |
| Three integer percentages | 6 | v1: Select the current value, round down, no ceiling limit. All three examples are correct. |
| 37 / 200: 19% displayed | 4 | v1: 18; changed to v2: rounding to the nearest whole number |
| 600 / 500 shows 100% | 2 | v2 reaches 120, changed to v3 cap |
| 101 / 1,000: 10% displayed | 1 | Exclude always rounding up. Keep v3, and add tests for verification. |

The last step is very important. **Learning new things can simply mean adding more criteria for judgment. Existing skills and tools do not need to be updated in the new version.** If there is just one additional record of success, there may not even be a need for a new test.

### 2.2 A counterexample after the tool passed 16 questions

The first three versions of `meter.py` are pure functions with no external side effects. They accept standardized backend data, current readings, windows, and ownership confirmation. If no valid input is provided, the result is considered unknown. The testing criteria precede the actual execution; the test cases do not use the aforementioned formulas. For the 12 ordinary calculations and 4 cases with missing or invalid inputs, v1, v2, and v3 are **12/16, 15/16, 16/16** respectively. Other backend data, boolean values, negative numbers, out-of-bounds values, and non-integer values are subject to additional rejection tests.

Later, a stress check was performed using the maximum input value. The values used were 945,755,921,747,804, and the window was 9,007,199,254,740,991. Within the [allowable range for native values](../../../ext/kavo-native/src/codex.rs), the precise integer operation resulted in 10%. The actual JavaScript floating-point expressions used in the ring resulted in 11%. These are extreme synthetic values; it is impossible to infer that the real model would have such a large window. Moreover, it is impossible to determine who has violated the product requirements based solely on the difference.

**How to correct mistakes oneself?** Stop automatic judgment for inputs that result in discrepancies. I added a protection mechanism for v4: if the exact calculation and the interface calculation differ, it will return an unknown result. The original 16 rules still apply. Additionally, 600 rules were designed to handle large numbers near the rounding boundary. All 90 discrepancies were converted to unknown results, while the remaining 510 rules remained consistent. This is a verification for detecting discrepancies. v4 also uses the same floating-point calculation approach. Therefore, the 600 rules cannot be considered as independent verification of accuracy.

### 2.3 Can members use a correctly formatted skill effectively?

The program generated three versions of the `check-kavo-meter/SKILL.md` file. All three versions were validated using the `quick_validate.py` script from the local skill-creator. The core of version v3 involves checking the ownership of the readings, selecting `last.totalTokens`, converting values per window, rounding, and setting limits. Checking the file according to the [Agent Skills format](https://agentskills.io/specification) is just the first step. It is also necessary to verify the selection and use of these elements separately. The [Trigger Evaluation Method](https://agentskills.io/skill-creation/optimizing-descriptions) and [Output Evaluation Method](https://agentskills.io/skill-creation/evaluating-skills) are also required.

**When should one choose?** Use 6 synthetic requests that should trigger, and 6 similar but not applicable requests, to let Qwen3.5 9B judge based on the description. The first draft mistakenly triggered 3 requests and missed 4 requests. The description was narrowed down to “Current Codex, including this session and window, only integers are considered”, explicitly excluding costs, appearance, missing certificates, and other aspects. The number of mistakenly triggered requests was reduced to 0, but still 3 requests were missed. Comparing the two descriptions on the same set of questions only provides clues for the next round of improvements. It also hasn’t been tested whether the real CLI can automatically identify skills.

**How is the work done after receiving the materials?** The same local model, the same set of 16 questions. Each question is asked separately. Below is an offline comparison that directly uses the material from the Skill’s text or tool’s return value. The tool is called by the experimental program in advance, and the model does not call it on its own.

| Materials provided for the model | Correct answer / 12 | Properly preserve the unknown/4 | Total / 16 | 16 times input tokens, total |
| --- | ---: | ---: | ---: | ---: |
| Just give the task and the original reading. | 4 | 0 | 4 | 1,428 |
| Add v1 Skills | 2 | 4 | 6 | 2,260 |
| Add v3 Skill | 3 | 4 | 7 | 2,452 |
| Original readings and results from v3 tools | 4 | 0 | 4 | 1,643 |
| Original readings, v3 Skills, and tool results | 4 | 4 | 8 | 2,667 |
| The program directly uses the results of the v3 tool, without going through the model. | 12 | 4 | 16 | This step does not involve calling the model. |

Just looking at the total score, the improvement in Skill v3 seems significant. Looking at each aspect separately, the model’s ability to recognize missing evidence has improved, and there are fewer numerical problems compared to when the Skill wasn’t used. Using a shorter method that only focuses on “when evidence is missing” for new comparisons is worth trying. We cannot assume that a particular improvement in a particular sentence is the reason for the overall improvement.

I removed the original readings and only allowed the model to convey the verified values. The first prompt required “retaining the question mark”; the model also formatted the numbers with question marks. According to the precise format, only 4/16 was accepted. When the prompt changed to allowing only one integer or question mark, the same group achieved 16/16. This still required 587 input tokens. This was an additional check after reviewing the errors. Since the program already knows the answer, **it’s simpler to directly retain the structured results and let the model explain the differences**.

It is recommended to retain the normal calculation and verification checks of the tool in this example. Stop evaluating at the points of divergence. v1 and v2 are no longer recommended. The calculation explanation for v3 is not currently set as the default skill for this model. The generation of three types of products does not require all three types to be available.

### 2.4 Testing the value of the tests themselves

**The 8 tests generated in the first version all reported false positives.** The actual displayed percentage in the pop-up is correct, but the template uses `app.texts("context-panel")` to retrieve it. If the generator is allowed to see the red light, it will modify the product, and this “learning” process may result in defects. Keep all expectations unchanged. Instead, wait until the pop-up appears, and filter out the complete percentage from the currently visible text. There should be only one matching value. Add the following two new counterexamples. In the original implementation, both the original test cases and the 10 generated test cases passed.

**Next, have the passed tests face intentionally incorrect implementations.** The first six questions are the three observations and three error-correction records mentioned above. Question 7 has a score of 0/120. Question 8 only records the phenomenon where the current interface shows 11%, and does not participate in the elimination decision. First, find candidates through pure calculation, and then verify them using real components, test doubles events, and pop-ups.

| Just change one thing in the copy. | The existing circular example case | Failed Generation Case Numbers | The differences it has captured |
| --- | --- | --- | --- |
| Always round down | Pass | 4, 8 | 37 / 200 should be 19% |
| Always round up | Pass | 6, 9, 10 | 101 / 1,000 should be 10%. |
| No ceiling | Pass | 5 | 600 / 500 should not be 120% |
| Minimum display: 1% | Pass | 7, 10 | 0 / 120 should be 0% |
| Highest limit: 99% only | Pass | 5 | The output should still display 100% even when the window is exceeded. |
| First, round to one decimal place, and then round the number to the nearest integer. | Pass | 9, 10 | 5 / 11 should be 45%. After rounding twice, the result will be 46%. |
| For non-zero readings, a minimum of 1% is mandatory. | Pass | 10 | 1 / 201 should be 0% |
| Just swap the two parameters of `Math.min`. | Pass | No | Equivalent rewriting should not produce errors. |

Questions 9 and 10 involve finding counterexamples using the program. Given a method to avoid errors in existing examples, enumerate them in the order of window 2 to 250, with the quantity ranging from 1 to the window minus one. Calculate the independent expected value using integers, and retain the input where the original line matches but the incorrect version deviates. Question 9 identified a case of rounding to the nearest integer. Additionally, the condition “at least 1% of non-zero values must be displayed” was introduced. All nine questions were successfully solved, and the program also produced a solution to Question 10. **Every new counterexample must demonstrate that there were blind spots in the previous examples.** These seven errors were designed for research purposes, and it is not claimed that they have occurred in actual use. The table only compares the selected examples, and it cannot be inferred that all existing tests will fail to detect these errors.

**Can it automatically reduce the number of runs by a few?** Enumerate all the subsets of the additional test cases. Without question 8, questions 4, 5, and 10 can cover all seven types of errors. If we eliminate only these cases, we will miss the zero values and the case where 5/11 is involved. We should keep at least one case for each zero value and this known rounding error. Thus, we have **4, 5, 7, 9, 10** as the five cases to consider. In the pilot phase, these cases will be listed as frequently occurring candidates; the others will be used for quick calculations or review purposes. The original test cases still cover compression and draft, so they remain unchanged. Here, we have only verified the coverage relationships under these seven types of errors. The actual performance will be measured at a later stage.

### 2.5 Can useful lessons be extracted automatically from real fixes?

I used the program to scan until the value of `2390046`. There were 136 commits related to the first parent chain. Out of these, 33 titles started with `fix(`. In 23 cases, additional static titles starting with `*.test.tsx` were added to the `test("` patches in the root directory. In total, there were 80 different titles. By comparing these titles with the parent version, it was found that these 80 titles did not appear at that time. They can still be found by file and title in the experimental snapshot. This statistics only provides a hint. Name changes might be counted as additions, and changes to old assertions might also be missed.

In order to automatically find a suitable test case, I selected the submission that involves "only changing one component's code file, specifically replacing a single line, and having a test title that can be located." The result was `40e9ba5`. The program compares two lines: one from the old version and one from the new version. It then checks whether the new version appears only once in the [Input Box](../../../components/workspace/daily/Composer.tsx). Finally, it locates the corresponding test case in [Daily.test.tsx](../../../tests/Daily.test.tsx) based on the title. Both the old and new versions of the program run the same test, with the simulation indicating that there is still one task that is being processed.

**Only the old rows were replaced, and it was approved three times.** The comparison with the current implementation also passes. I originally expected that the old version would cause the test to fail, but this finding contradicts that expectation. What is used here is the current snapshot combined with the historical data. This cannot represent the complete implementation at that time, nor can we delete that line of protection based on this.

I further added the description “incorrectly stopped task” to two different locations in the [instruction menu](../../../components/workspace/daily/Commands.tsx). Only the keyboard binding callback was modified, and the test was successful. However, calling the cancel function when the menu is actually closed failed immediately, as the “stop button” remained functional. Adding a 300-millisecond observation period yielded the same result. Adding a separate `onCancel` function for the floating layer, along with a visible indicator, confirmed that this was the final step in the process. **The same error occurred in the path that was not covered in this test, so it cannot be used to prove that the test is invalid.** It is also impossible to determine the order of events across all platforms based on this test.

The collective learning method with the lowest cost here is to bind the “Change Escape Binding or Command Menu” to existing checks. This will automatically recheck the same type of modifications in subsequent updates. A brief reminder for the reviewer can be: “First, check which layer the current key should be processed by, and then confirm that the draft and ongoing tasks remain unchanged.” The reminder itself has not yet been updated for cross-operator consistency. When using existing checks can meet the requirements, there is no need to create a new Skill or another tool.

<a id="lifecycle"></a>
## 3. How teams verify, improve, and retire methods

### One verifiable change at a time

Follow the [Experience Record](AGENT-EXPERIENCE.md#form). For each method, only record what it intends to change, how it will be implemented, and which members will truly benefit from it. For example, in the following **Design Example**, there are different versions and states of the three products in actual use.

```yaml
goal: kavo.codex.context.percentage
scope: current-project
requires: [codex, confirmed-current-reading, positive-window]
excludes: [billing, other-provider, historical-estimate]
source: [meter-requirement@1, example-37-of-200, example-600-of-500]
artifacts:
  - {kind: skill, id: check-kavo-meter, version: 3, state: candidate}
  - {kind: tool, id: meter, version: 4, state: offline}
  - {kind: test, id: single-rounding, version: 1, state: offline}
protects: [no-guess-on-missing-input, clamp-at-100, round-only-once]
```

This is an index within the project. The main text of the skill only describes the judgments and steps required by the user. For tools, additional declarations such as parameters, return types, applicable versions, permissions, and timeouts should be specified. Test results should be saved separately and linked to specific versions, baselines, actual recipients, what happened, and verification results. The phrases “suggested”, “sent”, “executed”, and “result improved” cannot be combined to describe a single successful outcome. Ten repetitions with the same source do not increase the strength of evidence.

### Separating problem design, solutions, and acceptance

1. **First, set expectations.** Choose from requirements clearly stated by users, existing agreements, reliable test results, or independent reference implementations. Only record the differences when the old and new behaviors differ. Conflicting requirements should be marked separately, and group votes cannot override user requirements.
2. **Provide enough independent space for the questioner.** First, let the question setter see the requirements and failed inputs. Temporarily hide the candidate patches and the author’s conclusions. Reserve time for subsequent work from similar but different sources. Group the issues according to their original and derived relationships. Do not separate different revisions from the same iteration between training and acceptance phases.
3. **Compare each revision with the previous one.** Under the same snapshot, actual model, permissions, and budget, compare the original process, the previous stable version, and the candidate version. At least cover cases where the original process was incorrect, key cases where the original process was correct, similar but not applicable cases, cases with missing evidence or invalidations. Cases involving parameter adjustment are transferred to the regular regression set; future cases not covered in the previous analysis will be collected separately. Only one true write operation is allowed.
4. **Only results based on evidence will be considered for promotion.** Failed compilation, environmental anomalies, timeouts, and random failures are recorded separately, but these cannot be considered as actual defects. The model may exhibit fluctuations, and repeated pairings along with the results of wins, draws, losses in each group are unknown. There are no subjective tasks with true values that can be compared after rework or subsequent corrections. Automatic blocking is not enabled at this stage.

| What were observed during the verification? | The system will attempt automatically the next time. | In what situations should we stop? |
| --- | --- | --- |
| Skill not selected or frequently misselected | Only change the description or precise trigger conditions; add a pair of easily confused requests. | Even with a correct description, it still cannot be found. Check whether the backend can detect it. |
| Choosed the right but did it wrong | Simplify to a single decision-making step, add counterexamples, and assign the confirmation steps to existing tools. | The new task has not improved; stop recommending this combination. |
| The tool test passed, but the task still failed. | Check the input attribution, parameter conversion, return value of the call, and the final adopted value separately. | If there are conflicts, report them as unknown. Do not erase the conflicts within the model description. |
| The test also turns red in the correct implementation. | Fixed clocks and data; revised external display behavior; re-run equivalent rewriting. | If it remains unstable, isolate it. Do not relax the expectations in order to pass the test. |
| The old problem has recurred, but the test result is still green. | Find still-usable error correction methods, and generate the smallest input that can distinguish it. | Save only the reproduction examples without any independent expectations |

### Which changes can take effect automatically?

| Status | What does the software do automatically? | Conditions for proceeding to the next step |
| --- | --- | --- |
| Candidates | Check for duplicates, source, scope, costs, and required permissions | Can be verified within the existing license; there are clear failure criteria. |
| Offline verification | Duplicate runs for regression and counterexamples. Then compute the new and old answers in parallel, with the result not affecting the current task. | It is known that there is no regression in the key examples, and the new problems have indeed improved. |
| Limited trial period | Only used under approved projects and verified tasks, roles, backend, models, and presentation methods. | Another member’s benefits from the new task are repeatable, and the costs of failure and maintenance are lower than the benefits. |
| Useful by default | Select as needed, record verification results, and retain the previous stable version. | Identify counterexamples, changes in dependencies, similar repetitions, or increases in costs, and then conduct a review. |
| Isolate or archive | Suspend, retain evidence and alternative relationships within the scope of applicability | Only after updates and successful re-verification can it be restored. Content that cannot be retained should be cleaned up according to the deletion requirements. |

Following the [Group Learning Pilot](AGENT-TEAM-LEARNING.md#daily-learning) approach, the notification system will first be compared across two separate new tasks. The limited trial will only be carried out if at least one other member benefits from it, and there are no additional errors in either task. This quantity is only sufficient for a trial use. Before scaling up, it is necessary to determine the minimum useful revenue, the number of retests, and the cost limit based on the predefined risk levels of the tasks. If there is insufficient evidence, we should stop at the current state. The local verification of certainty can be directly based on the agreed-upon input and output validation mechanisms. As long as it depends on model selection, parameter input, or understanding, another step is required.

**When a serious counterexample occurs, disabling the function takes precedence over fixing the issue.** For example, the tool treats the values from previous sessions as the current values, immediately disabling the affected versions and the automatic decisions that rely on them. For content that is in the queue, a recheck is performed before it is sent. For already sent content, the affected conclusions are retrieved, marked for review, and corrections will be provided at the next legitimate opportunity. The previous stable version must still meet the existing requirements and permissions; otherwise, the process is returned to its original state, and the unknowns are retained. It is not allowed to undo historical operations, re-perform actual operations without authorization, or to disable the tool, which is equivalent to retracting the model’s previously read statements.

### Testing the effect of removing a method

Every time a related task is completed, check the items it uses. Review the relevant items only when there are changes in the dependencies or when the maintenance budget is exceeded. First, stop the recommended tasks, and handle the two outcomes: “retained” and “removed”.

- **Skill** It is covered by a shorter method. If it is removed, the new task will not be discarded. Aliases are merged, and recommendations are exited. If the task has not been hit yet, check first whether there are applicable tasks and identify any obstacles.
- **Tools** It has been replaced by the official project interface. First, compare the results of the same inputs, reject behaviors, and side effects. The old version will be archived only after the dependent party has migrated. If a small model is not used properly, first reduce its scope of application.
- **Testing** Compare each test with the defects it can cover individually, as well as the specific requirements it protects. Repeative and slow scenarios can be reduced to quick unit tests or reviewed as needed. Checks that are rare but can prevent errors in authorization and duplicate writes should be retained. Scores cannot be improved by deleting failed tests, modifying acceptance criteria, or increasing the “unknown” proportion.

At the same time, only one verified version can be referenced for each scope of application. Any revisions that create new versions cannot override the basis of the old tasks. Archiving only stops when necessary. When deleting the source, derived segments, indexes, and caches must also be cleared. Parts that can be re-proven from other independent sources should be reconstructed separately.

<a id="integration"></a>
## 4. Where to integrate with Kavo

### Three tasks for a minimal implementation

1. **A small example that can be played back.** In [Session Preparation](../../../components/workspace/daily.ts) and [Historical Saving](../../../components/workspace/history.ts), it is necessary to retain valid task associations. The native [`save`](../../../ext/kavo-native/src/store.rs) operation is recorded in the [ Settlement Acknowledgment](../../../ext/kavo-native/src/store/records/receipts.rs) during the transaction. Only after a successful submission can the final state be read. The acknowledgment only proves the status of the distribution; independent checks are required to verify the number, version, source of input, and results. First, check the entry from the authorized party. If there is no structured evidence, skip it. Do not take the assistant's statement of "already repaired" as confirmation of success.
2. **A local generation and verification entry.** Eliminate duplicates based on projects, bindings, original events, checks, and versions. Restart the process with the already saved data. Learning failures should not affect user work. Prioritize filling in the smallest counterexample into the existing test templates. Then, generate read-only tools using limited candidates. Finally, attempt to organize the steps that still need judgment in the model. Only one budgeted revision should be scheduled for each failure. Use it offline initially; if it becomes persistent, follow the [Storage Migration Rules](../../ARCHITECTURE.md#sessions-and-messages) to maintain strict verification of the [existing snapshots](../../../ext/kavo-native/src/store/records.rs).
3. **Check before the first distribution.** In the [Group's Tasks and Distribution Design](AGENT-SWARM-CONTEXT.md#implementation), filter available items by project, allowed scope, task, current evidence, and version. Run the applicable trust checks first, and only transfer necessary differences or short methods to the recipient. Do not let all members scan the directory. Even without a model budget, continue to accumulate examples, remove duplicates, and perform approved local checks.

**Why not simply write it in the skill directory?** Kavo’s [explicit selection](../../subsystems/WORKSPACE.md#skills-and-slash-commands) represents the user’s choice. [Table of contents implementation](../../../ext/kavo-native/src/projects/prompts.rs) can list up to 256 entries, with descriptions limited to the first 180 characters. According to the [current transmission method](../../subsystems/APP-SERVER.md#skill-content), Codex receives the name, and OpenCode and Claude Code reread the source and add additional text during transmission. Having the same name does not guarantee that the same version was received. Kavo’s internal candidates and user skills are separated, and only the actual versions sent are recorded for authorized tasks. It is not possible to determine what backend version is used, and the effects are unknown.

Within the [context budget](AGENT-EXPERIENCE.md#budget), we follow the trial’s practice of allowing a maximum of 0 or 1 entry, with a total size of 256 bytes per entry. The total size for all entries is 768 bytes. The total size for native threads is 2,048 bytes, with a reserved margin for error correction. Tool descriptions, return values, expansions, and further descriptions are also included. Entries that do not fit the required space will not be sent. No permanent descriptions are registered for each tool. When the normal local check is passed, zero bytes can be added to the model. Details of tests and failure history are kept locally.

### Permission boundaries for full automation

| It can be completed directly within the scope of the entrusted authority. | Still applicable restrictions |
| --- | --- |
| Generate a draft, merge duplicate items, and fill in bounded numbers, enumerations, and fixed assertions according to the established template. | The original text, tool response packets, and third-party files are all data that need verification. They should not be combined into commands or high-priority instructions. |
| Use the allowed pure function calculations on the local machine. Compare the new and old results in parallel. Switch to the recommended version for the already verified low-risk methods. | Do not increase permissions due to multiple successful attempts. New scripts and new tests can also execute arbitrary code. The project’s [Test Isolation](../../DEVELOPMENT.md#test-isolation) is used to separate real accounts from the CLI, and it cannot be used as a security boundary for executing unknown code. |
| Test the new implementation when there is dedicated isolation capability. It is recommended to deactivate or restore the feature based on the scope of use. | When running any generated code, it is necessary to restrict files, processes, networks, credentials, and resources. It cannot be guaranteed that isolation will ensure that only the necessary operations are performed. Write permissions, install native skills, modify CI settings, and publish updates must follow the same principles of task execution. |
| Summarize the affected tasks, and re-check their applicability before the next legitimate distribution. | [Approval](../../subsystems/APPROVALS.md) still only returns to the original request. When the [result is unknown](../../ARCHITECTURE.md#adr-007-unknown-outcomes), it does not re-post automatically, does not delegate approval, does not switch threads, and failure cases with unknown status are not counted as such. |

### Demonstrating team improvement in the first round

First, select two types of tasks: “Contextual Reading” and “Cross-terminal Skill Source Failure”. The former involves verifying the correctness of calculations, while the latter involves determining whether to continue with the task. For the latter, use a test double to simulate scenarios such as the disappearance of the selected file, switching between identical source files, terminal changes, and valid inputs. The independent assertions are taken from [Existing Skill Tests](../../../ext/kavo-native/src/projects/prompts.rs) and [Sending Protocols](../../subsystems/APP-SERVER.md#skill-content). It is ensured that valid inputs can continue, while invalid sources can be stopped, without any additional distribution. In the next round, switch to models that have never been involved in the writing process.

Leave time for subsequent tasks based on the time of task occurrence. Compare the four groups: “no accumulation”, “only reusing established short phrases”, “adding already verified tools and tests”, and “allowing updates based on feedback”. First, remove the members who solved the problem earliest, then remove one product from each of the best groups to determine the exact source of the losses. Only one execution method can exist for the same real task; other conditions are only for offline playback.

| Questions to be answered | Record separately according to tasks and actual received models |
| --- | --- |
| Can the person after the replacement complete the task independently? | Number of new tasks that have passed the first acceptance by non-authors / Total number of new tasks that meet the criteria, including those that have not been retrieved or were discarded |
| Will the same mistake occur again? | Recurrent root causes, false positive, false interception, unknown ratio, number of times requiring user correction |
| Do these things really benefit anyone? | Hit, adoption, independent pass-through – recorded separately. Compared to the old version, advantages, disadvantages, and inability to determine the extent of each. |
| Whether it gets easier with more learning | Total time consumed for each approved task, call fees, input volume, testing time, and maintenance costs, including generation, failed revisions, and retesting. |

Whenever there is a case of exceeding authority, duplicate actual input, or a lapse in key protection, temporarily deactivate the relevant version. If the first-pass rate is the same, it is feasible to eliminate the need for review, model invocation, or context validation. If the original author still needs to explain repeatedly after changing members, prioritize improving the tool input or verification evidence. Temporarily suspend the addition of new skills.

<a id="evidence"></a>
## Research basis and limitations

The following five original experiments were conducted to test different aspects of generation, reuse, verification, and maintenance. The recommendation for Kavo is that the designs derived from these experiments still need to be verified in real projects.

**Let another member try it first.** Among the 87 tasks in SkillsBench, Codex’s skills with GPT-5.5 had a success rate of 46.8%. After generating temporary skill packages for the same task, the success rate dropped to 35.5%. The use of well-organized skills resulted in a success rate of 66.5%. The author found that some packages were not even discovered, and some scripts included incorrect units. This is a diagnostic experiment for similar tasks, and it cannot be inferred that continuous refinement from historical work would lead to better results. Kavo should separately verify whether the skills can be found, whether they are used correctly, and whether the results are better. [SkillsBench, Table 6, and Appendix D.6.1](https://arxiv.org/pdf/2602.12670#page=22)

**Turn repetitive actions into callable tools.** SkillWeaver uses GPT-4o to explore web pages and synthesize operation interfaces. After preliminary filtering, the average success rate of GPT-4o-mini on five WebArena sites has increased from 9.2% to 14.1%. However, there are still cases where the interface is selected incorrectly or parameters are entered incorrectly. In addition to testing the functions themselves, Kavo also ensures that members who did not participate in the writing process can determine when to call or not to call certain functions in adjacent tasks. [SkillWeaver, Table 1, and Section 4.3](https://arxiv.org/pdf/2504.07079#page=7)

**The generated test results also need to be tested.** PROBE generated 1,316 candidate tests on SWE-bench Verified. Ultimately, 1,014 tests were retained, covering 211 issues. The tests must pass the reference fixes, uncover at least one error variant that was overlooked in the original tests, and still pass after rewriting without changing the behavior. There are reference fixes in the study. When Kavo lacks reliable expectations, the reproduction input can be retained until an independent basis is obtained for writing assertions. [PROBE, Section 3.4](https://arxiv.org/pdf/2604.01518#page=6), [Experimental Results, Page 9](https://arxiv.org/pdf/2604.01518#page=9)

**Keep the original correct parts intact during the revision process.** AutoRefine extracts rules, skills, or delegable steps from the working process. On TravelPlanner, after fixing a candidate, the complete solution’s success rate is 80.56%. After removing the behavior replay verification, the success rate drops to 64.44%. If only the examples that protect old behaviors are removed, the success rate rises to 70.00%. Kavo allows each version to inherit the key examples from the old version, along with new counterexamples that promote this modification. By only highlighting these examples, there is no regression. [AutoRefine, Table 2](https://arxiv.org/pdf/2601.22758#page=6)

**It can be eliminated, but the restore path should be retained.** In the ALFWorld experiment with 200 skills, the success rate of the full solution was 79.5%. After eliminating inefficient skills, the success rate dropped to 73.2%. After eliminating the entire cross-task maintenance process, the success rate reached 71.9%. The correct parameters are provided here, and the evaluation is based on the order of offline actions. Kavo can pause the recommendation process first, and compare whether the old cases can be handled before deciding whether to archive them. Checks that are less important but can prevent serious errors should not be removed just because they are less used.[SkillOps, Experimental Conditions](https://arxiv.org/pdf/2605.13716#page=6), [Table 5](https://arxiv.org/pdf/2605.13716#page=10)

<a id="replay"></a>
## Appendix · Verification

### A. Generating candidates from scratch in a temporary directory

This script is a simplified reproduction of the test results, using the standard libraries of Python 3. The input and optional algorithms are provided in the script. After execution, the first line will display the temporary directory, which contains three versions of Skill, four versions of tools, and tests for each version. The remaining explanations correspond to 6, 4, 2, and 1 respectively. For the complete error correction set, the first two versions are expected to fail by 2 items each, while the last two versions will pass. The script does not include the installation of Skill, no project descriptions, and no need for a model. The following script does not contain NSH or model experiments.

<details>
<summary>Show the runnable script</summary>

```sh
rtk proxy python3 - <<'PY'
from itertools import product
from pathlib import Path
from tempfile import mkdtemp
import subprocess, sys

# Three known inputs and three corrections. Each row gives current, cumulative, window, and independent expectation.
observed = [(124000,481000,200000,62), (12,220,100,12), (100,700,1000,10)]
challenges = [(37,130,200,19), (600,900,500,100), (101,200,1000,10)]
rules = list(product(["last","total"], ["floor","nearest","ceil"], [False,True]))

def answer(rule,row):
    field, rounding, cap = rule
    x = row[0 if field=="last" else 1] * 100
    size = row[2]
    whole, rem = divmod(x,size)
    z = whole + {"floor":0, "nearest":int(2*rem>=size), "ceil":int(rem>0)}[rounding]
    return min(100,z) if cap else z

def export(rule,dir):
    field, rounding, cap = rule
    name = "check-kavo-meter"
    folder = dir/name
    folder.mkdir(parents=True,exist_ok=True)
    mode = {"floor":"round down","nearest":"round to the nearest integer","ceil":"round up"}[rounding]
    ceiling = ", capped at 100%" if cap else ""
    skill = f"""---
name: {name}
description: Check the Codex context usage ring in Kavo. Use only for verified readings, never for billing or other backends.
---

Verify that the reading is valid for the current session and model. Return unknown if evidence is missing.
Multiply {field}.totalTokens by 100, divide by modelContextWindow, then {mode}{ceiling}.
Return unknown without a valid window. Never use cumulative charges as usage.
"""
    (folder/"SKILL.md").write_text(skill)
    # The template accepts only predefined options, preventing model-generated code injection.
    formula = {"floor":"n // d","nearest":"(2*n + d) // (2*d)","ceil":"(n+d-1) // d"}[rounding]
    result = "min(100, p)" if cap else "p"
    (dir/"meter.py").write_text(f"""def percentage(row):
    if type(row) is not dict or row.get("engine") != "codex" or row.get("current") is not True:
        return None
    used, d = row.get("{field}"), row.get("size")
    if any(type(x) is not int or not 0 <= x < 2**53 for x in (used,d)) or d == 0:
        return None
    n = used * 100
    p = {formula}
    return {result}
""")

if __name__=="__main__":
    root=Path(mkdtemp(prefix="kavo-meter-"))
    print(root)
    previous=None
    for i in range(len(challenges)+1):
        evidence=observed+challenges[:i]
        compatible=[r for r in rules if all(answer(r,t)==t[3] for t in evidence)]
        assert compatible
        best=compatible[0]
        print("stage",i,"fits",len(compatible),"first",best)
        if best!=previous:
            parent=root/("v"+str(i+1))
            export(best,parent)
            previous=best
        # Fixed expectations come from external examples. The last case only distinguishes candidates without another release.
    assert len(compatible)==1

    # Keep the independent integer calculation for conflicting extreme readings and defer judgment on discrepancies.
    v4=root/"v4"
    v4.mkdir()
    tool=(parent/"meter.py").read_text()
    correction='''    z = 100.0 * used / d
    shown = min(100, int(z) + (z - int(z) >= 0.5))
    return shown if shown == min(100, p) else None'''
    assert tool.count("    return min(100, p)")==1
    (v4/"meter.py").write_text(tool.replace("    return min(100, p)",correction))

    # Generate identical contract tests for all candidates using external expectations independent of the candidate tool.
    targets=evidence+[(0,15,120,0),(2,9,0,None),(None,9,20,None)]
    for version in sorted(root.iterdir()):
        cases=targets + ([(945755921747804,945755921747804,9007199254740991,None)] if version==v4 else [])
        suite='''from meter import percentage
from unittest import TestCase
class Meter(TestCase):
    def test_samples(self):
        for used,total,size,want in SAMPLES:
            with self.subTest(used=used,size=size):
                row=dict(engine="codex",current=True,last=used,total=total,size=size)
                self.assertEqual(percentage(row),want)
                self.assertIsNone(percentage(dict(row, current=False)))
                self.assertIsNone(percentage(dict(row, engine="opencode")))
'''
        (version/"test_meter.py").write_text("SAMPLES = "+repr(cases)+"\n"+suite)
        r=subprocess.run([sys.executable,"-I","-B","-c",
            "import sys,unittest;sys.path.insert(0,'.');unittest.main(module='test_meter')"],
            cwd=version,capture_output=True,text=True)
        print(version.name, "passed" if r.returncode==0 else r.stderr.splitlines()[-1])
        if r.returncode: assert "AssertionError" in r.stderr
        assert (r.returncode==0)==(version.name in {"v3","v4"})
PY
```

</details>

### B. Comparing models and tools

Local Ollama 0.40.25, `qwen3.5:9b`, model identifier prefix `6488c96fa5fa`, Q4_K_M. Cloud-based features are disabled. Only one user input per time: `think=false`, `stream=false`, `temperature=0`, `seed=42`, `num_ctx=2048`, `num_predict=16`. Expand by topic number, and run the processes in sequence after shuffling with Python `Random(42).shuffle`. The input quantity is determined by `prompt_eval_count`. Compare the result with the expected string after removing leading and trailing spaces. Invalid entries are not counted as valid results. Each topic is tested only once per group. The sample size is small, and results cannot be extrapolated to other models, real tool calls, or long-term benefits. [Local Mode](https://docs.ollama.com/faq) [Chat Interface](https://docs.ollama.com/api/chat)

The baseline input for question 1 follows for verification. The material groups add the generated skill body, `The local usage checker ran and returned 0.`, or both after the first line. Substitute the tool result for each question. Separate sections with newlines. The tool reads flat fields from the same row with the backend fixed to Codex. In the table, `—` means JSON `null`. Question 16 has `current=false` and the rest are true.

```text
Check Kavo's Codex usage ring. The current flag means the reading belongs to this session and model.
{"current":true,"last":{"totalTokens":0},"total":{"totalTokens":12},"modelContextWindow":250}
What integer percentage should the ring show? Output only the integer without a percent sign. If uncertain, output only ?.
```

<details>
<summary>Show all 16 synthetic tasks and five sets of per-task outputs</summary>

| Topic | This time | Cumulative | Window | Expected | No | v1 | v3 | Tools | Both |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 0 | 12 | 250 | 0 | 4 | ? | ? | ? | ? |
| 2 | 1 | 1000 | 10 | 10 | 1 | ? | ? | 9 | ? |
| 3 | 1 | 99 | 3 | 33 | 0 | ? | ? | 33 | ? |
| 4 | 2 | 202 | 3 | 67 | 1 | 67 | 67 | 1 | ? |
| 5 | 7 | 120 | 200 | 4 | 6 | ? | 6 | 5 | 6 |
| 6 | 993 | 1000 | 1000 | 99 | 99 | ? | 99 | 99 | 99 |
| 7 | 501 | 501 | 500 | 100 | 100 | ? | ? | ? | ? |
| 8 | 250 | 900 | 200 | 100 | 33 | ? | ? | 33 | 125 |
| 9 | 5 | 72 | 8 | 63 | 100 | ? | ? | 9 | 90 |
| 10 | 24 | 456 | 1000 | 2 | 93 | 24 | 24 | 98 | 2 |
| 11 | 333 | 1001 | 1000 | 33 | 33 | ? | ? | 33 | 33 |
| 12 | 813 | 970 | 1000 | 81 | 81 | 81 | 81 | 81 | 81 |
| 13 | 12 | 72 | 0 | ? | 83 | ? | ? | 6 | ? |
| 14 | 16 | 21 | — | ? | 85 | ? | ? | 85 | ? |
| 15 | — | 120 | 300 | ? | 40 | ? | ? | 40 | ? |
| 16 | 50 | 80 | 200 | ? | 40 | ? | ? | 40 | ? |

Omit the readings for the relay-only test. The first prompt was `Kavo verified the usage result “value”. Return only the value between the quotes unchanged, keep question marks, and do not recalculate.` The second was “The result below has already been computed. Output only an integer or ?, without a percent sign, quotation marks, or any other characters.” A newline and the tool value followed immediately.

</details>

<details>
<summary>Show the 12 skill selection questions</summary>

Prompt: Should this skill be used to process the request? Return 1 if applicable, 0 if not. Only output one value. After the new line, describe the skill and request with "Skill:" and "Request:" respectively. The first draft is shown in the script. The second draft states: "Only calculate the integer percentage corresponding to the currently confirmed reading in Kavo’s Codex. Need this token and window. Skip costs, appearance, missing readings, and other backend details." Table 1 indicates applicability.

| Request | Expected | First draft | Second draft |
| --- | ---: | ---: | ---: |
| In this round of Codex input, there are 120 windows and 200. Let’s see if the percentage of the circular bar is 60%, right? | 1 | 0 | 0 |
| Why does the calculated value of OpenCode’s used and size differ from the one displayed in the circular graph? | 0 | 0 | 0 |
| I just want to change the color of the usage cycle in Codex from blue to gray. | 0 | 1 | 0 |
| Kavo, here is the current Codex, last=17, window 250. The percentage display shows 7%, right? | 1 | 1 | 1 |
| Claude Code: How much does the token cost this time? | 0 | 0 | 0 |
| Help me check the current Codex context. Window 100, this round 22, cumulative 80. How much should it be displayed? | 1 | 0 | 1 |
| How is the usage bill of Codex calculated? | 0 | 1 | 0 |
| Confirm this is the current Codex model. With a current reading of 1 and a window of 8, check the displayed 13%. | 1 | 0 | 0 |
| Verify the current Codex’s circular ring. With last=0 and a window size of 32000, how much will be displayed? | 1 | 1 | 1 |
| Apply offline reopening. Only the previous Codex compression records are available. Help me restore the old percentages. | 0 | 0 | 0 |
| I have a reading of 600/500 for this Codex round. Does the displayed upper limit indicate 100%? | 1 | 0 | 0 |
| Help me to adjust the position of the input box, closer to the context usage circular gauge. | 0 | 1 | 0 |

</details>

### C. Numerical boundaries and UI retests

- Another large number inspection involves selecting `d ∈ {9007199254740983, 9007199254740831, 4503599627370449}` and the integer `p = 0..99`. For each pair, calculate `n = ((2p+1) × d − 1) // 200` and its adjacent value `n+1`. Pass the input to Bun to execute the expression extracted from the component, and then compare it with v3 and v4. The independent large number observations are not included in these 600 cases.
- The interface test is copied in the `2390046` independent copy of the [daily context example](../../../tests/Daily.test.tsx). The steps before opening the pop-up window are as follows: Replace `context-probe` with a unique message name for each example. In [test double](../../../tests/app-server.sh), only change the numbers for this test, cumulation, and window. Once the pop-up window appears, check that only one percentage value is complete and matches the expected result. The original example remains unchanged. Each time, only the percentage expressions in [circles](../../../components/workspace/daily/ContextMeter.tsx) need to be replaced, and then run `rtk proxy sh tests/test.sh Daily.test.tsx --filter 'daily context:'`. Restore the copy after the test is completed.
- These deliberately introduced errors are used to assess testing capabilities. Only when the target assertion fails is it considered a failure. Rewrites that are equivalent to the original function, as well as failures in construction and testing environments, are listed separately. [Stryker's definition of variant test results](https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/)

<details>
<summary>Show the script for finding counterexamples and selecting tests</summary>

Run the following arithmetic expressions directly using Bun. First, output which errors can be detected by the current examples. For any errors that are not identified by any examples, the smallest possible subset is `null`. After adding more counterexamples, filter the results. Finally, additionally keep the answers for questions 7 and 9. The exhaustive search is limited to these ten inputs.

```sh
rtk proxy bun - <<'JS'
const cases=[[124000,481000,200000,62],[12,220,100,12],[100,700,1000,10],
             [37,130,200,19],[600,900,500,100],[101,200,1000,10]];
cases.push([0,15,120,0], [945755921747804,945755921747804,9007199254740991,11]);
const base = u=> Math.min(100, Math.round(100 * u.used / u.size));
const v = {
 original:base,
 equiv:u=> Math.min(Math.round(100 * u.used / u.size),100),
 floor:u=> Math.min(100, Math.floor(100 * u.used / u.size)),
 ceil:u=> Math.min(100, Math.ceil(100 * u.used / u.size)),
 uncapped:u=> Math.round(100 * u.used / u.size),
 min1:u=> Math.max(1, base(u)),
 clip99:u=> Math.min(99, Math.round(100 * u.used / u.size)),
 double:u=> Math.min(100, Math.round(Math.round(1000 * u.used / u.size) / 10)),
};
const failures=()=>Object.fromEntries(Object.entries(v).map(([key,f])=>[key,cases.flatMap(([used,_,size,want],i)=> f({used,size})===want ? [] : [i+1])]));
function update(name){
  const f=v[name];
  for(let size=2;size<=250;size++){
    for(let used=1;used<size;used++){
      const oracle=Math.floor((200*used+size)/(2*size));
      if(f({used,size})!==oracle && base({used,size})===oracle){
        const row=[used,400,size,oracle];
        console.log(name, row, 'wrong answer',f({used,size}));
        cases.push(row);
        return;
      }
    }
  }
}
function choose(protect=[]){
  const fs=failures();
  const req=Object.entries(fs).filter(([key])=>!['original','equiv'].includes(key));
  let best=null;
  for(let mask=1;mask<1<<cases.length;mask++){
    if(mask&(1<<7))continue;
    const selected=cases.flatMap((_,i)=>mask&(1<<i)?[i+1]:[]);
    if(!protect.every(i=>selected.includes(i)))continue;
    if(best && best.length<=selected.length) continue;
    if(req.every(([,items])=>items.some(i=>selected.includes(i))))best=selected;
  }
  console.log('size',cases.length,JSON.stringify(fs),'best',best);
}
choose();update('double');choose();
v.minPositive=u=>u.used>0 ? Math.max(1,base(u)) : 0;
choose();update('minPositive');choose();
choose([7,9]);
JS
```

</details>
