# Reproducing the study of reopening completed work

[Study findings](../../AGENT-REOPEN.md) · [Study design](design.md) · [Structured answers](answers.json) · [Per-item results](results.json)

## Offline verification

Run from the Kavo repository root with Bun 1.3.11. Replay works offline without a model account or a checkout change. The runner reads the original implementation from Git tree `7a21308b37768ad59491ba5af99e83655d19d374`, shared by the previous round’s `9a9260b6a5442a4550c6ecc54830d92a90d39fc1` and this repository’s `6b9c6843d44f3dbea25a8c29ef250af4a8b86a09`. The tree stays stable across changes to commit IDs. Replay also needs the original study commit `7c4e92fcffcc2708a2c314f3404f41a29094c92b` locally to verify the recorded design and the English translation separately.

```sh
cd docs/research/agent-team/phase2/reopen
bun test reopen.test.mjs
bun run.mjs
bun run.mjs --json | diff -u results.json -
```

The main entry point should display `Verified reopening study`, and the final comparison should show no differences. It also verifies digests of [design.md](design.md), [protocol.mjs](protocol.mjs), and [engine.mjs](engine.mjs) to detect drift. Digests cannot prove an external timestamp or model provenance.

## Live execution and replay

Each group used two new sessions. GPT-6.3 Astra read a temporary file containing only the opening scenario through Codex. Kimi K3.2 Flash received the same type of material directly through OpenCode Go. We recorded each client’s model selection. Each member first nominated items, then reviewed the same public evidence in their original session and submitted a final decision. Researchers relayed program outputs without choosing the scope or revealing scores. Environments, system instructions, reasoning time, and sampling settings varied. Three groups used six sessions and returned 12 valid responses. In the first complementary group, the client explicitly marked one of Kimi’s final reviews as interrupted and undelivered. Resending the same material in that session produced a final review, bringing the total to 13 attempts. That context may contain duplicate inputs. Only structured responses to synthetic tasks were saved.

| Conditions | Details of Astra | Details about Kimi |
| --- | --- | --- |
| `both` | All | All |
| `odd` | a, c, e, g, i, k, m | b, d, f, h, j, l |
| `even` | b, d, f, h, j, l | a, c, e, g, i, k, m |

Everyone has original use cases, benchmark rules, titles for each event, and interfaces. In the complementary group, one cannot see the detailed changes in the other half. Any generated message can be viewed in this directory.

```sh
bun run.mjs --prompt odd astra first
bun run.mjs --prompt odd kimi first
bun run.mjs --prompt odd kimi final
```

The last command uses the previously entered first answer to reconstruct the public receipt. During the re-measurement, only the respective first answers are displayed. After both parties submit their answers independently, the `first({astra,kimi},execute)` function is called with the new first answer. If the return value is empty, the process ends. The re-questioning of the model does not guarantee that the existing results will be copied.

## Scoring rules

- In the [Test Packages and Events](protocol.mjs) section, uppercase letters refer to previous successful packages, while lowercase letters represent independent scenarios. The letters B, D, E, and H are taken from the [Original Deliverables](../autonomy/answers.json), and the letter J uses the same input as in the [Previous Question Bank](../closure/packs.mjs). There are a total of 20 lines in the five packages. Only packages for the same interface can be nominated. `aB` indicates the sign-off of B under scenario a.
- The [runner](engine.mjs) reads `components/workspace/daily/quoteState.ts` from a fixed Git tree. It checks that each replacement site is unique and no external imports remain after transpilation. Only predefined in-memory substitutions run. Model submissions contain no executable code for the runner. Check baseline expectations first and retain the preceding study's findings for existing fault coverage. Runtime changes check whether `failed` is nonempty. New acceptance criteria check whether `caught` is empty. Both use row numbers starting at 1. Mark m as `unavailable` because it cannot run. Cross-check original implementations, variants, receipts, and model recommendations individually.
- The `first` comparison in [Evaluation](score.mjs) involves the first-round individual evaluation, union, and intersection. Both the union and intersection are offline recalculations for the same nomination. There is no requirement for the model to use another system. The `final` comparison is for the final review, and `verified` is the determination after deduplicating all nominations from the first round and the final review. The new scope is not sent back to the model. `verified.keep` only lists the sign-offs that have actually been checked and maintained; sign-offs that have not been checked remain in their original state. Missing evidence and no impact are separated. `missingHold` and `otherHeld` are used to count the missing and multiple holds, respectively.
- `costs.rows` refers to the actual number of test rows that can be executed after deduplication based on requests. The original startup check, calculation of total rows, re-generation of test cases, offline comparison, and client interruptions are not included in this calculation. A single check will run all test cases within the package. The number of bytes represents the number of test cases and responses corresponding to successful submissions. This number does not equate to tokens, prices, or time. If 13 events intersect with all five packages, there are 65 possible combinations. With 22 interfaces remaining under constraint, if one of these interfaces is missing, the remaining 21 interfaces will be checked, totaling 85 rows. It is not claimed that all irrelevant interfaces will be executed.
- `replay` adds one extra nomination or removes one person's correct nomination at a time from initial answers. False positives and misses accumulate over all trials, including omissions in the original strategy. The [supplementary check comparison](backstop.mjs) removes only valid signals without a second nomination and assumes reliable change types and interfaces. The researcher supplied types by scenario without invalidated packet IDs. This comparison was added after collecting responses. It uses only first-round answers without asking the models again.
- [Account Book Replay](ledger.mjs) Test: Each version of the same package has only one branch with changes. The project provides incremental versions. Requests of the same version are executed together. Changes, additional materials, and fixes are submitted at the new version level. Only results at the current version can update the status. Failed fixes will not generate new tickets. The replay process does not verify distributed locks, recovery from disconnection, malicious events, or simultaneous arrival of different counterexamples at the same version.
