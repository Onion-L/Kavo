# How much work can one agent save future team members?

2026-12-28 · Phase 2 · 05 · GPT-6.3 Astra × Kimi K3.2 Flash · Fixed snapshot `9a9260b`

**One member’s work can keep paying off after a handoff. We have yet to establish sustained growth in team productivity.** Each model submitted a compatibility configuration. The program validated and stored eight rules from those submissions. When the other model took over in a fresh session, the combined score rose from 37 to 46 correct answers out of 48. Eight of the nine net gains came from applying a method to new inputs. One came from looking up a previously seen mapping.

**The most worthwhile task is to preserve verifiable results, allowing the program to reuse them directly.** All will be sent to the model. The first three batches are sent on a demand-based basis. It’s also possible to get the same results by referring to relevant examples. The advantage of sending on a demand basis is that it takes up less context. The fourth batch contains two questions. Even with the correct configuration, the model still answers these questions incorrectly. When the same configuration is given to the program, all 48 questions are answered correctly, consistent with the reference version.

[Experimental materials and repeated runs](phase2/commons/README.md) · [Collective knowledge base](phase2/commons/store.json) · [Single-item data](phase2/commons/results.json) · [Previous Heterogeneous Team Experiment](AGENT-HETEROGENEOUS-TEAM.md)

## 1. Preserving one member's work for the team

In the [previous round](AGENT-HETEROGENEOUS-TEAM.md), a Kimi check that scored zero in calibration caught a quote byte-limit error. We passed it to Astra manually. This study asks whether we can eliminate the need for someone to recognize useful experience and prepare it for the next person each time.

Set the task to migrate the behavior of the old client. The author obtains the return value from the Kavo’s real function for synthesis input, and the inferred parameters are reused in the new implementation. **Ensuring compatibility with existing configurations is its main task.** There is no need for additional summaries, selection of who to show them to, or maintenance of experience articles. After the task is completed, the program processes this structured deliverable.

| Source of Results | Completed work | When will another person need it? |
| --- | --- | --- |
| Kimi K3.2 Flash | Q: Number of citations, byte limit; P: Task status and truncation; U: Cache hit rate; E: Number of inference levels | Astra’s first three batches are labeled as Q, P, and U, while the fourth batch is labeled as E and Q. |
| GPT-6.3 Astra | C: Maximum number of comments per byte; N: Duplicate names for topics; F: Percentage display; S: Whether the selection can be referenced | For Kimi, the first three batches use C, N, F, while the fourth batch uses S, C. |

Take Kimi’s Q as an example. It outputs `[64,64000,3,false,true]` from eight input-output pairs. After verification, this set of parameters is stored together with the project, version, operation, source, and number of verifications. When Astra receives a reference task, it only receives the corresponding named parameters. When there are 64 items, an error message is displayed for the number of items. The maximum text length is 64,000 bytes. A Chinese character occupies three bytes, and trailing spaces are also counted. Astra does not need to check Kimi’s previous conversation.

There are three different types of rights here. **Everyone within the scope of authorization can use them; the specific tasks are limited to what is necessary. A single contributor has no right to override existing rules unilaterally.** Whether or not something can be used depends on evidence and scope, and has nothing to do with how much the recipient has contributed in the past. What is preserved collectively over time is reusable output; the Context refers to that part that is temporarily stored during this task.

## 2. Automatic capture and on-demand distribution

| Timing | The program has already done the work | Boundary |
| --- | --- | --- |
| Work Delivery | [Collector](phase2/commons/collect.mjs) extracts the scheduled fields from the completed configuration, breaks them into separate entries, and removes any redundant context. | A task structure is required; it’s not possible to extract any insights from arbitrary chats. |
| Candidate storage | [Validator](phase2/commons/library.mjs) checks types, runs the original sample, and performs additional tests. There are 147 checks for the eight interfaces, and after deduplication, there are 128 inputs. | The limited testing only indicates that this holds true for these inputs. |
| Claim tasks | [Distributor](phase2/commons/packet.mjs) allows searching by project, submission, authorization, and operation. It also removes duplicate tasks from the output. The output parameters are as follows: | Enter with a reliable operation name. No natural language search hit rate. |
| Execution | For tasks that can be executed with certainty, assign them to the [Independent Worker](phase2/commons/receiver.mjs). If model understanding is required, the rules can be included in the problem description. | Two paths were measured in parallel this time; they were not connected to the automatic routing of the product. |
| There are differences | Error submission rejected; the old version remains. When both versions pass the old samples but are contradictory, the distribution of this version is paused. | Further examples and independent reviews are still needed. Disagreements cannot be resolved through voting. |

All eight model submissions passed validation. The researcher supplied the data structure, interpreter, validator, and task labels in advance and relayed questions and results between Codex and OpenCode. **Conversion of structured work into knowledge entries and selection of material for the next person were automatic.** No original conversations were stored in the project and no persistent listener was deployed.

## 3. How long does a method remain useful after its author leaves?

Each condition ran in a separate session. The first three batches shared one response sheet, with six questions per member per batch and no interim feedback. The fourth batch started a new session, reloaded the persistent library, and introduced E and S. All four conditions used the same questions. The models could not see the source code. Each output line had to match exactly to earn credit.

| Recipient: The materials obtained. | The first batch | The second batch | Third batch | The first three batches total 36 questions | Total additional materials for two people |
| --- | ---: | ---: | ---: | ---: | ---: |
| Only task descriptions are included. | 11 | 9 | 8 | 28 | 0 바이트 |
| Related original samples | 12 | 12 | 12 | 36 | 1,587 bytes |
| Read the other party’s configuration as needed | 12 | 12 | 12 | 36 | 783 bytes |
| Read all eight configurations | 12 | 12 | 12 | 36 | 1,864 bytes |

Both directions have been adjusted from 14/18 to 18/18. Astra correctly answered four questions regarding task status, header truncation, and the limit on quotes. The four additional questions added by Kimi all involve percentage displays; for example, 200 ppm should be displayed as `<0.1%`. **It cannot be interpreted as eight rules that improve performance.**

The total for the fourth batch ranges from 9/12 to 10/12. For Astra, it increases from 5 to 6, while for Kimi, it remains at 4. According to the [prearranged agreement](phase2/commons/design.md), the net increases for the four batches are 1, 3, 4, and 1, respectively, ensuring that each batch has a positive value. However, the increase in the fourth batch comes only from the `max` reasoning level, which is represented by four grids. This mapping has already appeared in the contributor’s original example. After removing the three duplicate inputs, both groups only achieved a gain of 7/9. Therefore, it is necessary to discuss separately whether the **old knowledge is still useful** and whether it **still applies to new problems**.

### Another batch of unseen inputs

After identifying duplicates in the fourth batch, a further exploratory retest was conducted. 24 questions were selected from the program reuse sample based on a fixed Git commit number, and these questions did not overlap with the author’s examples, database validation, or the main test. The two directions were tested separately, with no materials provided and based on demand. The original database was used, no additional rules were applied, and conditional expressions from the following text were not utilized.

| Takeover direction | No materials | Select companions configuration | Net increase |
| --- | ---: | ---: | ---: |
| Kimi contributed, and Astra took over | 9/12 | 12/12 | +3 |
| Astra contributed, and Kimi took over | 7/12 | 10/12 | +3 |
| Total | 16/24 | 22/24 | +6 |

Both instances of handoff show gains. The issue with Kimi still lies in two inputs of the S class where the single axes are positive. The samples come from a predefined generator, and some structures are highly similar. For example, the forms of three topic names that conflict are identical. This is evidence that the results can be transferred after the author’s departure, but it cannot be considered as evidence of cumulative growth across projects, months, or multiple rounds.

## 4. Why the right information can still lead to wrong answers

In the fourth batch, the selected text will have a width of 0 and a height of 16, or a width of 8 and a height of 0. Real functions also allow for the generation of references. Kimi is determined to be not allowed in both cases where no materials are available and when it’s required on a case-by-case basis. After checking the deliverables, it was found that the parameters set by Astra are correct. The rules require that at least one dimension must be positive.

I generated two versions of the software from the same set of parameters, without asking the original author to provide additional information. I used another 12 electoral districts for input; each person was presented with each method in a separate session. This is a retest after identifying the mistake.

| Delivery Methods | Astra | Kimi | Single question paper |
| --- | ---: | ---: | ---: |
| Named parameters, including `minimumPositiveDimensions = 1` | 12/12 | 6/12 | 634 bytes |
| Equivalent conditional expressions | 12/12 | 12/12 | 618 bytes |

The expression requires that the text, after removing the leading and trailing spaces, must be non-empty. Currently, the text is not dragged, and it must satisfy the condition `width > 0 OR height > 0`. The six errors in the parameter set are all single-axis positive values. The program has checked two logical representations among 36 combinations of negative, zero, and positive width and height. **The same collective knowledge can take various forms of delivery.** When the rules themselves are correct, but the recipient repeatedly uses them incorrectly, the expression form should be corrected or the rule should be executed directly, while retaining the original rule. This test only involved one interface, and each group was tested once. This cannot be used to permanently assign preferences to a specific model.

## 5. How much work can be saved?

**First, calculate the context.** In the first three batches, each direction was requested once. Compared to the entire database, there is a 1,081-byte reduction in additional materials, a 58.0% decrease. This is also 804 bytes less than the direct use of relevant examples, a 50.7% reduction. Including the identical problem descriptions on both sides, the total input amounts are 2,929, 4,010, and 3,733 bytes, respectively. These amounts are also equal to 36/36 for all these problems.

If the two authors are already completing the migration, the program can utilize the deliverables that have already been created. If they are specifically hired to refine the work, the total amount of text input by the two authors alone would be 4,228 bytes. Assuming that each iteration has the same scale and occurs in both directions, it would take six iterations to offset the length of this input. This does not include model output, reasoning, system prompts, tools, verification, or manual organization. Furthermore, it is impossible to estimate the cost or man-hours based on this information.

**Let’s see if it’s possible to skip repeated inquiries.** The new Worker loads configurations from the frozen library. In the 48 main test questions, it operates in the same manner as the real function. Additionally, four other Workers are running, each processing 192 unique generation inputs. This results in a total of 768/768 consistency. There are two limitations here.

- These are the repeated executions of the same set of rules on the covered input types. The inputs generated by category E are all unknown levels, making the judgment relatively simple. The 24 test questions above are taken from these 768 questions, and they are not added together.
- Researchers have already written the interpreter, and the model only contributes with configuration. As long as the existing functions in Kavo can be directly called, they should be prioritized. Portable configurations are more suitable for environments where the original functions are not available, such as when another client needs to be compatible with existing behaviors. There is no need to compare the manpower required for developing the interpreter and the long-term maintenance costs.

**Another counterexample check is ineffective.** Assuming the maximum citation limit is reduced from 64,000 bytes to 60,000 bytes, continuing with the old configuration will result in 8 out of 12 tasks failing. A version check will pause all 12 tasks. The zero value will be automatically misused, and the zero value will also be automatically completed. This simulation only changes the threshold; the product itself remains unchanged. Another experiment involves submitting two task status sheets that pass the same old test, but they differ on one unseen status. The program pauses the distribution of this task, while other rules remain in effect. **Paused tasks should be counted as unfinished tasks.**

## 6. Recommendations for Kavo

I will prioritize having the project take over those work results that have already been produced, can be reviewed, and will still be used in the future.

1. **Automatically extracted during delivery.** First, conduct tests, migrate configurations, and reproduce the resolved issues in the most basic manner. Only the scope of application, execution methods, counterexamples, verification basis, and sources should be included for each item. Unverified assumptions and general chat messages will not automatically become default rules.
2. **Distribute by task.** First, determine what is missing from the current task. If a function can be called directly, execute it; if it can be processed using validated rules, return the result. Only when a judgment is necessary, provide the relevant conditions. Members within the authorized scope do not need to contribute or wait for the original author to go live.
3. **Record three types of failures separately.** If the index cannot be found, supplement it. If the obtained index is used incorrectly, modify the delivery method. If the rules themselves are incorrect or have expired, stop using it and review it. A single successful operation does not automatically grant global coverage rights.
4. **Determine revenue based on new tasks.** Record the number of tasks that pass the independent acceptance each time, rework, expiration interceptions, actual token usage, and the intervention time of people. Compare the net benefits of the frozen library and the continuously updated library in terms of subsequent tasks. Only when there is continued improvement in several versions is it appropriate to discuss whether the collective productivity is increasing.

This round of testing confirmed that **a reviewable work product can be separated from the original author and reused to assist another member**. It has not yet been verified whether regular development activities will automatically identify knowledge that is worth preserving, or whether a continuously expanding knowledge base can reduce the total cost of the project over the long term.
