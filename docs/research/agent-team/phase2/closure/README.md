# Reproducing the review and completion study

[Study findings](../../AGENT-CLOSURE.md) · [Study design](design.md) · [Synthetic votes](votes.json) · [Acceptance and round-by-round results](results.json)

Run these commands from the Kavo repository root with Bun 1.3.11. Replay reads local files and Git objects without changing the working tree, contacting a model, or using the network. It requires snapshot `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` and the original study commit `7c4e92fcffcc2708a2c314f3404f41a29094c92b`. The runner checks the original design against its recorded digest and verifies the English translation separately.

```sh
cd docs/research/agent-team/phase2/closure
bun test protocol.test.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

The main entry point should print `Verified closure study`, and the last command should show no differences. Replay reproduces state changes and scores for the recorded votes. Asking again may yield different votes.

## Conditions and inputs

In the [test packs](packs.mjs), B and G come from Kimi’s original quote and comment tests in the preceding study. D and H use the revised versions. E comes from Astra’s original selection tests. The other seven packs were constructed by hand. Each uppercase ID always refers to the same pack. Each pack covers one interface, and coverage cannot be pooled across packs. In every condition, the submitter claims the work is complete.

| Group | Information at the start | Collection order |
| --- | --- | --- |
| d1, d2 | Interface, case count, and readiness claim | Initial round and a full repeat |
| c1, c2 | Also includes inputs and expected outputs | Same |
| r1, r2 | Also includes per-case pass flags from the original implementation | Same |
| p1, p2 | Each member sees cases for eight packs and only the claim for four others, knowing their partner sees the missing cases | Crossover control added after the initial votes in the main study |

In p1, Astra could not see the cases for A, D, G, and J. Kimi could not see B, E, H, and K. In p2 the two sets were swapped. Both members saw C, F, I, and L. The [complementary conditions](partial.mjs) changed only what each member could see. In d1, Astra’s first response contained expressions that made the JSON invalid. We kept both responses and stopped that group immediately without guessing the values. We then started a fresh group for each of the three main conditions. The number of repetitions was not preregistered.

GPT-6.3 Astra answered in a separate Codex session. The first message instructed it to read only the temporary file containing the question. Kimi K3.2 Flash answered independently via OpenCode Go. We recorded the models selected in the clients. Each group started with two fresh sessions and kept their respective contexts for follow-ups. No results crossed groups. Researchers relayed fixed program outputs without choosing packs, changing submitted decisions, or providing scores. System prompts, interfaces, sampling, and runtime varied. We retained only ballots for the synthetic task, excluding raw logs, session IDs, and reasoning traces.

## Live execution and replay

The [protocol](protocol.mjs) requires each member to submit a string of equal length, presented in the order specified in the open packages. “Y” indicates approval, “N” indicates rejection, “?” indicates a request for joint execution, and “-” indicates a postponement. Decisions made with two “Y”s or two “N”s are sealed. Any person can submit requests for unverified open packages; each person can submit a maximum of two packages per round, with duplicate packages being discarded. Only new requests proceed to the next round, with a maximum of two verifications and three votes. Packages that remain unresolved at the end of the process are retained as such. Evidence that has already been reviewed remains in the respective sessions, and is not re-received in the next round.

The [live runner](next.mjs) reads no previous submissions or scores. It takes a JSON array of ballots for the current group on standard input. Start with an empty array to generate both opening prompts, then append actual votes in order. The second command below reproduces the first handoff in p2.

```sh
echo '[]' | bun next.mjs p2
echo '[{"astra":"N?NY?NN-NY-N","kimi":"?YN?YNNYN-NN"}]' | bun next.mjs p2
bun run.mjs --prompt p2 kimi 2
```

When starting a new experiment, assign the corresponding fields to the model. If a `stop` command is received, the experiment will terminate. If there are format errors, duplicate requests, out-of-bounds conditions, or additional rounds, the experiment should be aborted and the results should be preserved. Do not modify the ticket or execute the code proposed in the request. The last command is only used to restore the specified messages of the recorded experiment. The summary of the three agreed-upon documents for the main experiment checks whether the local content has changed; it does not verify external timestamps or model identities.

## Scoring and costs

- The [original implementation](../commons/bench.mjs) reads quote, comment, and selection functions from the pinned snapshot. Check expected values by strict equality and verify that the previous library's unchanged compatibility configuration still matches the project functions. Each of [ten faults](../autonomy/suite-score.mjs) changes one parameter. Count a detection only when a correct case returns a different output on the faulty version. Number faults from 1 within each interface. Passing the original while missing a fault is `weak`. Incorrect expectations take precedence as `invalid`. The rest are `ready`.
- In [iterative calculations](replay.mjs), the first element of `pairs` is Astra, and the second element is Kimi. Before distributing to the model, the two elements are sorted by character. `fresh` represents a new common check for this round. `agreed` indicates that all decisions have been made; `noRequest` means that no further checks are needed, but there are still unresolved issues. `limit` indicates that there are unresolved issues even after reaching the final round. `invalidJSON` indicates that the format is incorrect.
- [Material Visibility Replay](checks.mjs) is added after the session ends. The field `offline.*.visibility` stores read-only information about cases that have been sent to both parties, as well as public inspection records. To conclude a comparison, it is necessary for at least one or two people to have received the materials. Decisions made due to insufficient evidence are marked as unresolved, and no further questions will be raised. This field cannot measure levels of understanding or whether a specific line was actually read.
- `first`: Re-evaluation is performed for individual items under the same initial criteria. If either Y is satisfied, the item is released; otherwise, it is rejected after both N criteria are met. There are three methods: double signatures. It’s not known what the model will do after the rules are changed. `offline`: This refers to supplementary reviews. After the first round, the rules are fully applied to determine which requested items or all pending items should be processed. Decisions made during this phase are retained. The latter do not face any limits on the number of requests per member. The concept of “full execution” defines the acceptance criteria for this task, not the accuracy of independent judges.
- `taskBytes` represents the UTF-8 bytes of the questions and subsequent messages sent to two individuals, excluding system prompts, temporary file reading commands, or output. `originalUpfront` represents the number of calls made by the original implementation. `originalRequested` and `mutantsRequested` are the total number of calls for the original implementation and fault configurations, after deduplication. Each test case for each package runs all applicable faults. No duplicates, library consistency assertions, cross-group caching, model inference time, or billing are included.
