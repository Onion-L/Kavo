# Reproducing the shared knowledge base study

[Research Conclusions](../../AGENT-COLLECTIVE-MEMORY.md) · [Prearranged agreement](design.md) · [Work results stored in the database](collect.mjs) · [Frozen Project Knowledge Base](store.json) · [Results per question](results.json)

The Kavo repository containing the Git object `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` uses Bun 1.3.11. It calculates the synthetic data of the read-only Git snapshot and this directory, without invoking any models, without accessing the internet, and without switching project versions. The following commands are run from the root directory of the repository.

```sh
cd docs/research/agent-team/phase2/commons
bun collect.mjs | diff -u store.json -
bun checks.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

The comparison should show no differences and the main entry point should display `Verified`. Recomputing verifies the results for the recorded answers. Asking the models again may produce different answers.

## Turning completed work into reusable knowledge

1. The [problem set](bench.mjs) reads from `quoteState.ts`, `progress.ts`, `usageData.ts`, `appearanceTheme.ts`, and the pure data module `codexThemes.ts`. After translation, it is confirmed that there are no runtime imports. The input and return values are compressed using a fixed outer interface; for example, reference error messages are converted into error types. Model requests only contain synthetic data.
2. The [Task Generator](prompts.mjs) only provides the input and actual output of `evidence` to the contributors. The two authors have complementary roles in their work. The [Kimi Deliverables](kimi-work.json) and [Astra Deliverables](astra-work.json) are migration configurations, and no additional knowledge articles are required.
3. The [Collection Program](collect.mjs) takes fields according to a predetermined schedule, calling the [capture](library.mjs) function for each item. It only accepts the specified data types. It supports playback of visible examples and additional verification steps. There is duplicate input in both groups. `tested` represents the number of executions, and `results.admission.unique` provides the actual number of unique entries after deduplication. Projects, versions, operations, authors, parameters, and the number of verifications are generated only after the verification is successful. Invalid parameters do not overwrite existing entries. Two configurations are both valid, but they conflict with each other. As a result, the entries enter a state of conflict. The model output is always treated as data, and the code provided by it is not executed.
4. The [Request Generator](packet.mjs) removes duplicate entries based on the operation identifiers in the task. Only parameters are retrieved if the project, version, license, and valid status match, and then they are converted into readable fields. The full database group only allows access to other authorized entries within the same project. The permissions here are for test purposes and are not yet connected to the product’s permission system. No natural language intent inference is performed.
5. [Take over the Worker](receiver.mjs). Create a new environment, use read-only frozen libraries, and fixed interpreters. After receiving tasks and authorization scopes, perform operations by checking the libraries. It does not import original answers, scores, or Kavo reference functions. If there are missing items, return `abstain`. The business-valid `null` values are separated from the missing items. Share the file system with the main process; there is no system-level isolation.
6. [Negative comparison](checks.mjs) verifies duplicate submissions, unqualified changes, additional fields, modifications to reader copies, conflicts with the same key, out-of-bounds issues, and irrelevant entries. Conflicts are represented by mappings where both versions pass the old example, but provide different explanations for states that have not been verified. This only stops distribution; no automatic adjudication is performed. The version key uses the entire submission, and the cost of security is that irrelevant changes may also render the entry invalid.

## Collecting new model responses

Each command only prints a task. Each delivery is to a brand-new, independent model context. Specify the recipient using `kimi` or `astra`. The initial draft, the subsequent handling, and the final verification do not carry over from the previous round of submissions. Both contributors only submit once each. To preserve the original results, please run the replacement sample in a copy and update the corresponding JSON.

```sh
bun prompts.mjs kimi
bun prompts.mjs astra
bun packet.mjs kimi main none
bun packet.mjs kimi main examples
bun packet.mjs kimi main demand
bun packet.mjs kimi main all
bun packet.mjs kimi late none
bun packet.mjs kimi late demand
bun followup.mjs map
bun followup.mjs formula
bun fresh.mjs kimi none
bun fresh.mjs kimi demand
```

There are 14 test reports in the main experiment. Each of the two models has 1 report, 4 reports for the pre-period comparison, and 2 reports for the delayed comparison of the separate context. Additionally, 4 reports will be added for subsequent tests, totaling 22 reports. Astra uses the Codex independent model context to read a single temporary question, while Kimi uses OpenCode Go independent sessions to obtain the same question context from the same generator. Researchers transferred the model test reports, started the commands, and checked the format. No manually selected items were included in the database or any score adjustments were made. The default reasoning settings were used on both sides. There are no comparable complete token and billing data.

## Result fields

- [Main experiment results](answers.json) are saved by recipient, stage, and conditions. `none` indicates no additional information; `examples` refers to relevant original examples; `demand` refers to relevant parameters; `all` refers to the entire database. Each row must be identical to be considered correct. Order, type, and capitalization are all considered. Indexing starts from 1. `fixed` and `lost` refer to the same question without any material answers. `seen` refers to inputs identical to the author’s examples. There is no overlap in the first three batches; the fourth batch includes three items for lookup. Each batch contains 6 questions per side. For the same request in the first three batches, the fourth batch uses a new session.
- [Calculation Entrance](run.mjs) – Statistics of UTF-8 bytes. `materialBytes` includes the headers and line breaks of additional materials. `taskBytes` represents the standard user interface, excluding client system commands, temporary file reading commands, or responses. The cost table only estimates the input length for equal reuse, without estimating the actual bill.
- [Expression Method Test](followup.mjs) reads the S-parameter and automatically outputs boolean conditions. Only two questions change this section. [Answer Sheets](followup-answers.json) and [Independent New Question Answer Sheets](fresh-answers.json) are separate from the main results and do not enter the main criteria.
- [Program Reuse](replay.mjs) executes 192 tasks on each of the four new Workers. The 768 tasks are unique and differ from the author’s and main test inputs. They are all variants of the fixed generator; for example, E only covers unknown levels. [New Task Sampling](fresh.mjs) uses the first 12 bytes of the fixed submission number to select one task from each category across three sections. There are 12 tasks in each direction, from these 768 tasks. These tasks are not repeated as additional program samples. Additionally, there are 12 tasks related to human-based threshold changes, which test the effectiveness of the versioning mechanism.
- The SHA-256 hashes of the pre-agreement, the main test question set, and the question surface generator are `e899cf9ee2dfd9daac86242e75d2fcdecb83c2ad0e90a7318517325354839571`, `dbf3477d7c2a793a6ceeaff8a6437c9b9a2a5eb8b514ea71a833510a5724758a`, and `bb8ded8386065b2780e3cda4291fdb51363ee560f3507e6dfb006bbe56f6c9da`, respectively. The hashes are used solely for version identification.
