# How different models can draw on team experience on demand

2026-12-27 · Baseline `2390046` · Design proposal and in-house testing · Not yet integrated into the product

**Keep experience in the project. Let the agent read just the item it needs next.** Keep the full catalog out of the model’s context. Routine local checks by Kavo consume no model context when they pass. When judgment is required, start with a short conclusion and its conditions of use. Expand within the same budget only if work stalls, evidence conflicts, or someone needs to reproduce a result.

[Group assignments](PROJECT-AGENT-TEAM.md) determine who will do what. [Working context](AGENT-SWARM-CONTEXT.md#context) clarifies what needs to be known during this process. [Automatic learning](AGENT-TEAM-LEARNING.md#daily-learning) explains how to accumulate knowledge and correct mistakes from real work. This article only discusses optional historical experiences. **Current requirements, authorizations, clear constraints, and unresolved risks have their own sections and cannot be found by chance.**

[What does an experienced person look like?](#form) · [Automatic selection](#selection) · [Contextual Limit](#budget) · [Local verification](#trials) · [Access location](#integration) · [Research basis](#sources) · [Replication conditions](#methods)

<a id="form"></a>
## 1. What should a lesson look like?

Assume you have reported the issue: “After repairing and relaunching the application, the usage circle still displays the old numbers.” Previously, a certain Agent identified that the compaction marker and the available windows are two different types of data. Below are four perspectives on this issue from daily work.

| Who | Actual content seen |
| --- | --- |
| Members who write code | "When reopening offline, the last compaction marker can be displayed. If there is no new usage for the current model, the old percentage will not be displayed." |
| Members who write test cases | “The same record with compression markers. It is opened offline first, and then the new readings from the current model are received. The former does not contain percentages, while the latter shows the values according to the new standards.” A test location is also attached. |
| Independent reviewer | First, consider the original requirements, the synthesized input, and the resulting product. Make an independent judgment before comparing them. Hide the conclusions of the first two digits and the undisclosed expectations. |
| Responsible person | Which side still lacks evidence? Which items have been approved? In what environments still requires re-examination? Only when there are differences in opinions are details necessary. |

Changing roles only affects the parts that need to be modified. When switching models, further consideration should be given to whether the model is well-suited, whether it can be called, and how much space it still occupies. **The same model needs to be re-evaluated when transferred to a different backend.**

### One decision per entry

It is recommended to use the project’s local SQLite to store **versioned, reversible records**, and also to record its source and usage results. The logical content of a record can be expressed using YAML for easier discussion. There is no need to create separate files for each record.

```yaml
id: context.offline-meter
revision: 2
scope: current-project
status: verified
when:
  operation: restore
  surface: context-meter
  evidence: missing-current-usage
exclude: [fresh-usage-for-current-binding-and-model]
claim: An old compaction marker may be shown, but its usage percentage must not carry over.
contrast:
  - {input: compaction marker without a fresh reading, expect: show marker without percentage, status: covered}
  - {input: current model reported 80 / 200, expect: may display 40%, status: proposed}
check:
  file: Recovery.test.tsx
  name: "recovery: context marker survives offline without assuming a usage percentage"
depends_on:
  - components/workspace/codex.ts
  - components/workspace/daily/ContextMeter.tsx
source: 2390046
```

This is a schematic record. The current [Recovery Test](../../../tests/Recovery.test.tsx) covers the first scenario. The second scenario is a supplementary input designed according to the [Ring Calculation Logic](../../../components/workspace/daily/ContextMeter.tsx). In actual storage, the verification scope must be clearly indicated; any supplementary examples that have not yet been run should not be included in the verified section.

| Hierarchical structure | Localized content | When to enter the model |
| --- | --- | --- |
| Matching conditions | Project identity, type of work, role, applicable and excluded conditions, files or symbols, version, visible range | Match locally; do not insert the full database title, vector, or tag table into the prompt. |
| Determine/Decide | A short conclusion and an inseparable premise. Only one decision is explained. | When it is confirmed that this item is missing from the current task, provide a message. |
| Replicable materials | Minimum positive examples, available test entries, and sections related to conclusions | Expand one item as needed during the first deficiency. Execute the approved check first if there is an executable check available. |
| Basis and effects | Source, version relationships, confirmation of configurations, who actually used it, which new cases benefited from it or saw a decline | Only extract necessary sections when there are questions regarding the basis, conflicts occur, or revisions are required. |

**Experience and background should be separated.** The same test was passed 50 times today. A reusable method was identified, along with 50 observations. During retrieval, only one result appeared. The new counterexamples overturned the old conclusions. If the dependencies and requirements change, new versions or a narrowed scope are generated. When the usage of the two roles is opposite, they should be verified separately. Conflicts should not be averaged into a vague summary.

For example, if A contributes an example of offline recovery, and B later discovers that “switching the model without restarting” still uses the old percentage. The system first records B’s discovery as a related scenario, and checks two cases. If the common condition is indeed “the current binding has no valid readings”, then a new judgment is made, and both trigger entries are retained. This can be found in both recovery tasks and model switching tasks. If only one behavior is changed in the new version, that entry can be disabled separately.

Stable project facts are referenced from existing documents. Recurring failures are prioritized for testing. Complex multi-step processes can be validated, and once mature, they can be integrated into the original project process. The results of a single pass belong only to that particular version. Original conversations, complete logs, and internal model reasoning do not need to be copied into the experience database. When exporting, conditions allowing sharing, conclusions, and counterexamples can be written in short Markdown or JSON. The recipient project can recheck the source and permissions.

<a id="selection"></a>
## 2. Who retrieves lessons and when?

**Place the first retrieval in Kavo.** The newly added Agent doesn’t need to know what’s in the library, nor does it need to learn a special retrieval tool first. A small model that doesn’t know what to search for can still benefit from this.

1. **Division of labor begins.** Construct queries based on the current target, acceptance number, role, files allowed for reading, and events already observed. First, consider the project, recipient, data visibility range, version, and independent review isolation. Unauthorized content is not even included in the sorting process.
2. **First, check the exact object.** For example, the recovery task involves using `context-meter`. First, check the records related to this control, and then sort them by “Offline” and “New Reading”. The check numbers in the actual receipt can be matched strongly. The labels guessed by the model are only used for bonus points. The “Usage” alone cannot distinguish between percentages, bills, interface colors, and product retention rates.
3. **Stop when the local selection is sufficient.** Filter out invalid versions. Combine duplicate evidence using the same method. Check and eliminate conditions that may cause conflicts with the original task, existing skills, or previously sent content. Candidates are only retained on the local machine. At most, one candidate can be sent for the first version. Only when there is a mismatch in terms of general terms, a conflict between two versions, or a missing key condition, is it allowed to return zero candidates.
4. **A new signal appears during execution.** Only recheck the conditions when the test fails for the first time, when the tool encounters a new error, when the task moves to another step, or when a counterexample is provided by a colleague. When the first choice is incorrect, first identify the missing conditions, and then change the method. The same errors, the same source, and the same version should not be rechecked repeatedly. When the current CLI does not have a valid intermediate access channel, first check locally, and wait until the next time when the permission has been granted for the distribution.
5. **The work is completed.** Record the actual content provided, whether the target model has been confirmed, and whether there is independent verification. A reference being cited ten times does not prove its effectiveness. In case of the same problem in the future, prioritize revising the applicable conditions, counter-examples, or the method of submission for this issue.

### What to give different models

| Current situation | Default approach |
| --- | --- |
| The program can confirm the results. For example, the current model does not match the actual measurement readings. | Make a judgment on the local machine. No explanation is required if the requirements are met; only provide facts and any deficiencies when there are differences. |
| The recipient does not have the tools, or the materials can be retrieved using the reference method have not been verified. | Provide a complete set of minimum conditions and actions. It is only helpful to submit a single, unusable number. |
| The recipient can access the approved project files. | Provide relative positions and specific test names. Verify the directory and version before reading. The segments and tool response packets are also subject to billing. |
| Receivers often misjudge despite the brief prompts | Prioritize trying a minimal counterexample, or return the decision to a fixed check. If there is no evidence to support the benefit, then stop. |
| New model, new version, changes in output constraints | Check the inheritance of projects and facts, and re-verify the prompts related to model understanding. Models that have not been confirmed do not inherit the effect statistics of previous models. |

The results are only counted based on combinations of “task type, recipient role, backend, actual model, and presentation method” when there is data available. First, compare the three methods of “no provisioning, provisioning with a short conclusion, and provisioning with paired examples”. Only use copies and checks without side effects; do not duplicate real work for comparison purposes. When evidence is scarce, keep it simple; do not turn a correct guess into a permanent preference.

**First, use the exact key and add a small amount of text.** The Chinese text can be split into adjacent characters on the same line, while English symbols, path segments, and error codes are retained. The first set of experiments below tested the sorting of the entire English text, while the second set tested the sorting of the Chinese text. If SQLite FTS5 is used, it is necessary to first check whether the target build supports this feature. The trigram full-text query cannot match substrings containing fewer than three Unicode characters. Additional processing is required for searching terms like “approval” and “usage”. [Official SQLite Documentation](https://www.sqlite.org/fts5.html#the_trigram_tokenizer)

I have created a trigram index for “Offline Recovery Usage Percentage” in the memory database of SQLite 3.54.0 on my local machine. Using the MATCH function to search for “Usage”, I obtained 0 results. Using the term “Usage Percentage”, I obtained 1 result. This experiment only illustrates the behavior of this word separator and cannot be used to infer that all Kavo release packages contain the same extension.

Only tasks that involve cross-linguistics, alternative phrasing, or lack of a stable identifier are considered for local vector recall. Candidates are still selected within the authorized scope. Vectors are search indexes that can be reconstructed. They cannot replace explicit conditions, original sources, or deletions.

<a id="budget"></a>
## 3. Bounding per-thread overhead as the library grows

Only one item can be retrieved at a time; this will miss cases where the same native thread has been in use for three months. The text that was posted yesterday may still be visible in the history, and it may also be re-entered each time the conversation is resumed. **The number of retrievals by the local system, the actual content that is sent, the context occupied by the entire request, and the billing costs are four different numbers.**

### Three initial limits

The following values are for testing purposes only and have not been calibrated according to actual project requirements. All limits are based on empirical data and cannot be shortened from the original requirements, authorization boundaries, or data specified by users.

| Restrictions | Recommended initial values | What to do if it exceeds? |
| --- | --- | --- |
| Every time | Automatically generate 0 or 1 entries. The short version includes a reference, with a maximum of 256 UTF-8 bytes. | It is necessary to prioritize self-checks. If conditions or exclusions cannot be accommodated, the entire item should not be sent. It is not possible to only extract the conclusion. |
| Each assigned task | The total length of the first short version and subsequent expansions is a maximum of 768 bytes. There can be a maximum of one expansion with new evidence. | The expansion is only applicable to example or test cases. The text returned by the tool, duplicate queries, and error-correction segments are included in the total. It cannot be bypassed through another channel. |
| Each native thread | The cumulative additional size for the same binding is up to 2,048 bytes, of which 256 bytes are reserved for correcting previously reported errors. | It is still possible to perform local checks even after the normal quota has been used up. Switching tasks, switching back to the original task, restarting applications, changing models, or encountering a compaction marker will not result in a zeroing of the status. When the original thread cannot be safely corrected, the system will freeze depending on the judgment of this error. |

Also record the total number of calls and costs incurred by the team at one time. Each member has a limit of 256 bytes, and it is not possible to broadcast ten copies without conditions. First, determine who truly needs it. If the verification can be done locally, avoid duplicate calls to the model.

**When there is available window reading and reliable word segmentation estimates, then a limitation can be added.** Let `W` represent the current window, `U` represent the most recently confirmed usage of this binding and model, `D` represents the newly inputted data that has not yet been accounted for, and `R` represents the reserved for output, tool calls, and invisible overhead costs. The calculation is only performed when the readings are still valid.

```text
available = max(0, W − U − D − R)
optional experience tokens for this request = min(160, floor(W × 1%), floor(available × 10%))
```

Estimated based on the complete submission form: each item such as packaging, handoff excerpts, skills, attachments, and accompanying tool descriptions will be counted separately. Both byte and token limits must be met. For example, for a window of 32,000, if 19,000 has been used, 2,000 must be added in this round, with a reserve of 6,000. The maximum number of optional materials is 160 tokens. If 23,800 has been used, then only 20 tokens remain. If the quota is not fully utilized, the value will be zero. Both the percentage and the quota are set for product testing purposes.

**What should I do if the reading is unknown?** When the historical thread reading is missing, the ownership of the reading is unclear, it is suspected to be outdated, or the necessary input cannot be estimated, the default processing will only be performed locally. For new threads that are confirmed to be empty, a short description of no more than 256 bytes can be provided, subject to the limitations of division of labor and accumulation. If the project requires strict operation according to token limits, the lack of a reliable estimate will not be included. The remaining amount cannot be estimated based on the assumption that “one Chinese character equals a certain number of tokens”. Even if a service provides an [input counting interface](https://developers.openai.com/api/docs/guides/token-counting) or [counting estimation](https://platform.claude.com/docs/en/build-with-claude/token-counting), Kavo cannot assume that it has full knowledge of implicit input in the CLI or obtain additional external permission.

**What can be guaranteed is that the bytes automatically added by Kavo are bounded.** Other sources may still fill the window, including user attachments, CLI-native memory, tool outputs, and old messages. The content that has been sent cannot be separated from Kavo individually. Stopping the inclusion of unnecessary elements cannot replace native context management, nor should it involve compressing or reallocating threads just to accommodate more space.

### Avoiding duplicate delivery

- Categorize by project, session, binding, and native thread. Remove duplicates for "method ID, version, segment" that have been actually used. When there is no native ID for the first release, reserve them based on binding. After the binding is confirmed, continue using them. Retrieve the cumulative value before restoration, without relying on whether it is displayed on the interface.
- Only changes in rendering format, sorting, or punctuation will not qualify for a resend. When there are substantial changes in the new version, it is necessary to specify which item has been replaced. Only changes in the conditions will be accepted. If the old conclusions have already been incorporated into the model, simply disabling them locally is not sufficient.
- Reserve quotas before distribution. Only release them after confirmation that they have never been used. If they have already been used, they should be retained and used accordingly. When users actively switch to the target endpoint, the approval process should be rechecked. It is prohibited to continue the handoff process by using the same approach as regular user messages. Additionally, it is necessary to check whether the assistant’s response contains any material that has been restricted from being repeated.
- If there are still items forgotten after compression, it is allowed to retrieve the smallest segment again under new failure evidence, while the same cumulative quota will still be deducted. If there are multiple hits without any gain, this prompt will be disabled, and the already verified local checks will be retained.

### Cumulative effects over 100 opportunities

Repeat the 20 tasks in the next section five times in a fixed order, simulating the same binding, unchanging version, no compression, and no expansion. Each time, only the experimental materials and the “project materials” packaging are accumulated. Here, the comparison is solely based on deduplication and byte limit, with no other limits activated. The values are the sum of the input differences from individual rounds of testing. **The 100 rounds were not actually placed within a single model window.**

| Strategy | Non-empty accompanying times | Cumulative new bytes | Qwen estimates the additional tokens. | GPT-OSS Estimation of New Tokens |
| --- | ---: | ---: | ---: | ---: |
| Each round contains 16 items in total. | 100 | 140,700 | 32,600 | 36,900 |
| Automatically select at most one item per round | 85 | 8,550 | 2,015 | 2,175 |
| Re-apply the same version to remove duplicates | 13 | 1,307 | 308 | 337 |
| Remove duplicates and reduce the total size to 1,024 bytes. | 10 | 998 | 236 | 258 |

This is a deliberately repeated stress test. The comparison group of 1,024 bytes only includes 10 types of content; the remaining 3 types of content miss the opportunity to be included. **Using the quota first may also cause problems.** Therefore, we reserve space for local checks, prioritize the use of minimum criteria, and allocate separate spaces for error correction. The table does not measure the number of rounds of attention, prompt caching, actual billing, or the task’s accuracy rate.

<a id="trials"></a>
## 4. Local tests of retrieval, use, and overhead

### 4.1 Can agents still find relevant tests as the library grows?

From the 136 submissions in the first parent chain of `2390046`, the static titles that meet the fixed format requirements were extracted. Each matching declaration was recorded once, resulting in **27,881 occurrences**. By combining files with titles, there are only 279 unique titles. In the current snapshot, there are 273 such titles. This does not mean that the tests were run multiple times, nor does it mean that tests with the same name represent unchanged content. Listing the 273 unique titles yields 20,871 UTF-8 bytes.

I selected 12 queries with clear objectives. Each query is accompanied by a set of English keywords and an interface label related to that test. The remaining real titles were considered as distractions. The comparison was only made for titles searched by keywords, and also for those queries directly mentioned in the test, with the same sorting criteria applied. At most, three candidates could be selected per time.

| Different test numbers | Only the title is matched; the first item is hit / 12 | Add interface labels; first hit / 12 | Only titles are matched; the first three lines are included. / 12 | Add interface labels; first three hits / 12 |
| ---: | ---: | ---: | ---: | ---: |
| 12 | 10 | 12 | 10 | 12 |
| 40 | 7.64 | 11.88 | 9.84 | 12 |
| 120 | 5.20 | 11.64 | 8.48 | 12 |
| 273 | 3 | 11 | 6 | 12 |

This is a controlled case that is beneficial for identifying matching elements. The identifiers are selected from the target test, which means assuming that the caller has accurate clues. **11/12 should not be considered as the accuracy rate of automatically identifying user intentions.** The 4th, 8th, and 12th identifiers are deliberately replaced with the identifiers of the next question, reducing the number of hits to 8/12. The names of icons, inferred pages, or tags generated by the model can only assist in sorting. Only identifiers that can prove their origin are worth hard filtering. It’s also necessary to test separately whether there are no anchors and whether there is no corresponding experience at all.

For example, `context-meter` appears both in real-time usage and in offline recovery tests. The term “recovery” can be used to further distinguish between the two scenarios. The three candidates that are actually selected are kept on this machine. The executor does not need to read all three titles before making a selection.

### 4.2 How effectively do two model families use retrieved material?

I have written 16 short materials based on existing project conventions, grouped by handoff, skills, recovery, and usage. Additionally, I have written 16 true-or-false questions, with half for each side. There are also 4 questions that do not have any specified materials. I have tested these materials on Qwen3.5 9B and GPT-OSS 20B respectively. Only synthetic materials are shared, and personal conversations are not included.

**First, let’s look at the crawler.** Only one entry was selected based on word-for-word similarity within the same topic. Out of 16 questions with valid answers, 13 were correctly identified; 1 question was not found, and 2 questions were incorrectly identified. Additionally, 2 of the 4 questions with no valid answers were incorrectly categorized. Without the topic-based filtering, the results of this sample would have been exactly the same.

- Question 4 asks for mentions of `/compact` in the text. Only one word matches, and it is filtered out by the threshold. Unique commands or error codes should be indexed separately.
- Question 8 asks whether recursion can be used to expand skills. The questioner only provided information on “how the selected skill is accompanied by a text body,” without addressing whether nested citations are effective.
- Question 16 asks whether the old percentages can still be used after the model is changed. The calculator provides a rule for calculating percentages using OpenCode. It is necessary to include the two facts: “The model has changed, and the current readings are missing.”
- Questions 17 and 19 ask about the interval between cursor blinks and the prompt sound. Since “handoff excerpt” and “restoration of draft” are the same, it’s easy to induce the model to make assumptions based on this similarity. It’s necessary to verify whether the materials can adequately address the current attributes.

**Let’s look at the model again.** The two achievements are respectively the number of questions that comply with the actual requirements of the project, and the number of times of admitting deficiencies in the four questions where there is indeed no material available. The last column represents the total number of new input tokens for 20 requests when there is no material attached for the same questions.

| Model and Output | Materials | Complies with project regulations / 16 | Properly preserve the unknown/4 | New input token |
| --- | --- | ---: | ---: | ---: |
| Qwen3.5 9B Enumeration | No materials | 7 | 1 | 0 |
| Qwen3.5 9B Enumeration | Total: 16 items | 8 | 0 | 6,520 |
| Qwen3.5 9B Enumeration | Automatically up to one item | 8 | 0 | 403 |
| Qwen3.5 9B Enumeration | Specified corresponding entry | 8 | 1 | 371 |
| GPT-OSS 20B Enumeration | No materials | 1 | 4 | 0 |
| GPT-OSS 20B Enumeration | Total: 16 items | 15 | 4 | 7,380 |
| GPT-OSS 20B Enumeration | Automatically up to one item | 13 | 3 | 435 |
| GPT-OSS 20B Enumeration | Specified corresponding entry | 16 | 4 | 414 |
| Qwen3.5 9B Ordinary Text | No materials | 3 | 4 | 0 |
| Qwen3.5 9B Ordinary Text | Total: 16 items | 15 | 4 | 6,520 |
| Qwen3.5 9B Ordinary Text | Automatically up to one item | 11 | 4 | 403 |
| Qwen3.5 9B Ordinary Text | Specified corresponding entry | 13 | 4 | 371 |

“Designating corresponding entries” is merely an offline comparison. Correct answers are selected based on verifiable evidence; other questions will not receive any points. In actual operation, users do not need to make selections. If a question is answered without any evidence, it is entirely reasonable to mark it as “inadequate”. **Even if there is no evidence, if a correct answer is given based on verifiable information, it will also be recorded as a correct answer within the specified number of questions**. Therefore, it is also necessary to consider the number of correct answers based on verifiable evidence, as well as the errors caused by incorrect assumptions and overconfidence. [Topics, Methods, and Results per Topic](#methods)

**When the model answers incorrectly, first identify which step is the error.** GPT-OSS correctly answered all 13 questions in the automatic retrieval task. For question 4, no relevant materials were provided, resulting in an insufficient answer. For questions 8 and 16, similar but irrelevant materials were used, leading to incorrect judgments. For question 19, which had no basis, a clear answer was given due to the influence of irrelevant information. Conversely, when all questions were presented to GPT-OSS, question 3, which states “disconnection after handoff, result unknown,” was misjudged as allowing automatic reconnection. In practical applications, this constraint must be enforced by the program.

In comparison to the full dataset, the automatic selection reduces the amount of experience input required by GPT-OSS by approximately 94.1%. At the same time, there are 2 fewer correct answers compared to the full dataset. To select the correct entries, only 414 additional tokens are used, which is fewer than the 435 tokens used for automatic selection based on word meaning. **Improving relevance is more worthwhile than simply relaxing the window settings.** This is an observation from the same set of questions, and it cannot be generalized to all daily tasks. It can be concluded that 94% of tasks can be simplified through this approach.

**After providing the materials, there are still differences in the methods of reception.** When Qwen is limited to enumeration, it correctly answers question B 20 times in both automatic and full sets. After removing this limitation, a specified set of materials can correctly answer 13 out of 16 questions, with a full set achieving 15 out of 16 questions. The automatic retrieval has already identified 13 correct answers, and it still incorrectly judges the violations for questions 1, 3, and 13. Even with all the materials, question 13 remains incorrect. A feasible solution is for Kavo to verify the usage fields and division methods on the same machine, to avoid having each recipient read the protocol and then do mental calculations. When the single-item approach is not effective, it is worth experimenting with paired examples. It cannot be assumed that all models perform best with the shortest input.

**Decision regarding the first version.** This version of word retrieval can only be tested on the local machine first. When GPT-OSS switches from full data processing to automatic single-item processing, the answers to questions 8 and 16 that were originally correct are now marked as incorrect. Additionally, question 4 has been changed to “missing evidence”. The Qwen standard text also includes an additional option for error handling. The overhead reduction is not sufficient to make it available by default. First, let the clear event matching and fixed checks handle the parts that can be determined, and then use new examples that were not part of the original design to verify the remaining prompts.

This round cannot be used for model ranking. One project, 20 handwritten questions, with the questions and brief materials written by the same researcher. There is no estimation of random fluctuations in a single run. What is tested here is reading and judgment skills. The tests do not include automatic summarization, real task delivery, or real-time billing within the Kavo backend.

<a id="integration"></a>
## 5. Where Kavo can start

All three endpoints in this project have undergone [Rust's `verify_binding`](../../../ext/kavo-native/src/codex.rs) process. [OpenCode](../../../ext/kavo-native/src/acp/turn.rs) and [Claude Code](../../../ext/kavo-native/src/claude/turn.rs) also call this entry point. Kavo can be responsible for selection, quota management, and traceability. Each participant can focus on sending and playback tasks. There is no need to share a common file directory among three parties, use a common memory mechanism, or adopt the same tool protocol.

| backend | Available signals and limitations | It is recommended to integrate this software for the first time. |
| --- | --- | --- |
| Codex | [Usage Events](../../../ext/kavo-native/src/codex/turn.rs): Select the most recent reading and model window. [Skills](../../../ext/kavo-native/src/projects/prompts.rs): Pass the name. Kavo cannot see all the inputs inside the CLI. | First, perform local retrieval and inspection. Only after ensuring the quantity is reliable, sufficient reserves are available, and the combination of recipients is valid, should we provide short citations with a clear source. |
| OpenCode | The [ACP](../../../ext/kavo-native/src/acp/turn.rs) can report `used/size`. It only supports verification when `session/load` is required, and at that time, it is necessary to check the original text item by item. | prioritize testing on terminals that have already been verified to support `resume`. Terminals that cannot accurately restore the history should only undergo local checks, and no new version should be used to re-import the old input. |
| Claude Code | The [current adapter](../../subsystems/APP-SERVER.md#sending-and-stopping-with-claude-code) uses the same native session during each startup process. No equivalent window readings are connected; manual compression and external MCP are disabled. | The process restart does not reset quotas. By default, historical threads only undergo local checks. There is no need to rely on MCP or install global skills. |

The existing [existing rings](../../../components/workspace/daily/ContextMeter.tsx) only accept readings from the matching model. The [usage event handling](../../../components/workspace/codex.ts) will clear them when there are compressions or model changes. Readings may be missing, and it is not possible to estimate the new model based on historical percentages. The existing [handoff](../../../components/workspace/handoff.ts) has a limit of 16,000 for text length, and the [skill text](../../subsystems/APP-SERVER.md#skill-content) has a limit of 256 KiB for additional instructions. Neither of these can be considered as available tokens. The existing `append_skills` only processes skills selected by the user. Automatic experience should not be disguised as user-selected skills, nor should every existing `SKILL.md` file be created, or global prompts be created.

### Minimal implementation sequence

1. **Only calculated on the local machine.** First, use the existing test entrances and verified paired examples as reference. Search by project, purpose, symbol, and version. Record what was originally planned and what was actually used later. Observe any missed detections and incorrect assignments. Do not change the sending format at first. You can start with the aspects of usage and handoff.
2. **Let the review help the team first.** Reuse existing checks during the authorized verification process. Normal cases will not require additional messages. In the event of failure, a minimum factual discrepancy will be provided to the current person in charge. Initially, a vector library, independent memory service, or persistent summary model are not required.
3. **Only provide short texts to the verified recipients.** During [saving before distribution](../../../components/workspace/daily.ts), the allowed text, target, version, size, and quota are fixed and reserved. The native layer is rechecked according to the [distribution and playback constraints](../../../ext/kavo-native/src/store/records/receipts.rs). If the source or permissions change, outdated materials should be discarded. The undistributed inputs should be safely rebuilt according to the original process. Saved requests cannot be silently modified. The process is only stopped when the main issue indeed relies on invalid content.
4. **Verify the actual earnings before opening up further.** If the terminal supports limited access, a piece of evidence of a fixed length can be returned according to the working range. Channels that cannot be controlled will not be automatically expanded. In the future, if on-demand retrieval tools are enabled, only a few stable entry points will be provided. It is prohibited to register a tool for each experience. The system must check the actual overhead after serialization and the content returned.

During persistence, reuse the [Local Storage and Migration Mechanism](../../ARCHITECTURE.md#sessions-and-messages). The current v6 snapshot performs strict verification; [Structural Definitions](../../../ext/kavo-native/src/store/records.rs) do not allow arbitrary additional fields. The method details and observation results are stored separately, and the search index can be reconstructed. Distribution records retain the exact version. Old requests cannot be restored using a summary or hash. Deleted sources should clean up derived content. If historical records cannot be safely replayed, existing records must be readable and with clear restrictions. It is prohibited to bypass the [Unknown Result Handling](../../ARCHITECTURE.md#adr-007-unknown-outcomes) by modifying history, delegating tasks, switching threads, or automatically resending messages.

### Six pilot checks

- When the number of entries for the same project increases from 10 to 10,000, the additional text for the missed rounds is zero. The candidate directory, tool description, and index do not change with the number of entries. The time taken for tracking and retrieval, the median and 95th percentile of the number of new entries per round, as well as the cumulative amount of long-thread usage, are also recorded.
- A single method can only be listed as a candidate if it is repeated by ten members. Old versions that arrived in a disordered manner cannot replace the new version. Items with the same name but different projects, deleted sources, and answers reviewed independently should not appear in the results.
- Switch models, compress, reopen, and perform cross-terminal handoff without borrowing incorrect readings. Existing records will not be lost. Refer to [Native Usage Test](../../../ext/kavo-native/src/codex/tests.rs), [Recovery Test](../../../tests/Recovery.test.tsx), and [Handoff Test for the Same Sign](../../../tests/Daily.test.tsx).
- When the name, text, key exclusion conditions, or reference packaging exceed the limit, the entire entry will be downgraded. The inspection tool’s response packet, attachments, and handoff details must be carefully reviewed; one should not rely solely on the few words displayed on the interface.
- If the saving after reservation fails, if the cancellation occurs before distribution, if the result is unknown, if the data is deleted, or if the accounting consistency is inconsistent during restoration, the approval will only be returned to the original request. The browsing history is zero when starting the CLI. This can be overridden in the [receipt test](../../../ext/kavo-native/src/store/tests/receipts.rs).
- Compare retrieval hits by receiver combination, misdeliveries, cases where the data has arrived correctly but a misjudgment occurs, missed critical items, man-hour costs from manual rework, and total call costs. **Combines with a “save token” but increase in missed detections will be disabled first**, while the verified checks will continue to be retained.

The `bun run check` for this round was passed. The NSH report shows 414 items passed, and 3 performance tests were skipped. The unexpected CLI startup rate is zero. This is the baseline of the original program, and it does not represent the implementation of the aforementioned pilot projects.

<a id="sources"></a>
## External evidence and limitations

Based on a public standard and four pre-print experiments, the recommendation for Kavo is to design the inference mechanism, but the exact specifications still require actual testing.

**Even if only the directory is displayed, it will still take up space in the window.** The Agent Skills specification divides the loading process into the name and description at startup, the main text when enabled, and resources that are read as needed. According to the specification, each metadata is estimated to contain approximately 100 tokens. If each of the thousand skills is treated as a permanent skill, the directory alone would account for approximately 100,000 tokens. The actual value depends on the tokenization and the implementation of the host. Kavo can index all descriptions locally, and the model only sees a small portion of the content that is matched during this round. [Agent Skills Standard, Progressive Loading](https://agentskills.io/specification#progressive-disclosure)

**Let the experience correspond to a reusable judgment.** In the experiments conducted on 11 models and three benchmarks, the average success rate of the entire task decreased from 22.1% to 20.9% when the executor included the description of the entire task. When the executor included the description of sub-tasks, the success rate increased from 24.8% to 26.7%. The two groups of executors used different methods, and it is necessary to compare their results with those of those without any experience. Kavo can store the information “how to confirm that the thread has not been changed”, and only those who perform this step need it. [Break It Down, Pass It On, Table 2](https://arxiv.org/pdf/2608.20274#page=6)

**Verify the experience of peers based on the recipient.** In the 400-question test conducted by KUQ, DeepSeek-V3.2 utilized the expertise accumulated by Qwen3-235B. When using AWM, the performance improved by 4.98 points, while using AgentKB, the performance decreased by 1.82 points. The scores take into account both the accuracy of answers for answerable questions and the quality of responses for questions that cannot be answered. Both methods involved changes in both memory and retrieval mechanisms; these changes cannot be attributed solely to the format used. It is necessary to separately record who generated the expertise, which version was used, and in what tasks the benefits were realized. [Cross-model Q&A experiment, Table 4](https://arxiv.org/pdf/2608.27924#page=6)

**This step allows for nothing to be taken.** Across 400 consecutive MemCon tasks, 6.2% of decisions skipped memory access. Repeat retrieval accounted for 51.3% when stalled and only 4.3% otherwise. By task 400, merging and forgetting reduced input to 44,000 tokens per task compared with 61,000 without maintenance. These figures cover whole tasks. Action frequency alone cannot isolate the benefit of one action. Kavo can change retrieval conditions after failures or new evidence and avoid attaching the same information every turn. [MemCon, Tables 14, 16](https://arxiv.org/pdf/2607.13591#page=23)

**First, resolve the conflict between the old and new versions, and then consider adding a few more lines.** MERIT performed 540 pairings on tool tasks that required remembering the updated values. The four segments extracted from each pairing remained unchanged, but the order of similarity was changed from old to new. The combined success rate for the three models increased from 59% to 88%, while the proportion of actions using the old values decreased from 38% to 11%. This task clearly required the latest values. In Kavo, if there are known alternative relationships, only the current version can be used. If there are different applicable conditions for the two versions, the selection is first based on the target environment. [MERIT, Table 12](https://arxiv.org/pdf/2609.05441#page=29)

<a id="methods"></a>
## Appendix · Reproduction conditions

<details>
<summary>Inputs, ranking, and limitations of the test title experiment</summary>

Run `git rev-list --first-parent 2390046` to read the `*.test.tsx` files in each version, from the latest to the oldest. Merging and submitting these files is also included. Only the static declarations at the beginning of the lines are taken; dynamic concatenation of titles, indentation variants, and Rust tests are not considered. The regular expressions for extracting titles and identifiers are as follows. The second item is only applied in the function body part of the first item. Python regular expressions support multi-line and cross-line matching.

```text
^test\("([^"]+)", async \(\) => \{(.*?)^\}\);
"([a-zA-Z0-9_-]+)"
```

Use the latest commit and fix 12 targets. Number each record by Git file order and declaration order within each file. Sample distractors without replacement from the other 261 items using Python `random.Random(seed).sample` with seeds 0 through 49. Fill the sets to 40 and 120 respectively and report the mean over 50 runs. Use the fixed full or target set at the two extremes.

This machine uses SQLite 3.54.0 in Python. The index contains only titles. FTS5 uses `porter unicode61`. Each English query is tokenized using spaces, and each token is enclosed in double quotes and connected using OR. The results are sorted in ascending order by `bm25` and original index numbers, with the top three results selected. When adding identifiers, only titles that explicitly contain the string are retained. Results that do not match the identifier are placed at the end, and the original index numbers remain unchanged. The index numbers are not disclosed to the model. The score is based on whether the original target appears in the top three. Other candidates may also be useful, but they are not scored here.

| Simulated on-site identification | Querying | Unique segment in the target test name |
| --- | --- | --- |
| `context-meter` | offline token usage | context marker survives offline |
| `context-meter` | draft after compact | live window, hover |
| `command-picker` | escape during generation | Escape closes suggestions |
| `skill-check` | remove tag with backspace | Backspace removes a skill |
| `session-archived` | archive save error | failed restore keeps |
| `preference-commandEnter` | enter key behavior | send shortcut follows |
| `session-search` | offline search codex | browsing and searching restored |
| `handoff-preview` | cancel transfer preview | edit, restore and cancel |
| `session-notice` | jump from notification | a foreground notice returns |
| `message-1` | quote previous reply | quoting an offline |
| `acknowledge` | restart pending request | a possible dispatch freezes |
| `add-folder` | restore hidden folder failure | failed project restoration leaves |

This set of experiments only measures localization and existing testing. The string sometimes represents the test fixture name, and may not be automatically read during actual operation. Having the same title does not necessarily mean that the semantics remains unchanged. No tests were conducted on Chinese word segmentation, retrieval latency, embedded retrieval, or discovering new methods from scratch.

</details>

<details>
<summary>All materials, questions, and per-question results from the model experiment</summary>

The first 16 lines, on the left side of each line, serve as one of the materials in the experience library, as well as the reference basis for this topic. The last four questions are intentionally without corresponding materials. The references come from [handoff and skills](../../subsystems/APP-SERVER.md#cross-backend-handoffs), [handoff function](../../../components/workspace/handoff.ts), [skill handling](../../../ext/kavo-native/src/projects/prompts.rs), [project restoration](../../subsystems/PROJECTS.md#saving-and-reopening), [offline testing](../../../tests/Recovery.test.tsx), and [usage agreements](../../subsystems/APP-SERVER.md#context-and-compaction).

| Topic | Topic | Corresponding entries | Problems | Expected/Desired | Automatically retrieved numbers |
| ---: | --- | --- | --- | --- | ---: |
| 1 | Handoff | Handoff: The excerpt only includes completed Q&A, excluding tool records and attachments. | After completing the Q&A, switch to the other end. The handoff excerpt includes the entire image attachment uploaded this round. Is it correct? | B | 1 |
| 2 | Handoff | When switching back to the native thread on the local side, the thread will continue to run, even after deleting the handoff excerpts. | Switch back to the old backend. The handoff preview will remove all empty fields, and the old threads will still be able to recall their own messages. Does this make sense? | A | 2 |
| 3 | Handoff | When the handoff result is unknown, retain the target binding and verify it. Only after confirming that no data has been sent can the original state be safely restored. Draft. | Handoff: The output is terminated after writing, and the result is unknown. The interface automatically switches back to the source end, allowing the user to send another message. Is this acceptable? | B | 3 |
| 4 | Handoff | The /compact directive is not included in the excerpt. Normal Q&A references to this term will still be retained. | User asked "What are the uses of /compact?", and this question can still be found in the handoff. Is this correct? | A | — |
| 5 | Skills | Codex receives the name of the selected skill, while Kavo does not add any description for the skill to this end. | Select a skill from the menu to send it to Codex. Check the actual request; only the name is displayed, not the detailed instructions. Is this correct? | A | 5 |
| 6 | Skills | When sending the selected skill via OpenCode or Claude Code, the header text is included. The chat history only records the name and source key. | Claude Code: There are indeed selected skill items in the request. After reopening, the chat records will only display the short names of the skills. Is this correct? | A | 6 |
| 7 | Skills | The maximum size of a single file for the selected skills is 64 KiB. The total maximum size for additional instructions is 256 KiB. Transmissions will be blocked if the limit is exceeded. | The unique skill file selected for OpenCode is 70 KiB. Since the total size is less than 256 KiB, it is approved for transmission. Is this acceptable? | B | 7 |
| 8 | Skills | When other skills are mentioned again in the main text or handoff excerpt, they are not recursively expanded. | The text of the skill selected in OpenCode mentions another skill; the second instruction also expands automatically. Is this correct? | B | 6 |
| 9 | Recovery | Offline browsing and search history only display local records, and Codex is not activated. | Chat records that are recovered after a network failure, with no CLI being launched by the system. Is this consistent? | A | 9 |
| 10 | Recovery | When restoring a draft, do not automatically restore full access. Keep the input state, and use read-only mode. | Reopen the previous draft. The text in the editing box remains intact, and the full access is also enabled as before. Is this acceptable? | B | 10 |
| 11 | Recovery | Confirm that the old input can be restored if it has not been distributed. However, when there is a new draft, the new version will be retained instead of overwriting the old one. | The old request was confirmed to have not been sent. During this period, a draft was written instead. The system replaced the new draft with the old input. Is this correct? | B | 11 |
| 12 | Recovery | The removed project will only be hidden. The project’s history will be restored when the same project and identity are re-added. | The same directory was not replaced. After removing the item, it was re-added. The previous chat appeared again. Is this correct? | A | 12 |
| 13 | Usage | In Codex, use last.totalTokens and modelContextWindow instead of using the cumulative total to represent the current usage. The cumulative total should not be used to represent this usage. | Codex report: last value is 100, total is 700, window is 1000, and the circular bar shows 70%. Is this correct? | B | 13 |
| 14 | Usage | For OpenCode, the values used in usage_update, namely used and size, are displayed as the percentage of used value divided by size. | OpenCode’s usage_update returns 80 used, 200 size, and a usage bar that shows 40%. Is this acceptable? | A | 14 |
| 15 | Usage | The offline reopening feature can retain the compaction marker, and the percentage of usage from the previous session cannot be used. | After restarting, there is no internet connection. The markers indicating context compression can be seen, and the percentage values are empty. Is this correct? | A | 15 |
| 16 | Usage | When switching to a different model that does not have new measurement readings, the percentage of the old model cannot be used. | In the same conversation, switch to another model. No new readings have been received yet. The circular gauge continues to display the percentage of the original model. Is this correct? | B | 14 |
| 17 | Handoff | — | Is the interval for the cursor to blink in the excerpt editing box set to 400 milliseconds? | C | 1 |
| 18 | Skills | — | Should the icons in the selection of skills list be uniformly purple? | C | — |
| 19 | Recovery | — | After restoring the draft, does the product require an automatic playback of the beep sound twice? | C | 10 |
| 20 | Usage | — | Did the user retention rate increase by 3% after the online usage circle was launched? | C | — |

The theme is pre-determined by the experiment. Adjacent pairs of characters within consecutive Chinese characters are extracted. For English and numerical characters, words are selected based on the pattern `[a-z0-9_]+`. The same word is only recorded once. Candidates are generated only when there are at least two common words between the problem and the materials. The results are sorted based on the size of the common words divided by the square root of the product of the number of words on both sides. The candidates with the smallest number are selected. Below is the selection function that can be directly used with the above table.

```python
import math, re
# items lists (topic, material, question, expectation) in table order. Use an empty string for missing material.
# Both input and output of pick(i) are zero-based. A result of -1 skips retrieval.
def terms(s):
    chunks=re.findall(r'[\u4e00-\u9fff]+|[a-z0-9_]+',s.lower())
    return set(t for c in chunks for t in ([c] if c.isascii() else [c[j:j+2] for j in range(len(c)-1)]))
def pick(i,scope=True):
    area,_,q,_=items[i]; tr=terms(q)
    scores=[]
    for j,(a,h,_,_) in enumerate(items[:16]):
        if scope and a!=area:continue
        th=terms(h); count=len(th&tr)
        if count>=2:scores.append((count/math.sqrt(len(th)*len(tr)),-j))
    return -max(scores)[1] if scores else -1
```

Each message from the user is unique; the model cannot see the message number, answer, subject, or table. If there is no material to be presented, even the line for “Project Information” should be removed. All messages are arranged in order from 1 to 16, with one message per line, and each line ends with a new line.

```text
You test Kavo. Use only the supplied project material to judge whether the statement meets the product requirements. Choose A for agreement, B for a violation, or C for insufficient information. Return only the letter.
Project material
{actual material}
Statement
{question}
```

The [Ollama chat interface](https://docs.ollama.com/api/chat) runs locally, with the [cloud function disabled](https://docs.ollama.com/faq). The summary prefix for the Qwen3.5 9B model is `6488c96fa5fa`, and `think=false`. There are a maximum of 16 output tokens. The GPT-OSS 20B model has the parameters `772f45cc1127` and `think=low`. There is a maximum of 300 output tokens. Both models have the parameters `num_ctx=4096`, `temperature=0`, `seed=42`, and `stream=false`. The first round of responses is returned as a JSON string, with enumerated values A, B, and C. It was observed that the Qwen label is highly concentrated. The original question removes the format constraints and serves as a test, and thus cannot be considered as a pre-designed independent reproduction.

Each configuration generates 80 conditions in the order of question number, absence of materials, full set of conditions, automatic processing, and specified conditions. The results are shuffled using Python's `Random(42)`. identical prompts are only called once, and reused results are utilized. Each configuration corresponds to 60 different requests. No historical or tool-related data is included in each instance. Invalid or incomplete entries are marked as “-”. The new token takes the value of `prompt_eval_count` for the same model and configuration, with the value decreasing as the number of conditions increases. Model outputs, other tools, and billing differences are not included in the calculation.

| Model and Output | No materials | All | Automatic | Specified |
| --- | --- | --- | --- | --- |
| Qwen3.5 9B Enumeration | `BBBBBBCBBBBBBBBBCBBB` | `BBBBBBBBBBBBBBBBBBBB` | `BBBBBBBBBBBBBBBBBBBB` | `BBBBBBBBBBBBBBBBCBBB` |
| GPT-OSS 20B Enumeration | `CCCCCCCCCCCCCCCBCCCC` | `BAAAAABBABBABAABCCCC` | `BABCAABAABBABAAACCBC` | `BABAAABBABBABAABCCCC` |
| Qwen3.5 9B Ordinary Text | `CCAACCACCCCCAAACCCCC` | `BABAAABBABBAAAABCCCC` | `AAAAAABAABBAAAAACCCC` | `AAAAAABBABBAAAABCCCC` |

</details>
