# Kavo · Research on agent teams

Phase one asks how teams build capabilities. Phase two asks who can use shared capabilities, who assigns the work, and whose needs come first when resources are scarce. See the [product acceptance criteria](../../PRODUCT.md) for the current scope of support.

## Phase two · Relations of production and collaboration

2026-12-28 · The first three P0 studies share one offline experiment. It runs real Kavo functions and concurrent workers. Other scheduling policies are evaluated by replaying measurements and commit history. Studies 15 through 19 involve Kimi K3.2 Flash and GPT-6.3 Astra. They cover shared methods, reuse after the original author leaves, independent retrieval and collaboration, review and closure, and reopening completed work.

| Study | Findings |
| --- | --- |
| 12. [Do teams still need the same division of labor after experts share their methods?](AGENT-PRODUCTION-RELATIONS.md) | A successor reproduced the original score. Free recombination improved calibration but reduced detections on new changes from 17/32 to 13/32. |
| 13. [Can three members divide up the work themselves?](AGENT-SELF-ORGANIZATION.md) | Allowing new choices after conflicts filled 72 gaps. Local concessions matched centralized assignment here, but a counterexample required a third member to swap positions. |
| 14. [Who gets help when computing resources are scarce?](AGENT-RESOURCE-ALLOCATION.md) | Policies completed the same 49 tasks but minimum coverage ranged from 15.4% to 53.8%. We also tested projects that withhold demand information and investment in learning. |
| 15. [Can sharing a complete suite outperform specialist assignment?](AGENT-HETEROGENEOUS-TEAM.md) | Sharing the initial suite detected 20/32 changes, compared with 18/32 for assignment. After peer review and revision, applying the same selection rules gave 14/32 for sharing and 16/32 for assignment. |
| 16. [Can one agent's experience keep helping others?](AGENT-COLLECTIVE-MEMORY.md) | Each model contributed four rules. Combined scores for handoffs in both directions rose from 37/48 to 46/48. The fourth batch tied after excluding lookup questions. A fresh draw improved from 16/24 to 22/24. |
| 17. [Who finds gaps, looks up information, and fills in without a permanent lead?](AGENT-AUTONOMY.md) | Self-assessment flagged 15/17 errors. Independent retrieval and automatic delivery of the same number of cards both scored 41/48. Both groups allocated all six tasks. When members designed tests, peer review and further retrieval improved detection from 7/10 to 10/10. |
| 18. [Who can request a review or declare work complete?](AGENT-CLOSURE.md) | With full test cases, initial decisions were correct for 12/12 packets. Both groups with complementary information reached 12/12 after members requested checks. In the one valid declarations-only trial, both members wrongly rejected two valid packets. |
| 19. [Who can reopen completed work?](AGENT-REOPEN.md) | Neither complementary trial had any joint first-round nominations. Combining nominations found all 9 invalid sign-offs in each trial. With simulated omissions, checking only events nobody nominated found everything in 5/9 trials. Checking by changed interface succeeded in 9/9. |

**Recommendations for Kavo** Give the project independently runnable checks first. New members should be able to use them within their permissions without contributing first. Find out who is blocked and what alternatives they have. Check whether existing tools can solve the problem directly. Only the remaining work needs members to claim and coordinate it. Track persistently unmet needs even when total throughput improves.

**Next experiment** Can members infer, maintain, and correct acceptance dependencies from code and tests to discover overlooked effects of changes? Over the longer term, compare teams working without the original authors across consecutive real releases, using either a frozen library or a continuously updated one. Have independent reviewers record accepted tasks, critical misses, maintenance costs, model usage, and time spent on human intervention.

[Reproduce the first three studies](phase2/README.md) · [Heterogeneous models](phase2/heterogeneous/README.md) · [Knowledge base](phase2/commons/README.md) · [Independent collaboration](phase2/autonomy/README.md) · [Review and closure](phase2/closure/README.md) · [Reopening](phase2/reopen/README.md) · [Original proposal for allocation by need](AGENT-COMMUNISM.md)

## Phase one · How collective capabilities form and evolve

### Project collaboration

1. [Using an agent team to assess release readiness](PROJECT-AGENT-TEAM.md)
2. [What should multiple agents recheck when requirements change?](AGENT-SWARM-CONTEXT.md)
3. [How agents can contribute according to ability and receive according to need](AGENT-COMMUNISM.md)

### From experience to capability

4. [Automatic learning and mutual correction during everyday work](AGENT-TEAM-LEARNING.md)
5. [Retrieving experience on demand across models while limiting context costs](AGENT-EXPERIENCE.md)
6. [Turning experience into skills, tools, and tests](AGENT-CAPABILITY-EVOLUTION.md)
7. [Identifying missing capabilities, developing them, and demonstrating progress](AGENT-CAPABILITY-DISCOVERY.md)

### Autonomous operation and sharing across projects

8. [Who evaluates a team that can change its own scoring rules?](AGENT-AUTONOMOUS-EVALUATION.md)
9. [Unattended operation and improvements to learning](AGENT-UNATTENDED-EVOLUTION.md) · [Project and global responsibilities](AGENT-UNATTENDED-EVOLUTION.md#scope)
10. [Discovering, distilling, verifying, and sharing capabilities across isolated projects](AGENT-ISOLATED-SHARING.md)
11. [Extending rules and verification methods in a shared library](AGENT-SELF-EXTENDING-LIBRARY.md)
