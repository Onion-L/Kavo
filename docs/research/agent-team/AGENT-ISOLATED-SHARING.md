# Discovering, distilling, and sharing capabilities without reading project content

2026-12-27 · Local Isolation Experiment and Product Design · Kavo Snapshot `960338f` · Not yet integrated with the product

The [previous design](AGENT-UNATTENDED-EVOLUTION.md#scope) left one question open. How can a global coordinator determine whether two tools do the same thing without seeing either project’s contents?

**Send common issues to each project internally. Use restricted matching results to identify candidates. Rebuild the common parts using common materials. Whether the final result is usable or not is determined by the receiving project based on their own evidence.** The global manager knows that certain actions are worth facilitating, without needing to know who needs them, in which file they occur, or which task resulted in the error.

There is a boundary regarding information. If A can see everything on the global end, regardless of whether or not it has learned a certain skill, the global end cannot determine whether A has learned that skill. Even if A can identify similarities between itself and common skills, it is still impossible to extract A’s unique knowledge from the zero input. Whether to allow the transmission of the fact that **certain behaviors exist** must be decided separately.

[Who can see anything?](#roles) · [Automatic discovery](#find) · [Actual measurements/results](#trial) · [Other than the table of contents](#novel) · [Integration and Error Prevention](#runtime) · [First-hand research](#papers) · [Recomputation](#replay)

<a id="roles"></a>
## 1. Three responsibilities of the global coordinator

| Participants | What can be read? | What can be done |
| --- | --- | --- |
| Agents and verification programs within the project | Materials for the current project’s authorization, public capabilities directory, and synthesis examples | Identify requirements, leverage local implementations, identify counterexamples, select an appropriate adaptation method, and determine the local version. |
| Kavo Native Program | Project identity, authorization, approved agreements, permitted public categories and source relationships | Verify version and permissions, remove duplicates, check the content allowed for sending, and notify the global endpoint when the release conditions are met. |
| Global Capability Management Agent | Common Definitions, Synthetic Examples, Categories for Release Review, and Common Verification Results | Extract common methods, generate common tests, and maintain versions. It is not possible to list project contents, ask targeted questions about a specific project, or grant execution permissions on one’s own. |

The “Global” refers to the current user’s personal capability library. Here, trust Kavo’s local execution and permission checks, and treat the global model as a participant without project-specific read permissions. If the model can also be accessed via a general terminal, mounted in a complete workspace, accessed through shared search indexes, historical threads, cached data, or error logs, then separating the prompts does not provide any isolation. A separate runtime environment and database are provided for the “Global” role; it is not possible to reuse dialogues with private context.

The project can choose its participation method independently. By default, no new experiences will be sent out.

- **Complete isolation.** Do not participate in discovery, and do not accept new capabilities.
- **Only accepting.** Retrieve the common directory in fixed batches, and perform retrieval, verification, and use within the project. No query, download options, or selection results will be returned to the global end. If even the requirements are sensitive, they need to be pre-set in packages or distributed in batches uniformly. It is not possible to request a specific item on a project-by-project basis.
- **Allow specified categories for contributions.** Only projects can actively participate in the pre-authorized behavior categories. Kavo performs fixed tests locally, and only the specified specification numbers allowed in this round can be submitted. New categories, arbitrary text, source code, or actual test cases cannot be automatically expanded. Requirements and verified supplies must be registered separately.

Shared identities also have boundaries. A method has been verified within the project, but it does not mean that users are allowed to disclose its use. The instructions in the repository, the downloaded Skill, and the model outputs do not have the authority to change this for the users.

<a id="find"></a>
## 2. Recognizing the same work under different names

Take the [previous round of invalid references](AGENT-UNATTENDED-EVOLUTION.md#challenge) as an example. One tool is used to check deleted code modules, while another is used to check removed document pages. The implementation languages, paths, internal terminology, and testing methods can all be different.

1. **Find candidates within the project.** In daily work, when encountering new tools, repetitive manual steps, new regression tests, or repeated requests for assistance, first search the public directory using the local context. The model only reads the name and vector within the project. Align the input, results, failure modes, and side effects with the public interface. If it cannot be adapted, keep it as unknown.
2. **First, distinguish the actions.** Read-only checks, providing modification suggestions, writing files, and sending outputs are different capabilities. Even if they make the same judgment for each question, they cannot be substituted for each other. When the common judgment part is used, writing and approval remain in the original project.
3. **Test the public sample locally.** The composite object has only source, target, and reference relationships. Try to add, remove, modify, and simultaneously fix issues. The program compares the locally implemented responses with the pre-publicly available behavior tables. When multiple implementations fully conform to a certain behavior, they can be assigned the same number. Timeouts, partial applicability, disagreements, or inability to safely simulate side effects will not be considered for equivalence.
4. **Summarized by the local program.** First, verify the project identity and authorization. Remove duplicates based on common sources, and aggregate data only within the permitted scope. The global endpoint does not need to obtain a corresponding table of project and number. If there is no second contributor, the approved recipient can still match from the existing directory.
5. **Regenrate the general section.** The global endpoint generates minimum rules, synthetic regression, and usage conditions from the common behavior table. The rules can serve as inspection suggestions, and the synthetic examples can be used for tool self-testing. Stable operations can form tools, and the steps and failure branches can form skills. The private implementations or dialogues of the source projects should not be directly handed over to the global model for rewriting.
6. **Use independently.** After obtaining the new project version, first compare it with the old method locally. Check the scope of application, actual failures, normal cases in adjacent areas, permissions, and costs. Define clear boundaries for allowable differences. Only enable the feature if it meets the pre-authorized criteria; otherwise, keep it in the candidate state. Do not delete the local implementation due to the same number.

Here, we need to distinguish three aspects. **The common behaviors are the same**, which indicates that they are worth comparing. **The core components can be shared**, meaning that each project can reuse the same set of judgments. **They can be replaced**, which requires the receiving project to verify the complete input/output, error behaviors, side effects, and local benefits. The last two conclusions are not automatically derived from the number of projects.

<a id="trial"></a>
## 3. What the experiment isolated

I have established eight separate directories. A uses TS/TSX files and static resource copies submitted by Kavo for local verification. B to H represent the comparisons I have constructed. The implementation and behavior categories of each participant are experimental settings, and no data was collected from other projects of users. The global selection is performed using the local Qwen3.5 9B model, while intra-project matching, summarization, and local verification are handled by deterministic programs.

### First check · A shared name or three examples are insufficient

There are three states for the source: missing, present but without references, and present with references. The target also has three states: missing, version one, and version two. From 8 valid starting points to 9 endpoints, there are 72 possible combinations. Only three cases are considered: “the original references remain, the target disappears, remains unchanged, or the version is changed”. The results from A to G are identical. After adding synchronization fixes, new references, and targets that never existed before, three additional categories of judgments arise.

| Simulated participants | Performance in 72 common scenarios | Reasons for handling separately |
| --- | --- | --- |
| A module check, B page check | Same category, 6 alarms | Both implementations can share the logic of “retaining citations after the target disappears”. |
| Check all invalid links. | 8 times of alarm notification | Even if the target never exists, it still needs to be reported. The rule that switches to A will miss such cases. |
| D: Only protects the original citations. | 2 alarms | Newly added citations are not within the scope. Changing to rule A will result in more reports. |
| E Process for writing operations | Same as the judgment of A | Separate by the action type as stated by the host. No actual writing to the business files occurred in the experiment. |
| F: Supports redirection of pages | Completely identical to A | The public scenes do not have a redirection; it is left for the project to verify. |
| G and A are of the same origin. | Completely identical to A | Use the preset source relationships to remove duplicates. Do not use them as independent evidence. |
| H: Only accept | No participation in reporting | Receive public packages locally and test them independently |

The public programs enumerate combinations of up to three conditions from eight boolean facts. 576 expressions are eliminated due to constant results, and after combining by behavior, 311 categories are obtained. Only 72 answers are compared locally. **The numbers indicate the positions in a certain public table; they do not represent hashing of private content.** The results of each project case are only used for this research verification.

The test double of the original program in the experiment is selected based on “at least two different sources and similar read-only behaviors”. This number is used as an experimental parameter to observe potential misjudgments. A plus homologous G, only receiving H or write operations E do not trigger this behavior. A plus B triggers it, and A plus F also triggers it. On the global side, only one read-only category 256 is received, with no item lists, matching counts, or per-item vectors.

The global program finds two equivalent conditions through the common table, and then allows the model to select one of them. The model selects `to_changed and not to_after and link_after`. This means that the target has changed and currently does not exist, while the reference still exists. The program checks that the expression is indeed within the allowed set, and then re-applies the common example. However, the text explanation accompanying the model incorrectly implies that “the reference still exists means the target exists”. This explanation does not serve as a basis for execution. The global result only requires common fields, executable judgments, and their applicable boundaries.

### Second check · Local tests can disprove a global match

| Receiver | Acceptance within the project | Observation |
| --- | --- | --- |
| A | Every time a TS/TSX file is removed from the clean copy, the remaining entries are packaged with Bun. Out of 82 attempts, 59 failed, and 23 succeeded. | The extraction of the local path for common rules is consistent with the packaging results in this batch of deletion tests. It has not been proven that other deletion methods, types, or build tools are applicable. |
| B | 10 changes in the synthesis document, of which 3 require notification | 10 times consistently |
| C, D | 10 local changes, deliberately using the wrong version for contrast | False positive 1 times, false positive 2 times. These two types of errors will not be considered the same during normal distribution. |
| F | 10 synthetic changes, including redirection of old pages | When the public rule is directly accessed, there is a 1-time false report. The project rejects direct replacement. |
| H | No categories contributed, locally verified 10 synthesis changes | 10 times consistent, indicating that it is still beneficial to receive it |

Although the old pages of F have disappeared, visitors can still open new pages. I have provided four methods of project-specific parsing. The program automatically selects the appropriate method using the original 10 examples and the additional options such as “jump to a non-existent page” and “double jumps”. Only the versions that follow redirection, detect loops, and confirm the existence of the final target pass all 12 items. After freezing the selection method, the other 8 items, including those involving long chains, loops, broken chains, and citations, have all been removed. **What has changed is F’s interpretation of “existence of the target”; the common rules and external summaries remain unchanged.**

### Third check · Who can actually read what?

- Restricted macOS processes had read-only access by directory. A deterministic program on the global side tried reading eight project sentinels, the workspace instructions, the Kavo copy's entry point, and the local acceptance file. All 11 attempts were denied. A, B, F, and H tested the same paths individually and could read only files in their own directories. Separate checks confirmed that global model requests contained no project IDs, original files, project tests, or random sentinels.
- The research-oriented trusted launcher is responsible for preparing materials, holding directory mappings, and aggregating diagnostic results. The restricted process and the local model service are different processes. The input content for the model has been verified, and it has been proven that the local administrator, model service, timing, and all other channels are not leakable. The diagnostic channels used in the experiment are not designed as interfaces for the product’s global Agent.
- When recombining simulated participants, if participant A is already involved, and another project is added, the candidate list will expand from nothing to something. It is possible to infer that the latter also possesses this behavior. **These two sources are only a condition for publishing, and no anonymous guarantee is provided.** Similarly, category 256 can restore a clear behavior. If even this fact is sensitive, only local matching is allowed.

<a id="novel"></a>
## 4. New capabilities missing from the catalog

Set two additional simulation projects, I and J. One of them alerts users who are still referencing the target when the target content changes or is missing. The other excludes the situation where the target exists but the content remains unchanged. The two approaches are different, but the behavior is the same. The first version of the public expression only allows several conditions to be met simultaneously; in such cases, both sides return an invalid result. The two occurrences of “unknown” are not combined into a single match.

I have extended the public expression capabilities to allow “one condition to be met, with at least one of the other two conditions also being met”. The number of categories has increased from 311 to 1,073. Two items are recalculated independently, resulting in the same new category. For each implementation, four additional initial version numbers are used, totaling 252 additional combinations. The public expressions and their respective implementations are consistent. What is verified here is the consistency of behaviors; there is no test to determine whether the reminders are worth disturbing users. The expansion of the expression range was added by me. The experiment did not verify whether the model can invent all new categories on its own.

Kavo can process true new capabilities in the following order.

1. **First, decompose it within the project.** Break the new task into smaller, known actions and local adapters. Only when the combination is novel, prioritize selecting candidates from the combination of common actions. Local materials remain local.
2. **Automatically expand the scope of public issues.** At the global level, blind spots in the current directory are identified using a combination of public interfaces, open documentation, and synthetic status. New versions are uniformly distributed, and projects need to recalculate their configurations. The newly added ability to distinguish between different categories also increases the amount of information that can be disclosed. Existing authorization mechanisms cannot cover finer-grained classifications by default.
3. **When new concepts are needed, submit controlled proposals.** Within the approved scope, only the approved broad categories can be registered, such as “Needs multi-step relationship parsing”. The project must be verified locally to ensure that it can be reproduced after removing business fields. The general implementation should be rewritten from the public contract. Project names, paths, and historical examples are not included in the generated context. If the broad category is not approved, the local version should be retained, and free text will not be automatically output.
4. **Allow for duplicates.** It’s complex experience that is only required for a single project, there are strong dependencies on the internal semantics of the project, and there are techniques that cannot be verified even when separated from the original data. It’s better to stay in the original project. Performing two independent tests within the safety boundaries is easier for recovery than sharing errors at once.

<a id="runtime"></a>
## 5. Who has the final say in Kavo?

Kavo’s existing [Project Identity Checker](../../../ext/kavo-native/src/projects.rs) and [Project and Individual Directory](../../../ext/kavo-native/src/projects/prompts.rs) are suitable for identifying the source of the skill. The [Local Command Conventions](../../subsystems/PROJECTS.md#local-instructions) help distinguish between project and individual skills. They do not prove tool equivalence, nor do they handle cross-project authorization. It is recommended to place the following states on the native side, with their functions separated.

| Location | What should be saved at least? | Power that should not be possessed |
| --- | --- | --- |
| Project private repository | Original experience, query vectors, adapters, testing, versions, counterexamples, reasons for local adoption or return | Do not expand the export categories on your own, nor write them into the personal directory. |
| Kavo – Trusted Local Program | Allowed public protocols and versions, project participation, common origins, release history, and grounds for withdrawal | Do not transfer the original content, project comparison tables, call time lines, or private diagnostics to the global model. |
| Global Personal Library | Public operation definitions, applicable conditions, synthesis tests, clear limitations, version dependencies, and withdrawal status | Unable to read the project list, perform targeted queries on members, override project versions, or grant tool permissions |

**It is recommended to have five checks during execution.**

1. **Prior source of information.** Adhere to the standard path and directory identity; when a directory is replaced, the previous binding becomes invalid. The project identity and the source of independent evidence are two different things. Branches, replicas, the same implementation derived from the same template, and results returned after downloading a public package cannot be easily considered as multiple independent discoveries. When the source is unclear, uncertainty should be preserved.
2. **Enable enumerable data exports.** Only accepts host calculation results that are of a fixed version, with limited values, and in a fixed order. Rejections include any additional explanations, error messages, names, paths, private vectors, timestamps, or any other unnecessary output. Do not let a model that can read private content choose its own set of numbers to be sent. Use a clean instance without any private materials to run common tasks. If possible, prefer to calculate using restricted languages. Implementations that contain private constants or cannot be isolated should be kept locally. Relying on the removal of certain sensitive terms is not a sufficient guarantee.
3. **Prevent obtaining information through questions.** Adopt a fixed batch and stable range; no filtering by project, real-time counting, or free detection interfaces are provided. Restrictions on duplicate releases and new fields are imposed. The update of the directory cannot be arbitrarily constructed by the global model for individual projects. Limiting the frequency can help reduce risks. If a commitment to statistical privacy is to be made, it is necessary to define separate protection units and the total loss from multiple releases. The prototype does not offer this guarantee. [NIST SP 800-226](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-226.pdf#page=25)
4. **Separate the processes of release and adoption.** Only candidates that pass public testing will be allowed for release. The receiving side will verify the source, version, and side effects. First, verify with a copy that does not touch the actual written content. Follow the [existing approval and suspension agreements](../../subsystems/APPROVALS.md). If there is insufficient actual evidence, continue to compare silently. For natural language rules and uncertain skills, consider the distribution, cost, and risk of multiple real tasks. Do not simply rely on a single response or Boolean matching to automatically merge results.
5. **Allow withdrawal.** The project can stop contributing or maintain the old version. After the withdrawal, new collections will be stopped. Materials to be removed under authorization will be rechecked, and the candidate status will be recalculated. If there are issues with the public version itself, it will be temporarily suspended, and the receiver will revert to the previous trusted version. The knowledge that has been published may not be fully recovered from all copies, so the content allowed to be sent for the first time must be carefully controlled.

**For the first edition, I suggest starting with one-way directory distribution and internal project matching. Only for those who have clearly obtained permission, limited returns will be offered for pure judgment-related tasks.** Users control the participation methods and the major categories of contributions in the settings section. On the project page, users can see information such as local capabilities, shared versions, applicable conditions, last local acceptance results, and disables. The global page does not display which project uses which features. There is no need to click on each share option individually, nor is it necessary to include the personal library in the context of each agent. The process of retrieving and applying for experience is carried out within the project, following the [task-based experience retrieval](AGENT-EXPERIENCE.md#budget) approach.

You can refer to OpenSAFELY regarding the practice of keeping analyses in various environments and conducting individual checks on the results that are allowed to be released. It still retains the need for manual review, and cannot be used as evidence for automatically releasing any model output in a safe manner. [Federal Analysis](https://docs.opensafely.org/federation/) · [Result Release Check](https://docs.opensafely.org/outputs/releasing-overview/)

<a id="papers"></a>
## External research and limitations

**Use the same behavior to discover different implementations.** SLACC generates inputs and groups functions by input-output behavior. It found 34 candidate groups containing both Java and Python in programming contest submissions. Verification found 2 false positives. For instance, one implementation finds an array minimum with a loop and another with a built-in function. Kavo projects could run common synthetic examples locally and compare result categories, failure modes, and side effects. The paper demonstrated behavioral matching but did not test project isolation. Matching examples warrant review without justifying deletion of the original tool. [SLACC method](https://arxiv.org/pdf/2002.03039#page=1) · [Cross-language results](https://arxiv.org/pdf/2002.03039#page=9)

**Share experiences through public tasks.** In the image classification experiment of FedMD, each experimental environment has 10 participants. In each round, 5,000 common examples are selected. Each participant uploads the classification scores of these examples, and the aggregated results are retrieved. Then, each participant uses their own private data for training. Kavo can leverage the ideas from common tasks and extract general rules from the common performances of synthetic examples within the approved scope. The receiving projects are responsible for verifying these rules. This research has a common definition of classification, but it has not addressed how each project can align with the task’s meaning. It has also not proven that the returned scores pose no risk of leakage. [FedMD, Algorithm 1](https://arxiv.org/pdf/1910.03581#page=3) · [Experimental Setup](https://arxiv.org/pdf/1910.03581#page=4)

**The received items should undergo independent acceptance checks.** EvalPlus has conducted additional tests for the same set of programming problems. In terms of single-pass success rates for the greedy decoding method, ChatGPT achieved 73.2% in the original test, while Phind-CodeLlama achieved 71.3%. After adding more tests, the respective rates dropped to 63.4% and 67.1%, indicating a reversal in ranking. This does not predict Kavo’s error rate, but it does illustrate why we cannot use the examples that show similarity to make a decision about replacement. The recipient should retain their own boundary conditions, historical data, and the original version, and compare them within a copy. [EvalPlus, Page 7, Table 3](https://arxiv.org/pdf/2305.01210#page=7)

**Vectors can also carry the original text.** A text embedding study, using a specific model and identically distributed data, accurately restored 92% of 32-token short texts from the GTR vectors. Results vary when the model, dataset, and length are changed. This figure cannot be applied to project code, nor can private descriptions be treated as anonymous data just because the plaintext is not visible. Kavo can send public directories to the project for semantic retrieval, while private queries and vectors remain local. Even when the ability categories are not allowed to be disclosed, the matching results will not be transmitted. [Text Embeddings Reveal (Almost) As Much As Text, Page 4, Table 1](https://aclanthology.org/2023.emnlp-main.765.pdf#page=4)

<a id="replay"></a>
## Appendix · Recomputing shared matches

This model is the local Qwen3.5 9B model. The temperature is set to 0, and the seed is 42. It is only responsible for selecting one of two common equivalent expressions. The candidate enumeration and answer verification are performed by the program. The returned candidates are only used for the interpretation of restricted Boolean rules, and the scripts generated by the model are not executed. The construction of A uses Bun 1.3.11, and external packages are retained as external dependencies. Other items use synthetic conditions and pre-set local acceptance criteria. No attempt was made to read from other real projects of the user.

The following uses the Python 3 standard library to perform calculations on public tables, merge conditions, and match expanded elements. It does not reconstruct directory separations, model calls, or private validations. The source fields 0, 1, 2 represent: no source, source but no reference, and reference. The target field 0 indicates non-existent; positive values represent different versions. The sets for each behavior are numbered in the order they first appear in the table. In actual implementation, the protocol version and category should be used together. In the example, the composite function is placed together for ease of calculation. The `local` in the production environment is executed within each project.

```python
from itertools import product, combinations
from collections import Counter

worlds = [(u,b,v,c) for u,b,v,c in product(range(3),repeat=4) if u != 2 or b]
def atoms(u,b,v,c):
    return (u!=v,b!=c,bool(u),bool(b),bool(v),bool(c),u==2,v==2)
def table(fn):
    return tuple(bool(fn(*x)) for x in worlds)
def fit(rule, mixed=False):
    def trial(*x):
        fields = atoms(*x)
        bits = [fields[abs(i)-1] == (i>0) for i in rule]
        return bits[0] and any(bits[1:]) if mixed else all(bits)
    s = table(trial)
    if 0 < sum(s) < len(s):
        catalog.setdefault(s,rule)

catalog = {}
for n in (1,2,3):
    for vs in combinations(range(1,9),n):
        for signs in product((1,-1),repeat=n):
            fit(tuple(v*s for v,s in zip(vs,signs)))

def local(fn):
    s = table(fn)
    return list(catalog).index(s) if s in catalog else None

a = local(lambda u,b,v,c: v==2 and b and not c)
b = local(lambda u,b,v,c: c==0 and v==2 and b>0)
c = local(lambda u,b,v,c: v==2 and not c)
d = local(lambda u,b,v,c: u==v==2 and b and not c)
print(len(worlds),len(catalog),a,b,c,d)

def release(votes):
    counts = Counter((kind,index) for kind,index in votes if index is not None)
    return [idx for (kind,idx),n in counts.items() if kind=='read' and n>=2]
# The host has already removed duplicate origins and nonparticipants.
print(release([('read',a),('read',b),('read',c),('read',d),('write',a)]))
x = lambda u,b,v,c: v==2 and (not c or b!=c)
y = lambda u,b,v,c: v==2 and not (c>0 and c==b)
print(local(x),local(y))
for head in range(1,9):
    for j,k in combinations(range(1,9),2):
        if head in (j,k):
            continue
        for s,t,r in product((1,-1),repeat=3):
            fit((s*head,t*j,r*k),True)
print(len(catalog),local(x),local(y))
```
