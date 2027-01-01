# How agent teams work unattended and improve their learning methods

2026-12-27 · Local research prototype · History frozen at `b4f2791` · Intervention experiments in a copy of `960338f` · No integration with Kavo or background service installation

**Let the team choose what and how to learn each day, then measure progress against real outcomes it cannot rewrite.** Members can change task selection, observations, retries, scoring, and the program that generates the next version. Kavo preserves the original requirements, permissions, budget, prior decisions, and actual outcomes. It uses that record to restore, review, and reverse changes. Any version can challenge existing methods. None can win by rewriting its own history.

[Last time](AGENT-AUTONOMOUS-EVALUATION.md#trial), I selected tasks and data. This time, the first model only received the objective of “improving the daily maintenance of an authorized project” and the automatically discovered information directory. It requested to identify and remove incorrect references left after deleting local modules. From the initial problem formulation to attempts at improving the selection method, no one intervened during the main experiment. This included one deliberately faulty model output and two instances of process interruptions.

**It completed the entire process, but it didn’t test the problem it wanted to solve.** The records it selects will filter out references to non-existent files. Another reviewer, after reading the code, still believed that the system could be tested. This result is more important than running the test a few more times. A system that can learn itself must be able to identify which observation skills it lacks, and treat addressing those gaps as the next step in its development.

The supplementary experiment identified a feasible approach. By allowing the group to retain several plausible explanations, we were able to identify the smallest working conditions that would lead to different conclusions. Then, we used the existing tools to determine the results. The checker, which originally detected all correct answers in 164 deletion tests, misreported 5 times in 30 small examples. The program identified three feasible alternative rules, and then eliminated one rule using six examples that caused disagreements. **The construction environment, changes, and searchable expressions for the supplementary experiment have been provided by me. The group has not yet managed to pass this step independently.**

[How to run](#loop) · [Unmanned intervention measurements](#run) · [Overthrow the full score](#challenge) · [Improve the learning mechanism](#meta) · [Access and restoration](#kavo) · [Project and Global](#scope) · [First-hand research](#papers) · [Calculation code](#replay)

<a id="loop"></a>
## 1. Who starts the process and decides what comes next?

Following the long-term goals outlined in [Project Documentation](PROJECT-AGENT-TEAM.md#31-which-decisions-a-person-delegates-in-one-request). Once the work is completed, the checks are finished, the input has been updated, there are changes to the environment, or there is a scheduled wake-up within the authorization period, Kavo will scan to determine which issues still require attention. If there is no suitable work to be done, it will go into a dormant state. Users do not need to write research questions, switch data, or click on the “handoff” button.

| Things encountered in daily work | In the group settings, you can decide what to include next. | When can this process be stopped? |
| --- | --- | --- |
| Repeatedly working on the same task, or members often make different decisions | Restore the facts that were visible at that time from failed, successful, and silent samples, and propose explanations and minimal counterexamples. First, find out whether the existing capabilities can solve the problem. | If it can be reused, there’s no need to create a new one. Only retain it if there is a need for reusability. |
| Need more evidence | Find the sources from the capability directory that are actually useful for the project. Select the smallest combination based on the time of creation, visible fields, omissions, costs, and who can influence it for each source. | The table of contents is primarily for structure and quantity. When the source is missing, a reading adapter candidate is generated. If the copy verification fails or the permissions are insufficient, it will be suspended. |
| Need to be isolated | The dependency of the group analysis input on the output includes selecting task grouping, delay, fields, and running environment. Another member is encouraged to actively try to guess the future from the input. | The host only allows the release of solutions that are authorized and actually isolable. If the hidden results are replaced, resulting in a change to the previous decisions, the entire acceptance process should be voided. |
| Need to determine progress | First, write down the expected external consequences, and then choose the cheapest method to distinguish between conflicting interpretations. Options include additional observations, changing roles, modifying tools, or altering the learning algorithm. | The actual success or failure in two worlds may differ, but all observations are the same. In such cases, it is necessary to prioritize observations. Continue training the problem-solving tool without any basis. |
| Successful experiments, failed experiments, or stagnant experiments | For successful versions, allow other members to use them independently. When failures occur, identify the error at the stage where it happened. Keep the counterexamples and methods that have been tried. | If there are no changes in new evidence, environment, or methods, the same experiment will not be repeated. Other tasks can continue to be executed. |

There’s an order that’s easy to overlook here. First, let the agent freely propose **requirements**, and then let the executor explain which parts of the existing tools can fulfill those requirements. These two aspects should be kept separate. If the phrase “discovered invalid references” becomes “guessing who will be referenced next”, the latter can be treated as a separate experiment, but the former cannot be disabled. The data source also doesn’t rely on infinite scanning. The objects explicitly allowed to be read are limited, and the group can decide which specific subset will be used.

<a id="run"></a>
## 2. What the team did after a single start

The main experiment uses the independent requests of the local Qwen3.5 9B model, as well as the restricted local program. No private sessions, source code text, submission instructions, or actual results were provided to the topic setter. The first snapshot contains 119 files. The runner lists 15 observations based on the types of files and existing read capabilities, including changes to paths, additions and deletions, directories, various types of files, relative imports, and document links. The root snapshot is only used for condition discovery, and all 136 changes are processed in the order of the first parent submission.

| Decide | Who created it? | Results |
| --- | --- | --- |
| Original question raised | Selected Topics/Characters | Check for local references that still exist after deletion. Reserve two opportunities for re-proposal for structures that are invalid. |
| Select the input and comparison method | Experimental Design Roles | Use the path of past changes as a condition, predict three local import targets, and score them based on the proportion that covers the actual targets. The relationships are marked as "direct" in the text. |
| Selection and Isolation Method | Isolation role | The local process uses relative paths. Predictions are submitted every three changes, and learning is allowed only after a full two groups of delays. This interval does not prove that all related tasks have been separated. |
| Organizational model retry | The scheduler executes the budget assigned by the selected role | I encountered a failure, which forced the deletion of the visible range field from the first isolation proposal. The program returned an error message indicating the missing field name. The next request was structured correctly. This failure was not recorded as a natural error in the model. |
| Choose a learning method | Method Design Roles | Compare four recommended strategies using historical frequency. Initially, choose the strategy based on the worst performance of the last 12 groups, with the option to change the method of summarization. |
| Discovered mistakes in the learning method | Runner and Improved Roles | In the 10th learning group, the method used accounted for 19.44%, while another method accounted for 58.33%. The program automatically initiated one revision, and the model did not see the subsequent results. |

**Recovery verification.** Group 3 exited after the submission and storage of the documents. Group 4 exited again after the settlement process. The independent local scheduler automatically restarts twice. The first time, the locked predictions were reused; the second time, the already settled records were skipped. There are 46 groups, each being settled once. The decisions and results for each group are consistent with those of the same proposal, and the calculations are carried out without any interruptions. The three probes that attempt to read raw events, settle databases, and access workarea resources are all denied. Replace the first set of answers. The first three sets remain unchanged, and thereafter, there will be 36 sets of decision records that show changes. Two known exit points were tested here. The entire system’s power outage, model-related requests, duplicate schedulers, and network-related issues were not encountered during this verification round.

**The things I still provide.** Project access scope, Git history reader, file relationship extractor, experimental tools for only predictable sets, optional algorithms, isolated processes, retry limit, fault injection, comparison protocol, and budget for one revision. The model selection is free, and the execution phase is limited by the tool’s capabilities. All 15 observations come from the same repository and cannot be considered as 15 independent sources. The roles here share a common basic model, and their relationships are likely to be related.

### Scores after changing the learning process

There are four basic methods. Use the frequency of all known records, the most recent window, the last recorded data, and records similar to the current historical conditions to determine what has happened subsequently. The upper level summarizes their past achievements in different ways, while the next level selects a summary method based on the achievements that have been realized in the past. Matches with the same conditions are processed in a fixed order. When a model initially lags behind, the system allows the model to create a new selection method.

It proposed ranking the last 12 groups by `0.7 × negative standard deviation + 0.3 × latest score`. That favors consistently low scores. When the first 10 groups were visible, two more were held back. Comparisons with the new rule begin at group 13. Average recall per change over the same next 100 changes for every method, counting empty targets as 0. These scores describe only the overlap of predicted and actual targets.

| The same practices during the same period | Average Recall Rate |
| --- | ---: |
| Always use all historical frequencies | 12.17% |
| Always use the recent window frequency | 13.47% |
| Preserve the original worst-performing selection method | 12.34% |
| Automatically select one of the four summary methods | 11.78% |
| Stability of newly created models and the combination of scores from the previous time | 9.26% |

In Group 34, the new rules and the original automatic selection method yielded 22 different lists. The scores were 5 wins, 9 losses, and 20 draws. **The new rules should not replace the original method.** Out of the total 136 attempts, 93 instances had countable targets. The size of each group was recalculated from 3 to 1, 2, or 4, and the automatic switching between the fixed selection methods resulted in trailing, falling behind, and leading positions. The grouping method affected the feedback speed and the learning history. These recalculations cannot be added as separate wins.

Additionally, two of the learning methods were moved to the remaining 13 observations. The records were cleared, and the original condition fields were removed. Each method’s history was re-established from scratch. Comparisons were conducted starting from the same point in time, covering the last 100 instances. The new method was **1 better, 7 worse, and 5 equal**. One of the methods did not produce any positive examples. It can only indicate migration risks and cannot replace the checks for project changes, model changes, or work type changes. During the testing phase, there was an additional commit in the repository. The original check rejected the mixing of the new version, and I then explicitly fixed this issue in the original snapshot.

<a id="challenge"></a>
## 3. Disproving a seemingly effective evaluation method

### Can the observations distinguish success from failure?

The original collector only records TS/TSX files that have been modified or still exist. It parses local references, and only adds the targets to the list if they can be found in the new directory. As a result, references that have not been modified and targets that cannot be found are removed. The code review team has reviewed the functions, and still determined that they will note any missing targets. I then added an automatic check to detect counterexamples. The model exceeded the 480 token limit three times, making it impossible to parse the complete results. The program is now marked as unresolved according to the budget. **There is still a gap between the ability to retry automatically and the ability to solve the problem in another way.**

The following example is supplemented by me. Initially, `b.ts` imports a value from `a.ts`. Both `a.ts` and `b.ts` are deleted.

| Changes | Collected change paths | Import target | Bun in copy packaging |
| --- | --- | --- | --- |
| Delete the reference, use constants instead. | a.ts, b.ts | Empty | Pass |
| Keep the old references, and add one more in the expression. | a.ts, b.ts | Empty | Failed. The module could not be found. |

Both sides have identical pre-event and post-event records, but the actual results are opposite. No matter how strong the candidate’s capabilities are, these records cannot be used to make any distinctions. The correct approach is to revoke this set of metrics’ eligibility for evaluating the original issue and identify the actual differences between the two sides. The existing achievements can still be used to predict the results of the analyzed targets.

### Does question generation miss entire categories?

During the main experiment, the project was updated from `b4f2791` to `960338f`. I used an independent copy of the latter to serve 82 TS/TSX files, and packaged them using Bun 1.3.11. The external package was not included in the final output. Initially, a font was missing in the copy, resulting in a baseline failure. The comparison only started after the static resources were replenished. Each experiment started from a clean state. The results here are the packaging results of relative references; no executable output was produced, and no full Kavo feature testing was carried out. [Bun packaging options](https://bun.com/docs/bundler#packages)

I have added a description of the relationship between files and references in the tool directory. The model automatically selects all newly added references, and a boolean condition is written for this purpose. It retains existing edges and newly added edges. An alert is triggered only if the target edge changes from present to absent, or if the source file no longer exists. The latter condition may misidentify normal newly added references, while the former condition does not check whether the reference still exists.

| Comparison | Packaging results | Performance of Model Rules |
| --- | --- | --- |
| Remove 82 files one by one | 59 times failed, 23 times successful | Entirely |
| Sort the paths, remove the two adjacent ones one by one, and the last one is replaced with the first one. | 60 times failed, 22 times passed | Entirely |
| In small projects, it is allowed to add or remove references, delete targets, and perform synchronous repairs. | Among the 30 changes, 3 have left references pointing to the deleted target. | All 3 types were detected. Additionally, there were 5 false positives. |

The initial input for the first two lines was constructed by me. The model cannot see the packaged results. Using regular expressions and Bun, we quickly scanned and extracted 265 and 216 different local file relationships. The alarm results for these two methods are the same in these two sets of experiments. Their edge sets are different, so we cannot conclude that any of the parsers is completely correct. [Bun's scanning interface](https://bun.com/docs/runtime/transpiler#scanimports)

### Letting the program generate the next question

The program has eight facts to consider: whether the source and target change, whether there is a difference between the before and after, and whether there is a difference before and after the reference. Each rule can have at most three facts, and each fact can be marked as true or false. The program enumerates 576 conditions, allowing them to undergo the same external checks. This search space and the following change operations are provided by me, while the rule selection and divergence filtering are performed by the program.

1. **Provide multiple interpretations.** The single reference can either not exist, use constants, or reference a module. The target can either not exist or exist. Five out of the six snapshots can be packaged, resulting in 30 variations starting from the available state. All three shortest rules have been passed. When expanding to two references and two targets, 2,432 variations still cannot be distinguished. The original model rules reported 780 false positives.
2. **Another possible variation.** It is allowed for the content to change even when the target exists. The program selects 6 rules with conflicting statements from 72 single-authors. These rules reveal a wrong assumption: the target may have existed originally, but its existence may just be due to content modifications. One rule is eliminated, and two rules are retained.
3. **Advance fixed selection followed by verification.** When there are two references, two targets, and the content can be modified, 104 out of 144 snapshots can serve as a normal starting point. Among the 14,976 possible combinations, 3,316 involve references that point to targets that have been removed. There were 4,412 false positives in the initial version, and 3,060 false positives in the eliminated rules. The two remaining cases were correctly judged within this range.

Among the rules that remain, one that is easy to understand is that **the source still refers to the target, and the target no longer exists**. Another rule is equivalent under the current definition of facts. Both rules depend on reliable input observations. Path aliases, re-exporting, directory resolution, capitalization, candidates with the same name, and multi-step refactoring still require new evidence.

These are combinations of finite states, with the results of snapshot construction being reused. 14,976 variations do not equal 14,976 separate incidents. The script actually calls the Bun packaging and verification modules for each snapshot, and then decides whether to delete the changes based on whether the target existed before the change or not. The recall rate of the model selected in the main experiment was not applied here, so the results of the two groups cannot be compared.

<a id="meta"></a>
## 4. Improving how the team learns

The next version of Kavo should also record the **decision-making process from one working result to the next experiment** as part of the versioned program. Its inputs include the known facts at that time, the remaining budget, and existing capabilities. The output is a proposed action plan that can be implemented next. The version can change the internal steps, tools, roles, prompts, and search methods. The host should verify the permissions, resources, and the ownership of the evidence. Only when there are options to choose from, the system can select from the preset methods. To add new capabilities, it is necessary for the new program to also be able to participate in the same testing process.

| Who is responsible for this now? | Practical ways to assign to groups | How to verify that it has been corrected correctly |
| --- | --- | --- |
| I found that “the records of success and failure are the same”. | Read the existing task agreements, project checkpoints, and result types. For each experiment that maintains the original requirements, automatically attempt to find a pair of trajectories with opposite actual outcomes. Group them by the fields actually read by the scorer. | If the same set yields two different results, the smallest counterexample should be saved, and the use of that evidence for individual verification should be rejected. When there are no external results, the result should be marked as unknown. |
| I have corrected the data related to the sequence of events. | Reconstruct the missing fields based on the readable differences between the conflicting parties. First, obtain the existing read-only views, and then have the members create new extractors. Compare with the original objects, and automatically add samples for “missing, empty, deleted, late”. | Verify whether it is possible to distinguish between examples that were not involved in the generation process. Record the permissions, costs, timing, and those affected by each newly added observation. |
| I have completed the addition, deletion, and modification operations. | Learn about the legal state changes of similar objects from real history. First, find a starting point that has passed the original check in the copy, then transplant the changes once more, creating changes that are opposite to the original and changes that retain functionality. | Prioritize running copies with different candidate opinions. At the same time, randomly check the consistent parts of these copies to avoid having a single blind spot shared by the entire group. The new transformation itself also needs to be confirmed by the original reviewer. |
| I have specified the upper limit for model output and the types of retries. | Transfer the reasons for consecutive failures to the method designers. After three identical truncations, the candidate can be changed to a multi-field generation, minimize failures, directly enumerate states, or use new tools for downtime reduction. | Compare the number of cases closed, misjudgments, operating costs, and downtime recovery for the same batch of unused issues under the same total budget. The comparison of tokens should be presented separately. |
| I believe the new learning method is not effective. | Continue to run the old method, and compare the new method with the same new tasks. Record any failures, rejections, lack of new versions, and computational costs. | Check the results after another member took over. The official behavior does not change automatically only during debugging phases. |

### Testing whether a new learning method works better

Make two complementary comparisons.

- **Same starting point competition.** The ability to replicate the same skillset and available budget. The old method and the new method both determine what research will be conducted, but both need to address tasks from the same batch of real job opportunities. Different practices can be chosen on either side, and the final settlement will be based on the same batch of subsequent jobs. All failures along the way, training costs, unaccomplished tasks, unauthorized attempts, and time spent on recovery are all preserved. Consider the cumulative benefits brought by the entire learning process, as well as the final skill level.
- **Separate transplantation.** In another member, another type of task, or another authorized environment, try the original starting point, only the results, only the learning methods, or both. When only the methods are provided, clear the old answers, retrieve the cache, and consider individual experiences. Across projects, only the approved general methods should be submitted, without including project materials. If only the methods are provided, it will be faster to learn new tasks. Only then can we say that progress occurs in the learning mechanism.

When the group changes the scoring system, both the old version and the new version must undergo verification of original commitments and independent outcomes. The revised scoring system will first produce two preliminary judgments, and any disputes will be resolved through subsequent independent outcomes. The old scores cannot be used as a basis for the new scores. During the continuous versioning process, the [statistical constraints for repeated attempts](AGENT-AUTONOMOUS-EVALUATION.md#repeated) will still be applied. If different goals conflict with each other and there is no basis for making a choice, multiple feasible versions will be retained, and information collection will continue.

**Recursion can continue, and adjudication does not require an infinite layer model.** Today, the modification focused on identifying blind spots in the system. Tomorrow, we will work on modifying the program that generates this method. Every time, we compare the current version with the previous one. The larger the scope of changes, the more it is necessary to start from a clean baseline. The testers do not have the ability to modify the official version, expand permissions, delete failed records, upgrade their own versions, or turn off the stop switch. Research on the true trajectory of self-modifying systems also shows that changes that affect the credibility of the evaluation may remain in the highest version. [Auditing Harness Tampering in Self-Improving Agents](https://arxiv.org/abs/2609.00069)

<a id="kavo"></a>
## 5. Supporting this work in Kavo

**Let the project handle the saving work, and let the model take over temporarily.** It is not necessary to have a team leader thread that remains active all the time. The minimum implementation can use an existing project queue, a limited executor, and a version pointer. Every time an event occurs or the application is restarted, the unfinished tasks are resumed, and the next task is picked up according to the budget. Candidates that do not pass the verification will not have their pointers switched. The first version can be automatically processed during the Kavo runtime, and will continue to run after exiting the application. If it is required to continue running after the application is closed, a licensed backend process needs to be deployed, and the system’s behavior during system sleep, network disconnection, and budget exhaustion needs to be clearly defined.

### Preventing idle loops and silent repetition in the background

| Situation | Automatic actions |
| --- | --- |
| Obtain new evidence | Deduplicate with project, original work, evidence versions, and decision versions. Combine multiple attempts for the same issue. First, check the already executed attempts, and then proceed with the next attempt. |
| Normal Start | Reference of materials that are visible during the duration of the process, budget reservations, executors, lease levels, input versions, and expected outputs. The corresponding results will only be made available after the submission. After the process expires, previous executors cannot overwrite the current conclusions. |
| Partial failure | Read-only, purely computational, and attempts with clear failures can be redone after being corrected within the budget. The same mistakes and methods should not be used to waste the budget again. For records exceeding the limit, specify the specific conditions for waking up; other operations should continue as usual. |
| The previous command may have been executed. | Only the original receipt, original conversation, and actual workspace are read-only. Results that are unknown are retained, and no automatic resending, delegation, or thread switching occurs. The expiration of a lease only indicates that no one continues to hold the task, but it does not mean that nothing was executed last time. |
| Budget or permission changes | Recheck every time before reading, calling, and switching versions. User work should be prioritized, and the original verification budget should be preserved. Stop new calls once authorization is revoked, and cancel tasks that can be safely interrupted. Candidates are prohibited from increasing balances on their own. |
| Degradation after activation | Stop further distribution and switch back to the previous available version. The affected derived capabilities should be marked as pending re-verification based on the dependency relationships. Any external operations that have already taken place must be checked separately. The version switch will not undo those operations. |

The existing [Native Save](../../../ext/kavo-native/src/store.rs) and [Receipt](../../../ext/kavo-native/src/store/records/receipts.rs) can help with verification and distribution. Dispatched items should not be considered completed. It is recommended to separate the learning queue from [Session Recovery](../../../components/workspace/history.ts); details should not be included in the chat context. The meanings of [Approval Rules](../../subsystems/APPROVALS.md), [Unknown Send Results](../../subsystems/APP-SERVER.md#unknown-outcomes), and [Existing Interruption Tests](../../../ext/kavo-native/src/codex/tests.rs) should be maintained. The difference between workflow replay and external actions can also be referred to in [AWS Persistent Execution Instructions](https://docs.aws.amazon.com/durable-execution/patterns/best-practices/idempotency/).

**The most important thing to check first** is to ensure that in a new version, only project objectives, permissions, and budgets are involved. This involves introducing one unobservable task, one unsatisfactory response, one interruption, and a learning process that seems to improve but actually leads to missed detections. Let the team discover the lack of sufficient evidence, switch to another observable method, leave behind verifiable conclusions, and resume processing the next unrelated task. If further assistance is needed to identify which field was missed, which control samples need to be filled in, or which attempt should be retried, then that section should be marked as not yet automated. After running for a period of time, report the number of cases closed manually, misjudgments, reasons for backlog, number of manual interventions, repeated negative effects, and costs. It’s not possible to achieve good results by simply suspending everything.

The main experiment verified the automatic repair and recovery mechanisms, including automatic selection of topics and available information within a limited scope. It also introduced new learning rules. Subsequently, the experiment was conducted in an environment with human intervention to test how blind spots can be detected. The ability to independently develop new observation tools without guidance from others has not yet been verified, nor has the long-term benefits for members been proven. **Within the existing authorization framework, issues that can be resolved independently should continue to be resolved. Those with evidence should actively seek new observation methods, while the unknown remains uncharted.** Users will only face a centralized issue when it is necessary to obtain additional authorization or to determine the value of certain options.

<a id="scope"></a>
## 6. Who defines rules, tests, and tools, and where do they apply?

**The lessons learned from the project are attributed to the project by default. Methods that can be reused across projects can be published separately, and can be verified by the project itself, with activation based on version.** The “global” here refers to the current user’s Kavo personal library. Different projects can share the same set of tool code, and each project cannot see the work materials of other projects.

### Three decisions to record for each capability

| Decide | Where is it recommended to record? | Who can change it? |
| --- | --- | --- |
| Who maintains the definitions? | The ability to uniquely identify a project or personal library, version, content, dependencies, applicable conditions, and required permissions | The project group maintains a local version. A process with cross-project publishing permissions allows for the creation of independent, universal versions. |
| Which project will adopt this approach? | Save as project identity: Enable/Disable, Fixed Version, Parameters, Applicable Backend, and Local Verification Results | The groups for receiving projects are tested, enabled, or returned within the existing policies. Global updates do not directly switch all projects. |
| What can be done this time? | Every time a call is made, verify the actual directory, current task, backend, permissions, data range, and budget. | Kavo is verified before reading, writing, and execution. If the authorization exceeds the existing limits, it will not be executed. The capability declaration cannot grant any permissions. |

The existing [Local Command Directory](../../subsystems/PROJECTS.md#local-instructions) and [Directory Scan](../../../ext/kavo-native/src/projects/prompts.rs) distinguish between project and personal sources using `./` and `~/`. It is recommended to continue using [Standard Paths and Directory Identities](../../../ext/kavo-native/src/projects.rs) to verify project structure. When directories are replaced, any previous bindings will immediately become invalid. Projects with the same name, from the same Git remote, or involving the same Agent will not merge their project records. Experience from independent conversations is retained in the user’s own workspace by default.

The first version can store “definitions” and “project adoption records” separately in the Kavo local repository. The fact that a project is private does not mean that files need to be added to the repository. Rules, tests, and scripts that have been maintained by the team still remain in the repository, with Kavo referencing the corresponding versions. Candidates that are automatically discovered are stored locally. Only when a project allows writing and it is indeed necessary for team sharing, will the project proceed through the normal process to the repository. Do not automatically modify individual `AGENTS.md` files, permanently install common skills, or make experimental cases a required task for all projects.

### Assigning responsibility in the stale reference experiment

| Object | It can include a section for personal libraries. | Part of the Kavo project remains |
| --- | --- | --- |
| Rules | Explicit general preferences of users, reusable review suggestions, such as checking where the object is still being used when deleting it | Which references must be checked, what results prevent merging, and the `bun run check` required for the current project to run. |
| Testing | Unit testing for the general tool itself, and the method of generating combinations of additions, subtractions, and modifications using synthetic data | Regression tests written using real paths, configurations, and historical defects, along with a conclusion on whether the project has passed the tests. |
| Tools and Skills | Only rely on a relational checker with explicit input, applicable conditions, and method for generating counterexamples | Read the adapter from this repository, path aliases, actual commands, project index, credential references, and execution receipts. |
| Learning mechanism | How to identify blind spots in scoring, select experiments with differing opinions, and handle known failures | Training materials, performance metrics, budget, current model combination, and the method being used for this project |

### Who decides on upgrades?

1. **For internal use within the project.** The current group can propose, test, and eliminate ideas on their own. New ideas can only be proposed as candidates. The mandatory requirements already existing in the project cannot be covered by a single high-score.
2. **Extract the general parts.** When another project has similar requirements or there is evidence indicating that it can be reused, first check within the source project whether private data, names, paths, internal dependencies, and environmental assumptions can be removed. Only when the source allows for export, should the general implementation and synthesis examples be sent to the personal library. Parts that cannot be separated should remain in their original positions. Forced rules will automatically become global requirements if they appear repeatedly.
3. **Receiving project verification.** The personal library provides a candidate directory. Receiving projects will pull compatible versions as needed, and compare the old and new methods using one’s own counterexamples and normal samples. If the verification is successful and the version complies with the pre-authorized requirements, the version will be fixed automatically; otherwise, the old version will remain. The withdrawal of one project does not affect other projects. If it is found that the general version itself has serious defects, the version will be temporarily suspended, and each project can be independently rolled back or deactivated.
4. **Handle conflicts based on their nature.** The permission is taken as the intersection of the allowed ranges for each layer. Project conventions can override the default values for allowed coverage. Required tests must be accumulated, and tools with the same name should be distinguished by source, identifier, and version. If these two mandatory requirements are indeed incompatible, the affected operations should be paused. The source of the conflict should be specified, and the model should not skip one of the requirements based on the number of votes.

These responsibilities do not require another resident administrator who can manage all projects. Users can set which projects are allowed to be exported, which ones can be automatically tried and enabled, and how much budget can be allocated. The group is responsible for proposing and presenting evidence, while Kavo handles authorization and version switching. Learning within the default project is allowed, but cross-project exports are not permitted. After sharing, only necessary information is retrieved by task, and the entire personal library is not injected into all sessions.

<a id="papers"></a>
## External research and limitations

**Let the work provide its own tasks and materials.** R-HERO continuously monitored Maven builds. It learned from single-line changes after successful builds and reproduced failures locally before attempting repairs. In 196 days it collected 550,000 changes and attempted to fix 44,002 reproduced failures. The 85 patches that compiled and passed tests covered only 13 failures. Researchers predefined the build platform and change types and manually checked subsequent developer fixes. Kavo could use routine events for both learning and problem selection and count original tasks resolved. [R-HERO, pages 4–5](https://arxiv.org/pdf/2012.06824#page=4)

**Let failure influence the next selection.** Voyager proposes the next task based on the game state and existing skills. The program is rewritten after an execution error, and only when successful is it stored in the skill library. It identifies 63 types of items within 160 rounds of prompts. In the public implementation, a single task can attempt up to 4 times, and both successes and failures update the exploration progress. The exploration targets and the maximum number of attempts are specified by the developer. Kavo allows tasks that cannot be completed at the moment to be temporarily placed in the queue, and consideration is given only after changes in tools, inputs, or the environment are made. [Project Experiment](https://voyager.minedojo.org/) · [Default Values](https://github.com/MineDojo/Voyager/blob/main/voyager/voyager.py#L23-L27) · [Execution Loop](https://github.com/MineDojo/Voyager/blob/main/voyager/voyager.py#L254-L348)

**The retry method itself can be learned.** In this multi-tasking experiment, the same model was simultaneously processing tasks and retrieving execution logs from another session. It modified the executable program shared by the two characters in the next iteration. The first version of the terminal task took 900 seconds to complete. The fifth version was interrupted after 420 seconds. A shorter response was requested, and the answer was received after 101 seconds. Overall, the experiment was successful. This is a typical example from the pre-set question bank. Kavo can learn how to reduce the number of requests during isolated experiments. When the actual external operations have uncertain results, it is still possible to check the status according to the [existing agreements](../../ARCHITECTURE.md#adr-007-unknown-outcomes)", and automatic re-posting is prohibited. [Experimental Design](https://arxiv.org/pdf/2609.38372#page=2) · [Case Study, Page 26](https://arxiv.org/pdf/2609.38372#page=26)

**Port the improvement method separately. See if it can bring new capabilities.** Hyperagents transferred from paper review and robot reward design to grading math competitions. The improvement program stayed fixed and could generate 50 working versions. Across five experiments, median test score gains were 0.620 for transferring only the improvement program, 0.630 for both programs, 0.100 for only the working program, and 0 for neither. Researchers predefined tasks and metrics and supervised throughout. These four controls could help Kavo distinguish carrying over old answers from learning new methods on unfamiliar tasks. [Transfer experiment](https://arxiv.org/pdf/2603.19461#page=11) · [Supervision](https://arxiv.org/pdf/2603.19461#page=14)

**Check whether the inspection process depends on a random working sequence.** A review was conducted by placing two memory methods in two separate web task environments. Each group was then tested with two different ordered tasks. Among the 8 possible combinations, 6 resulted in a significant decrease in performance. Kavo allows for adjustments to the order of tasks that do not depend on each other, while maintaining the true sequence of dependencies. If the improvement is only valid for a certain arrangement, this condition is recorded, and further verification with new tasks is required. [On the Fragility of Self-Improving Agents, Figure 3](https://arxiv.org/pdf/2608.18066#page=6)

<a id="replay"></a>
## Appendix · Recomputing minimal counterexamples and eliminating rules

The main experiment used the Ollama native `qwen3.5:9b` model (`6488c96fa5fa`). The temperature was set to 0, the number of seeds was 42, the context size was 8,192, and a maximum of 480 output tokens per request. The model was called independently in each iteration. There were a total of 6 model requests in the main experiment, plus an additional 5 requests for evaluation, problem generation, and condition rewriting. All requests were research proposals, and no real user operations were performed. The program only interpreted restricted expressions. Rerunning the model did not guarantee the same task results.

The following code reproduces the finite state experiment from Section 3. It does not call any models and does not require the Kavo repository. After storing the code in the temporary directory `cases.mjs`, run `rtk proxy bun cases.mjs`. This script only creates and cleans up its own temporary project, without executing the generated application. It is expected to see 30 changes, 5 errors, 576 conditions, and 3 fitting conditions. Following that, there are 2,432 changes, 780 errors, 6 divergences, and 2 retained conditions. Finally, there are 14,976 changes, 4,412 errors, and the eliminated condition will still cause 3,060 errors.

The eight Boolean fields for each edge are as follows: source change, target change, original source, original target, current source, current target, previously referenced, and currently referenced. `-2` indicates that the source file does not exist, while `-1` indicates the use of a constant. Always cross-check the packaging result with the parsing result. The target is limited to those modules that were not found previously or no longer exist. Therefore, targets that never existed are not considered as deletion issues in this round of evaluation.

```js
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'kavo-edges-'))
function words(domain,n){
  if(!n) return [[]]
  return words(domain,n-1).flatMap(xs=>domain.map(x=>[...xs,x]))
}
async function corpus(n,edit){
  const worlds=[], slots=Array.from({length:n},(_,i)=>i)
  for(const b of words(edit?[0,1,2]:[0,1],n))
  for(const a of words([-2,-1,...slots],n)){
    const root=fs.mkdtempSync(path.join(tmp,'w'))
    const put=(f,s)=>fs.writeFileSync(path.join(root,f+'.ts'),s)
    put('root','export const mark=1')
    for(const i of slots){
      if(b[i]) put('b'+i,'export const x='+b[i])
      if(a[i]>-2) put('a'+i,a[i]<0?'export const y=0':
        "import {x} from './b"+a[i]+"';export const y=x+1")
    }
    const entrypoints=fs.readdirSync(root).map(f=>path.join(root,f))
    const result=await Bun.build({root,entrypoints,target:'browser',throw:false})
    const missing=[]
    for(const i of slots) if(a[i]>=0){
      try{Bun.resolveSync('./b'+a[i],root)}catch{missing.push(a[i])}
    }
    if(result.success!==(!missing.length)) throw Error('unexpected build')
    worlds.push({a,b,missing})
  }
  const rows=[]
  for(const p of worlds) if(!p.missing.length)
  for(const q of worlds){
    const edges=[]
    for(const i of slots) for(const j of slots)
      if(p.a[i]===j || q.a[i]===j) edges.push([
        p.a[i]!==q.a[i],p.b[j]!==q.b[j],p.a[i]!==-2,!!p.b[j],
        q.a[i]!==-2,!!q.b[j],p.a[i]===j,q.a[i]===j])
    rows.push([edges,q.missing.some(j=>p.b[j]>0)])
  }
  return rows
}
const model=e=>(e[3]&&!e[5])||!e[2]
const misses=(rows,f)=>rows.filter(([edges,y])=>edges.some(f)!==y).length
try{
  const train=await corpus(1,false)
  const rules=words([-1,0,1],8).filter(x=>x.filter(Boolean).length<=3&&x.some(Boolean))
    .map(x=>e=>x.every((s,i)=>!s || e[i]===(s===1)))
  const fit=rules.filter(f=>!misses(train,f))
  console.log(train.length,misses(train,model),rules.length,fit.length)
  const broad=await corpus(2,false)
  console.log(broad.length,misses(broad,model),fit.map(f=>misses(broad,f)))
  const extra=await corpus(1,true)
  const split=extra.filter(([e])=>new Set(fit.map(f=>e.some(f))).size>1)
  const kept=fit.filter(f=>!misses(split,f))
  console.log(split.length,kept.length)
  const test=await corpus(2,true)
  console.log(test.length,misses(test,model),fit.map(f=>misses(test,f)))
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
```
