# How a shared library develops new rules and checks across isolated projects

2026-12-27 · Local isolation experiment and design recommendations · Kavo Snapshot `960338f` · Not yet integrated into the product

In the [previous experiment](AGENT-ISOLATED-SHARING.md#novel), I expanded the shared expression set from 311 to 1,073 categories. A more fundamental problem remained. Even ten thousand more rules for deciding whether to raise an alert could not express how to transform a piece of text. The global library needs to extend **how it represents a capability** and change how it tests that capability.

**It is recommended to allow the project to identify behaviors that cannot be explained by the old rules internally, and to enable the public side to develop a new method that can be learned locally within each project.** This approach can involve new input-output types, composite operations, programs for generating experiments, and programs for discovering counterexamples. Each item has its own parameters, and there is no need to exchange parameters between items.

This experiment used a different real task. The global model knew only a pure function type that the old catalog could not express, `string → string`. It devised the task, proposed algorithms and verification relations, and I compared them locally with three real Kavo search entry points. Its algorithms repeatedly failed, but it proposed a useful verification hypothesis. The program later found a counterexample automatically.

**What’s worth sharing is a method that can narrow the search scope.** A simulation project that only accepts certain operations has 282 errors in the input data. After self-calibration, all errors were corrected. When processing the same operation using another search method, there were still 100 errors. Forcing all projects to use the same rule will lead to degradation.

[How to identify gaps](#diagnose) · [How to learn in isolation](#flow) · [Practical experiments](#experiment) · [How does the verification method evolve?](#check) · [Connect to Kavo](#product) · [First-hand research](#papers) · [Recomputation](#replicate)

<a id="diagnose"></a>
## 1. Teaching a team to identify what it lacks

The trigger conditions for each day can be quite simple. After completing a task, keep a record of the input data, the version of the capability used, and the independent results locally. As long as there are new counterexamples, issues with the capability being unable to be integrated, or disagreements in acceptance opinions, priority should be given to identifying which layer the group localization failure occurs in.

| Phenomena that can be observed locally | First conducted a distinction test | Next step |
| --- | --- | --- |
| The new behavior doesn’t even fit into the existing interfaces. | Check whether the input, output, status, and side effects are accurate. The same "yes" may correspond to completely different outputs. | Add types or interfaces. The old boolean rules cannot be used to replace string transformations. |
| The existing fields are exactly the same, but the actual correct results are different. | Reproduce the same history, eliminate random fluctuations, feedback mismatches, and outdated versions. Then find which local fact can distinguish the two results. | First, conduct supplementary observations. If the difference can only be explained by business private information, then leave it within the project. |
| All previous attempts have failed. | Find the smallest set of inputs that can eliminate all current candidates. Enumerate short combinations when the budget allows. | If a certain combination passes the test, then refine the combination. When only a part of the combinations has been tested, record it as “not found within the budget”. It cannot be asserted that such a combination does not exist. |
| All candidates passed, but there were failures later on. | Generate valid inputs, so that the two candidates can provide different predictions. Then randomly select areas where their opinions are completely consistent. | Add tests that can distinguish between them, or correct the incorrect acceptance criteria. |
| All projects can be solved, but the same general implementation requires special cases in different places. | Separate the common steps, parameters, adapters, and testing. Observe item by item which aspects must rely on local materials. | The global library only retains reusable parts, and even only retains information on “how to find solutions locally”. |
| Only available in one environment | When changing the runtime, language environment, tool version, or backend, keep the tasks unchanged. | Declare the applicable environment, or search for alternative operations that are not related to the environment |

**Failed cases that can be automatically proven should be separated from those that are based on speculation.** Every item in the finite set has been refuted by counterexamples, indicating that this set is insufficient. All current observations are similar, yet the same objective requires two different solutions. It can be asserted that these observations are also insufficient. The model’s five consecutive attempts at trial and error only prove that these attempts were unsuccessful. Three scenarios warrant the initiation of different research tasks.

<a id="flow"></a>
## 2. How projects cooperate before a new capability has a name

The key is to separate “whether certain information can be transmitted” from “how much information the rules can express”. It is recommended to use separate versions for these two aspects. Upgrading the public reasoning program will not automatically increase the amount of information that can be transmitted.

1. **Localize the old directory.** The project adapts to existing interfaces, and tries to combine existing algorithms with short combinations. The source code, examples, candidate rankings, failure locations, private vectors, and explanations all remain in the original project. When a failure occurs, the smallest counterexample is saved, and it is marked as a lack of type, evidence, operation, or method.
2. **Only transmit the permitted gaps.** If authorization is granted, the host can only publish coarse categories such as “Text transformation without available methods”. The external fields and release timing are governed by Kavo. It is not allowed for the LLM to insert any text, error details, or answers for each question into the report. Only projects that do not send any feedback will still be eligible for subsequent updates.
3. **Independent exploration of the public endpoint.** Generate new candidates based on the type of publicness, standard libraries, public specifications, and existing capabilities. First, determine what operations the runtime can provide, and then consider which combinations of operations are worth reusing. The public side can also proactively identify their own blind spots, without relying on project reports. New interfaces, new programs, and new testing methods are all proposals that need further evaluation.
4. **Send the learning program in.** In a restricted environment, synthetic inputs are used to call the local old implementation, and local parameters are learned. Local real tasks are only valid within the local context. If the candidate needs additional permissions, access to more private materials, network connectivity, or write capabilities, it cannot be enabled by the learning program itself. Irreversible operations should only be tested in a test double or in a recoverable copy.
5. **Extract the migratable parts from the public interface.** Repeated operations that can be reconstructed from public materials can become shared implementations. If the same operations require different parameters, a shared calibration method should be used. If the system is also sensitive, only a common generator should be shared. The acceptance of a project does not automatically allow the reporting of usage scenarios.
6. **The next round can also overthrow this method.** The old version will continue to be retained, while the candidate will attempt to solve the subsequent new tasks within the same budget. If the candidate is only good at solving problems that they created, causes more projects to abandon the task, or requires repeated attempts to achieve the same result, they should not be promoted based solely on their final score.

**Boundary of zero return.** If a project fails to discover new capabilities, and the overall appearance of the project remains unchanged, then it cannot utilize this discovery for directed learning. The overall project can still independently research the public domain, and new methods can be disseminated in batches, allowing the project to combine them internally. To introduce a completely new private concept within the project, it is necessary for the existing authorization to cover some transferable abstractions. This boundary cannot be crossed by simply changing the terminology using a model.

<a id="experiment"></a>
## 3. Experiment one · A task the old catalog cannot express

### Experimental isolation

I selected the string processing steps for three entries in the same snapshot. A is the `normalize` function from the [Model Selector](../../../components/workspace/daily/ModelPicker.tsx), E is the query transformation from the [Menu Search](../../../components/workspace/menu.ts), and F is the query transformation from the [Settings Search](../../../components/workspace/daily/Settings.tsx). Only the pure functions extracted from the fixed snapshot are executed, without type annotations, and Kavo is not activated. E, F, and A are of the same origin, and thus not considered as two separate projects. B is another simulation implementation with similar semantics to A. C has a different approach for handling blank characters. D is a simulation project that only receives inputs.

The different requests of this local Qwen3.5 9B model are responsible for generating questions, generating candidate solutions, implementing local learning algorithms, and validating the results. The first round only provides information on the type of problem, interfaces, and resource constraints; the names of objective functions, source code, project paths, specific answers, or transformations to be used are not provided. Subsequent requests include two sets of common types of errors, such as “output can be shortened” or “a single input character may not have an output”. The results of individual problems are not sent to the global model. The authorization categories are preset in this experiment, and real products cannot be automatically applied to these categories.

Each of the six local execution environments only has read-only access to their own directories. The global computing environment does not have permissions to the project directories. Attempts to read the descriptions of the six private sentinels and workspaces were successful, and the results are as expected. Local functions and public candidates use separate processes. The research launcher is responsible for generating directories, coordinating execution, and summarizing diagnostics; it also has the ability to read test materials. The tests covered these paths, but no verification was performed for the isolation of all system channels or model services. The code generated by the model is checked before being run in a restricted process. The initial generator used the `string` standard library, which was not allowed in the original prompt. After my review, this dependency was allowed.

### How far the model got on its own

| Characters | Independent products | Check results |
| --- | --- | --- |
| Identify problems | Generate 141 different strings | Covered 90 types of characters; not covered: the hyphen and period that are actually processed |
| Independent Acceptance | Another 247 were generated. After removing the inputs that duplicate with the extended training materials, there are 244 remaining. | Although the number of questions is larger, the original 247 inputs only cover one more new character compared to the initial set |
| Create new rules | The program was terminated for the first time. A short version was automatically requested due to a syntax error. 12 candidates were returned. | One is returned as it was before, while the other 11 are numbered at the end. The best result is still 70/141. |
| Design a local learner device | The first edition pairs the characters based on their positions. | 141 inputs are valid only for 56 characters. The disappearance of one character can cause errors in subsequent positions. |
| Improve based on feedback | Both revisions retained the bit-pair pairing. | After adding the observations for the public characters, the two versions both had 37/141 errors in the original questions, and 112 errors in the other 244 questions. This cannot be used as a basis for releasing new rules. |

The last two versions received new training materials, but the changes cannot be entirely attributed to the algorithm’s benefits. This time, the model is allowed to program itself directly, without automatic problem-solving. **The second approach is to write a general-purpose searcher, which is tasked with finding operations from public runtime, generating supplementary observations, combining methods, and selecting parameters.** It has a defined search scope and cannot invent arbitrary computational processes on its own.

### How the program broadened its search

1. Extract 100 different characters from the public string constants, and add the characters that were not observed individually. Remove duplicates from the first batch of records to obtain 231 training records. The answers are based on the original implementation in the local environment.
2. The list includes all the string methods that are publicly available during runtime, excluding those that do not produce any changes when no input is provided, and those that can cause changes at the basic character level. In total, there are 9 such methods. Additionally, there are methods that return the original value. First, we compare the 10 methods, and then we compare the 91 methods that require at most two steps to execute. The names of these methods may be similar, but their functionality may differ.
3. For each combination, first process the entire segment of text, and then perform local replacements based on individual characters. When the same intermediate values require different results, the corresponding combination should be discarded. Among the available combinations, first reduce the number of errors, and then reduce the number of operations and local exceptions. This calibration algorithm is provided by me; the specific operations, order, and replacement tables are determined by the program.
4. The public runtime identifies 3,062 characters that change as a result of this set of operations across all Unicode scalars. These characters are recorded as new observations and combined with the previous materials to form 3,235 items. Contextual changes are detected using repetition, adjacency, and mixed input methods. The character scanning and combination methods are handled by me; there is no need to fill in each character or provide expected answers.

| Candidates for A | Errors in 244 separate questions | Errors in the 270 repository file names | Errors in 3,062 changed characters |
| --- | ---: | ---: | ---: |
| Use 141 input options to select a single runtime operation | 112 | 269 | 25 |
| Add basic characters; allow local calibration | 0 | 0 | 19 |
| After expanding the character observation, then calibrate again. | 0 | 0 | 0 (Already used for calibration) |

The intermediate version has passed the acceptance test for two sets of seemingly good cases, but there are still 19 blind spots. The characters in the last column of the last line have become learning materials and can only be used for checking the fit. The program generated 3,062 duplicate character inputs and 6,124 mixed input cases. For menu and settings search, even with 1,488 local exceptions, there are still 1 and 2 errors in each group. When expanded to two steps, the program chooses “remove leading and trailing spaces and convert to lowercase”, without any exceptions. This also indicates that short programs may be more accurate than those with growing exception lists.

<a id="check"></a>
## 4. Experiment two · Verification methods also make mistakes

The independent roles identified 10 possible relationships. The runner cyclically paired 141 discovered inputs with 244 independent inputs, and checked the original functions. In both sets, there were 7 relationships that never yielded counterexamples. Looking at each relationship individually, there was one empty test that compared the expression with itself, two relationships that simply swapped the left and right sides, and some patterns that only existed in this set of materials.

**The most enlightening result is `f(x + y) = f(x) + f(y)`.** This rule can eliminate 11 out of the 12 error candidates listed above. However, it does not reveal its own errors in either of the two sets of questions. Apply it to the 3,062 characters that are automatically collected. By making the inputs on both sides identical, there exists exactly one counterexample. The conversion from `ΣΣ` to `σς` involves processing each `Σ` separately, and then joining them together to form `σσ`. The lowercase form of word endings depends on the context, in accordance with the [Unicode guidelines](https://www.unicode.org/faq/casemap_charprop.html) and [ECMAScript capitalization rules](https://tc39.es/ecma262/2026/multipage/text-processing.html#sec-string.prototype.tolowercase). Therefore, this relationship can continue to be used to find counterexamples, but it cannot be used as a mandatory criterion for the acceptance of any string.

Let’s look at the environment again. The initial selection depends on the default language settings. I added a check for language switching during runtime, and automatically identified 106 testable environments from the supported two-letter language codes. In terms of basic materials, there were differences in results between Azerbaijani and Turkish. After removing such dependencies from the program, the number of candidates decreased from 91 to 57, and the option `toLowerCase` was automatically selected. This kind of filtering is only applicable when the target requires consistent behavior across languages.

**Therefore, each automatically generated test method should have its own scope of application, the known errors it can catch, the correct behaviors that were misjudged in the past, and an independent re-testing record.** New tests can be automatically proposed. First, run them silently. Even if many candidate errors can be prevented, if they accidentally affect the allowed correct behaviors, they cannot be directly used for release. After new counterexamples appear, re-examine which capabilities were selected or rejected by this rule.

### Testing transfer on projects that contributed nothing

In this round of demonstrations, trusted programs only allow public operations that are supported by at least two different simulation sources to be included in the candidate list. For both A, B, and C, `toLowerCase` is selected. The local parameters will remain in their respective environments. D does not participate in the feedback process. E, F: From the same source. Used as a comparison for incompatibility testing. The following are the diagnostic results of the study. For global roles in the product, these numbers do not need to be obtained item by item.

| Use Cases | Perform public operations directly | The recipient will calibrate it themselves. |
| --- | ---: | ---: |
| D, 9,492 different inputs | 282 inconsistencies | 0 |
| E, F: Each with 9,698 different inputs | Each one is 110 units, but they are inconsistent. | 100 items each with discrepancies |

After rejecting this operation candidate, a two-step combination was performed locally. In the same batch of inputs, there were no discrepancies in any of the steps. Even after completing the full search by oneself, the result could still be 0. The shared candidate here serves as a preliminary option; the total cost or actual user benefits have not been measured yet. 9,492 and 9,698 come from independent inputs, local materials, and the merging and deduplication of duplicate and mixed inputs. Training items were excluded from these calculations. Some materials were reused for diagnostic purposes and version comparison; these combinations were not considered as independent field work. All score measurements are based on the reproduction of existing functions; it cannot be proven that the original function meets user intentions.

<a id="product"></a>
## 5. Sustaining this process in Kavo

I recommend publishing versioned capability packages in the global library. Each package should declare public inputs, outputs, and side effects, and include reusable executable steps, local calibration algorithms, synthetic task generators, verification methods, known failure conditions, dependency versions, and a rollback version. Each project retains its own parameters, raw evidence, and activation decisions. In this example the global library could publish a search procedure and verifier for text transformations, with locale-independent lowercasing as the first candidate to try. The set of characters one project removes would remain local to that project.

**When there is a mismatch between the old directory and the current state, the group should automatically perform the following tasks.**

| Triggering event | Automatic actions | What range can it be promoted to? |
| --- | --- | --- |
| New interfaces have been introduced. | Read-only enumeration exposes public types and available operations. New interfaces are represented using existing allowed base types, and boundary inputs are generated. When safe representation is not possible, they are retained within the project. | The new input protocol can be tested in a public copy initially, without adding any additional export fields. |
| The known rules have all failed | Compare the candidates and identify the differences in certain inputs. First, eliminate questions with the most errors. Then, increase the depth of operations, combinations, or perform local calibration. | The current project is used first. It takes several improvements before it can be refined into a public method. |
| All candidates are leveled against each other on the current topic | Find unoverridden public states, runtime differences, and legitimate transformations. Also identify some real new work to avoid focusing only on discrepancies. | First, diagnose the new problem. Only after having an independent basis can we proceed with the regression. |
| The new method corrects the errors in the old implementation. | Review the original requirements. Prioritize finding those that can independently prove the correct behavior that should be maintained, as well as error versions that can be reproduced. | Downgrade conflict detection: Revoke the invalid conclusions that depend on it. Do not automatically assume that the old implementation is always correct. |
| The same improvements occur repeatedly. | Refine the algorithms that repeat steps or generate them into new operations. Select tasks that did not participate in the generation process, so that the new version can learn from the same starting point again. | The default learning program should only be switched when it is possible to increase the rate of independent resolution within the overall budget, reduce costs, or fill clear gaps. |
| The new version leads to degradation or lacks independent use in the long term | Stop new releases, revert to the stable version. Keep the versions that are still used by the project and the counterexamples. | Separable item retract. The retract will not re-perform any actual external actions. |

**The global library itself also needs to have a corresponding reference.** Parallel save of old libraries, combination of old libraries with new capabilities, combination of old libraries with new verification methods, and four versions of the combination of both. Each group is presented with the same budget for subsequent tasks. Each group records the number of real problems identified, the number of problems correctly resolved, what was missed or mistakenly killed, the additional costs, and any unresolved issues. The count is based on the original work, without rewarding the number of directory entries or the number of problems solved. The testers do not receive unpublished acceptance materials. When real actions cannot be executed simultaneously, only reversible copies are compared. Real approvals and unknown results continue to follow the [existing constraints](../../subsystems/APPROVALS.md).

**There are three tasks that are best executed directly by the Kavo host.** The tasks and evidence are bound to the [real project identity](../../../ext/kavo-native/src/projects.rs). The model provides a restricted program proposal and cannot directly modify the global directory or execute any commands. The native side follows the [isolation and sharing scheme](AGENT-ISOLATED-SHARING.md#runtime), allowing only the pre-authorized types, frequencies, and ranges of outputs to be executed. The selection of program numbers, error categories, and release timing can all reveal information. The project can only receive the proposal, without any feedback. Public proposals cannot bypass this selection through the upgrade verification method.

**This round still originates from the starting point provided by the researchers.** I selected string capabilities and real-world comparisons, limited the types of errors that can be reported, checked the generated code, and incorporated runtime enumeration, single-character calibration, combination limits, duplicate and mixed data checks, language environment comparisons, and isolation tests. The model independently designed the first batch of problems, candidate algorithms, and verification relationships. The program independently identified candidate combinations, local differences, and counterexamples. There is no proof that it can independently construct new observation environments from any unfamiliar domain, nor is there any deployment for long-term backend learning. The most valuable goal of the first version is to enable this entire process to repeatedly produce revivable public candidates without changes to permissions, and to maintain the old version when evidence is insufficient.

<a id="papers"></a>
## External research and limitations

**Develop new ways of expression from the solutions to existing problems.** DreamCoder simplifies structures that are repeatedly used in multiple programs into reusable functions. Then, exercises are generated from the updated library to train for the next round of searches. Researchers provide basic skills such as sequence operations and arithmetic, along with numerical examples of 60 physical laws and mathematical identities. After 8 rounds, the system has learned 93% of these concepts, and intermediate concepts such as vector dot products and inverse-square relationships have been developed. This ratio describes the learning process on a given dataset. Kavo can identify repeated combinations in common programs and check whether new functions can make subsequent tasks easier to solve. Assigning new names to existing operations still fails to uncover facts that have never been observed. [DreamCoder, pages 13–15, Figure 7](https://arxiv.org/pdf/2006.08381#page=13)

**Let the counterexample point out which distinction needs to be added.** Angluin’s L* algorithm categorizes sequences with consistent behavior into a single category. If the same subsequent operations are applied to these sequences, the results of the two sequences will differ. In such cases, the subsequent operations are treated as a new check. This method ensures accurate learning by relying on finite-state objectives, and it allows for reliable determination of individual cases, as well as providing counterexamples in case of errors. Kavo can use this method within a project to identify situations where “the current state is the same, but the behavior after recovery differs.” Without a complete determination method, it is only possible to report differences that have not been found within the tested range. [Example on Page 2 and Page 12](https://people.eecs.berkeley.edu/~dawnsong/teaching/s10/papers/angluin87.pdf#page=12)

**Let the new questions reflect new differences.** The novelty of Enhanced POET is measured by the performance of its candidate environments in terms of both effectiveness and historical solutions. Under the original terrain generation method, it achieves a diversity and challenge level similar to that of manually designed solutions. In terms of computational cost, it consumes approximately 82.4% more compared to other methods. It still relies on a predefined scoring function. Kavo prioritizes retaining examples that can distinguish between common versions that were previously indistinguishable, while also allowing for budgetary checks for scenarios where all versions make mistakes. Changes in rankings only indicate that the problem has a degree of distinction. [Enhanced POET, Page 4 and Page 6](https://proceedings.mlr.press/v119/wang20l/wang20l.pdf#page=4)

**The new method also needs to accept counter-examples.** GenMorph identifies the relationships that multiple outputs should satisfy after changes to the input. It actively searches for examples that lead to false positives in the rules, and uses artificially modified programs to test for missed detections. Among 23 Java methods, 18 have an average variation score exceeding 20%. The author points out that the original program may deviate from the requirements. Kavo can rewrite the tests to detect false positives, use independent validation for regression tests, and ensure that the accepted items retain their private nature. The above research has each verified certain mechanisms, but it has not proven that maintaining project isolation while introducing private counterexamples or new rules globally is feasible. [GenMorph, Page 3 and Page 8, Table 2](https://arxiv.org/pdf/2312.15302#page=8)

<a id="replicate"></a>
## Appendix · Reproducible operation search and counterexamples

The environment consists of Node.js 26.10.0, ICU 78.3, and Unicode 17.0. The model used is the local Qwen3.5 9B; the temperature is 0, and the seed is 42. The process involves independent requests for public inputs, two types of searches, and the concatenation of counterexamples. No project permissions or model-related requirements are required. The original model generator has been rewritten to equivalent JavaScript code. It does not include replay isolation, language model generation, or testing of file names within the project. Save the code as a temporary file `replay.mjs`, and run `rtk proxy node replay.mjs`. The version of the runtime may affect the character and language coverage.

This machine identified 9 operations, covering 3,062 characters that changed. After excluding operations that depend on language settings, there are 7 remaining. In the worst-case scenario with two steps, a total of 1 + 7 + 49 = 57 combinations were attempted. The results include the number of attempts for each search, the selected operations, the number of local differences, the number of training errors, as well as the number of errors due to duplicate inputs and mixed inputs.

```js
// Node.js. Build a public alphabet and discover candidate operations.
const unique=a=>[...new Set(a)], range=n=>Array.from({length:n},(_,i)=>i)
const ascii=range(128).map(i=>String.fromCharCode(i))
const base=ascii.filter(c=>/[!-~\s]/.test(c))
const ops=Object.getOwnPropertyNames(String.prototype).filter(n=>{
  const f=String.prototype[n]
  if(n==='constructor'||typeof f!=='function'||f.length!==0)return false
  try{return f.call('')==='' && ascii.some(c=>
    typeof f.call(c)==='string' && f.call(c)!==c)}catch{return false}
})
const u=[]
for(let i=0;i<=0x10ffff;i++){
  if(i>=0xd800&&i<=0xdfff)continue
  const x=String.fromCodePoint(i)
  if(ops.some(n=>x[n]()!==x))u.push(x)
}
const languages=Intl.Collator.supportedLocalesOf(range(676).map(i=>
  String.fromCharCode(97+Math.floor(i/26),97+i%26)))
const stable=ops.filter(n=>!languages.some(l=>base.some(x=>x[n](l)!==x[n]())))
console.log(ops.length,u.length,languages.length,stable.length)

// A compact rendering of the public generator's output, no project inputs.
const letters='abcdefghijklmnopqrstuvwxyz'
const stream=letters+letters.toUpperCase()+'0123456789'
const punctuation=" \t\n!@#$%^&*()+={}[|];:'\"<>?"
const discovery=unique([
  ...range(25).map(i=>'map_'+letters[i]),
  ...['start_','_end','mid_'].flatMap(p=>['_stop','_finish','_done'].map(s=>p+s)),
  ...range(19).map(i=>'x'.repeat(i+1)),
  ...range(50).map(i=>stream.slice(i,i+10)),
  ...Array.from(punctuation,s=>'test'+s+'test'),
  ...range(10).map(i=>String(i+1)),'a'.repeat(80)
])
const train=unique([...discovery,...base,...u])
console.log(discovery.length,train.length)
const double=u.map(x=>x+x)
const mixed=unique(u.flatMap((x,i)=>[
  x+u[(i+1)%u.length]+x,u[(i+15)%u.length]+x
]))
function search(truth,depth){
  const pairs=train.map(s=>[s,truth(s)])
  let best, frontier=[[]], visits=0
  for(let d=0;d<=depth;d++){
    for(const pipe of frontier){
      visits++
      const run=s=>pipe.reduce((v,n)=>v[n](),s), table=new Map()
      let ok=true
      for(const [x,y] of pairs)if([...x].length===1){
        const k=run(x)
        if([...k].length!==1){if(k!==y)ok=false;continue}
        if(table.has(k)&&table.get(k)!==y)ok=false
        table.set(k,y)
      }
      if(!ok)continue
      for(const [k,v] of table)if(k===v)table.delete(k)
      const f=s=>Array.from(run(s),c=>table.get(c)??c).join('')
      const loss=pairs.filter(([s,y])=>f(s)!==y).length
      const cost=pipe.length+table.size
      if(!best||loss<best.loss||(loss===best.loss&&cost<best.cost))
        best={loss,cost,pipe,local:table.size,f}
    }
    frontier=frontier.flatMap(q=>stable.map(n=>q.concat(n)))
  }
  const miss=xs=>xs.filter(x=>best.f(x)!==truth(x)).length
  console.log(visits,best.pipe,best.local,best.loss,miss(double),miss(mixed))
}
// The two local reference functions are used only to produce answers and verify.
const model=s=>s.toLowerCase().replace(/[\s._-]/g,'')
const menu=s=>s.toLowerCase().trim()
for(const f of [model,menu])for(const depth of [1,2])search(f,depth)
console.log(u.filter(x=>model(x+x)!==model(x)+model(x)))
```
