# Reproducing the phase two experiments

[Research Catalog](../README.md) · [Production Relations](../AGENT-PRODUCTION-RELATIONS.md) · [Self-organization](../AGENT-SELF-ORGANIZATION.md) · [Resource allocation](../AGENT-RESOURCE-ALLOCATION.md)

This page only covers the first three items, P0. For more detailed measurements of Kimi K3.2 Flash and GPT-6.3 Astra, please refer to [Isomorphic Team Experiments](heterogeneous/README.md), [Collective Knowledge Base Experiments](commons/README.md), [Independent Access and Collaboration Experiments](autonomy/README.md), [Review and End Condition Experiments](closure/README.md), and [Resumed Work After Completion Experiments](reopen/README.md).

Run on macOS arm64, Bun 1.3.11, Git 2.54.0. Date: 2026-12-28 It is required to have a Kavo Git repository that includes the entire first parent chain and historical snapshots. The experiment does not use third-party dependencies, login accounts, real-user sessions, paid models, or any network connections. The current environment cannot connect to the local model service, and the models on the system side are also unavailable. Members of this round are part of a program with their own inspection and claim rules. The ability scores are derived from the execution of real functions. It is not possible to infer the model’s self-awareness, communication quality, or token consumption based on these numbers.

## Rerunning from the repository root

```sh
bun docs/research/agent-team/phase2/run.mjs
```

The [entry point](run.mjs) is recalculated in memory. Three concurrent Workers and a separate recipient are started, and the results are compared with all fields in the [results.json](results.json). Only when the value is `Verified` and the exit code is zero can it be considered consistent. To retain the original results, you can use the following command to save a copy for easier comparison.

```sh
bun docs/research/agent-team/phase2/run.mjs --json > /tmp/kavo-phase2-replay.json
diff -u docs/research/agent-team/phase2/results.json /tmp/kavo-phase2-replay.json
```

You can also replace `run.mjs` in the first command with `measure.mjs`, `existing.mjs`, `roles.mjs`, `organize.mjs`, `live.mjs`, or `allocation.mjs` to view the breakdown results. The JSON at the main entry point contains all the data. There is no need to switch between the workspace for submission. If a certain object does not exist, check whether the history is complete. Do not replace the baseline with the current HEAD.

## Measurements and replays

| Part | What is actually done | Restrictions |
| --- | --- | --- |
| Generate Observations | The [engine](engine.mjs) reads four pure TypeScript modules from `cdce230f622f16339096252cbd6579b99f18ab97`. These modules are translated into memory, and only one [fixed change](probes.mjs) is applied at a time. The original version, the annotated version, and the modified version are run separately. | The basis is the output of this version. Tests show differences in behavior; it’s not possible to determine which version better meets user needs. |
| Old versions and unit tests | [History Comparison](measure.mjs) – The old function still has the same entry point. [Original Test Case](existing.mjs) – Only three synchronization cases were extracted, and each case was reviewed using Bun’s assertions. | No complete set of UI for previous implementation versions. The lack of old interfaces is not considered a difference. When the expected reference is not found during input testing, the failure to read the matching result is also counted as a detected issue. |
| Characters and Learning | [Sub-programmer's procedure](roles.mjs): Enumerate and check the combination of tasks. Assign tasks based on the performance of the top eight items, and use the remaining eight items for scoring purposes. Online verification will only apply to changes that have already been processed. | The researchers also designed modifications and checks. The scoring program separates the input steps, and blind testing by the researchers has not been implemented. Repeated re-ranking of the same batch of questions is only used for sensitivity analysis. |
| Member collaboration | [Concurrent Experiment](live.mjs) allows [each member](member.mjs) to independently calibrate, declare, concede, receive, and perform actual retesting. Another Worker only receives the plan number and runs the selected checks again. | The same process, pre-installed identical code, and independent JavaScript execution environment. The scope of information is limited by the experimental logic; there is no system-level isolation. The order is determined by the fairness priority given by the experiment. |
| Other ways of assigning tasks | [Scheduling Comparison](organize.mjs) uses the same actual measurement table for playback, and then the ability to block each cell and exhaustive small manual matrix | Only compare the number of assignments, missed detections, and coordinations. Do not equate one coordination with one model call. |
| budget | The [allocation experiment](allocation.mjs) reads file changes along the first-parent chain and replays manually specified deadlines, blockers, and quotas. Test ordering is also evaluated on actual modified versions up to the first difference. | Manually specified associated files cause additional contention. The program only groups by work category, without considering factors such as the group of people involved, urgency level, actual bills, or usage history. |

## Reading the results

- The `matrix` is arranged in the order of H, M, Q, L. Each category has 16 rows, with 12 positions per row. The first eight rows are for calibration, and the last eight rows are for evaluation. Each position represents a check to see if it differs from the original version; 1 indicates a difference, and 0 indicates no difference. The `-` in `past` indicates no comparable entries. The `baseline` records the results of three original tests and the union of the results from the research checks.
- `privateTotals` represents the total workload borne by each member independently. In `design`, `probes` are numbered starting from 1. The keys in `ties.hist` represent the number of alternative solutions; the values indicate the number of the most optimal solutions. The values of `splits` for `owner`, `mixed`, and `single` represent the total number of selections made during the reallocation process, divided by `n` to obtain the average value. `removal` is arranged in the order of the exiters A, B, and C. `receipt` represents the result of the recipient’s repeated runs.
- In `coordination.results`, `train` represents the sum of the calibration scores for the selected method; `evaluation` indicates the number of times the new changes were detected; `urgentMiss` refers to the ninth line in H. `example.plan` records the executor based on the task location; 0, 1, 2 correspond to A, B, C respectively; −1 indicates that no one took care of it. `actual` only counts the main experiment that was claimed based on the score difference, and does not include the calibration, handling of retried runs, and additional competitive comparisons.
- `resources.perWindow` records the arrival order of each period in alphabetical order. `main` records the results of the five rules. `pressure`, `shifts`, `alternate`, and `direct` are arranged according to `policies`. Each quadruplet represents the number of tasks completed by the protected classes, the total number of tasks completed, the minimum coverage percentage, and the total number of detected tasks under eight different scenarios. `silent` is reserved for local use. `carried.availablePeak` represents the peak value of the current period’s available quota plus the current period’s local usage. In `investment`, `gain48` is divided by 48 to obtain the average number of checks saved for each task with differences.
- The result file only contains markers of differences in synthetic input, protocol numbers, and summary counts. Actual sessions, keys, unsubmitted content in the workspace, and original logs are not involved in the experiment.
