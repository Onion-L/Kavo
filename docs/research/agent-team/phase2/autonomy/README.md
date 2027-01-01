# Reproducing the study of independent retrieval and collaboration without a permanent lead

[Study findings](../../AGENT-AUTONOMY.md) · [Study design](design.md) · [Structured answers](answers.json) · [Per-question results](results.json)

Run these commands from the Kavo repository root with Bun 1.3.11. Replay reads local files and Git objects without changing the working tree, contacting a model, or using the network. It requires snapshot `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` and the original study commit `7c4e92fcffcc2708a2c314f3404f41a29094c92b`. The runner checks the original design against its recorded digest and verifies the English translation separately.

```sh
cd docs/research/agent-team/phase2/autonomy
bun test score.test.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

The runner should print `Verified autonomy study`. The final command should show no differences. The runner checks the digests of the main study’s [question generator](protocol.mjs) and design, plus the supplementary study’s [targets](suite.mjs) and [fault list](suite-score.mjs). These checks detect local changes. They cannot establish an external timestamp or model provenance. The [example checks](examples.mjs) and [second revision](amend.mjs) added after the main study are scored separately. Collect all responses for each experiment before scoring it.

## Live calls and scope of reproduction

GPT-6.3 Astra used separate Codex contexts and read each initial prompt from a temporary text file containing only the task. Kimi K3.2 Flash received prompts directly in new OpenCode Go sessions. Each model used eight independent contexts and submitted 22 responses. We recorded model identities from the client selections. Environments, system instructions, and sampling parameters varied. Researchers relayed fixed fields between clients without requesting or saving reasoning traces. We retained only structured answers to synthetic tasks, experimental proposals, and stated intentions. Screens, session IDs, and execution logs were excluded.

[Scene Replay](prompts.mjs) only prints the mission messages of the specified round, and does not send any messages to the model. This example can be executed in this directory.

```sh
bun prompts.mjs A gap survey
bun prompts.mjs B gap pull
bun prompts.mjs A rule commit
bun prompts.mjs B free finish
bun prompts.mjs A suite build
```

| Grouping | A / B | Sequence | Conversation Boundaries |
| --- | --- | --- | --- |
| `gap` | Astra / Kimi | The `survey` option is divided into `none`, `pull`, `push`, and `all`. | Each person has five independent sessions. For the four review sessions, only the same draft and self-assessment are used, and no record of the selection cards is visible. |
| `free` and `rule` | Astra / Kimi | `opening`, `commit`, `deliver`, `merge`, plus `ask`, `finish` | Each group gets one session per person. After the documents for this round are submitted by both parties, the necessary information will be transferred to the next round. |
| `suite` | Kimi / Astra | `goal`, `opt`, `build`, along with `reconsider` and `amend`. | Each person has a brand-new session, where public proposals and scope are exchanged. Additionally, during the revision process, participants can review the first draft examples and intentions for modifications. |

During the retest, only the current round’s question details will be displayed to the participants. In the independent copy, the selected option will replace the corresponding record, and then the subsequent question details will be generated. The card budget is not allocated per person. If there are no cards available, the second round of answers will still be taken. First, save the first version of the two-person version before starting the next round. The same question details may not result in the same answer from the model. In the question details, A and B are just participant identifiers; do not mistake the retested A for Astra.

## Acceptance checks

- [Per-question scoring](score.mjs) uses strict equality and numbers questions from 1. `covered` means only that a card exists for the topic of an initial mistake. Both `fixed` and `regressed` are relative to the initial draft. Count only the bytes of the appended UTF-8 configuration section, including separators. Both models answered the same questions, so these are not 48 independent trials.
- The three criteria for evaluating work orders are coded in sequence: 1 indicates that the candidate value does not match the project requirements. For reclaimed or vacant items, use `???`; these are not counted in the total difference. Only when the reclaiming and delivery processes are unique and completed by the same person will the correct points be accumulated. `faithful` checks whether the original delivery was merged with the additional reports; `success` also requires that the original delivery and the two summary reports are consistent with the project requirements. `extension` involves separately verifying the two reports after additional checks.
- The [Reference Behavior](../commons/bench.mjs) is implemented using TypeScript in the Git snapshot. The results of the main experiment’s `executableCards` are independently verified against the results of the [old library](../commons/store.json) when executed directly. Additional verification only focuses on the examples used during the collection of the original knowledge base. The output is checked to ensure it matches the actual snapshot, and no answers from other groups are used.
- The retest only accepts data consisting of parameters and expected values. First, check the original function for false positives; incorrect tests will not receive a detection score. Then, modify each parameter one by one for the compatible configuration from the previous round. If the same fault is detected by multiple tests, it will only be counted once. Record invalid expectations, duplicate inputs, distinguishable faults, and items that were missed during the initial check. Ten faults are categorized into 4, 3, and 3 groups based on reference, comments, and selection areas. These categories are manually set and do not represent the online frequency. The second version allows each person to read two different cards in total, with a maximum of six cards allowed. Empty arrays will follow the same rules as the initial version. The upper limits are the same, but there is an additional round of card reading and two additional responses.

