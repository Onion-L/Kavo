# How to review and verify Kavo during AI-assisted development

Before starting, list the actions that must never occur. Before merging, trace the actual call sequence and identify which step prevents each action. Verify behavior first, then read the code. AI can suggest counterexamples, tests reproduce them, and people decide whether to accept the remaining risk.

This process note uses Kavo `765ea9f` and the current acceptance criteria as examples. It reports no scan results and draws no conclusions about the project’s security.

## Which changes deserve extra attention?

Classify changes by the consequences of failure. Even a one-line change is high risk if it can affect the scope of authorization. Small teams can record the following in their existing tasks or pull requests.

| Change | Before starting | Before merging |
| --- | --- | --- |
| Low risk, such as spacing or wording that preserves the meaning of an action | Describe the expected effect | Review every changed file, run the relevant checks, and verify the result |
| Routine behavior, such as drafts, menus, or shortcuts | Add a case for a common user mistake | Check the normal path and the counterexample. Read the state transitions and test assertions |
| High risk, such as authorization, file writes, process launches, recovery, credentials, or release permissions | Have a person confirm the prohibited actions. Map permissions and failure paths | Have someone independently verify acceptance and review the critical code and tests in detail. Defer the affected feature if a critical outcome cannot be verified |

### What does human review still catch?

Existing research supports changing the focus of review. It does not establish that human review generally has little value after AI-assisted coding.

- In a randomized experiment, 150 participants reviewed the same Java change. In the group given no security prompt, 1 of 33 spotted sensitive data leaking into logs. In the group explicitly asked to look for security issues, 19 of 41 spotted it. Two groups given a checklist showed no significant additional benefit. The experiment covered only two vulnerability types and did not involve AI. [Braz et al., ICSE 2022, Tables 2 and 4](https://arxiv.org/pdf/2202.04586#page=7)
- **AI reviewers also miss defects.** CR-Bench-Verified tested 174 examples from 11 Python projects, each with one designated defect. Averaging scores from three model judges, the best system found about one-third of the defects. Limitations in the sample and scoring method prevent extrapolating that rate to Rust or TS. [Pereira et al., CR-Bench-v2 preprint, §§5–6](https://arxiv.org/pdf/2611.02566#page=5)
- An observational study of 207 projects and about 1.02 million pull requests associated some forms of AI adoption with faster review decisions. The study measured quality risks through anomalies during review. It cannot tell us how many post-release defects were prevented. [Zhong et al., methods and results](https://arxiv.org/pdf/2607.13196#page=3)

## Five checks for one change

Consider a design exercise at `765ea9f` to restore the approval UI after a disconnect. At that point only Codex used a real CLI. Kimi was still in preview, and resuming after quitting was unavailable. See [Approvals and stopping](../subsystems/APPROVALS.md) for the current rules.

### 1. Requirements review of what the user actually authorized

Ask AI to list possible interpretations of the requirements. A person then decides which actions are allowed. Specify who can do what, under which conditions, what is forbidden, and how to prove the outcome. Cover success, denial, and unknown outcomes. [OWASP SAMM positive and negative requirements testing](https://owaspsamm.org/model/verification/requirements-driven-testing/)

“Restore approval” is ambiguous. A connection may survive closing the window, but a disconnect invalidates the original request. Use [acceptance criteria AC-06, 07, and 09](../PRODUCT.md#release-checks) and the [window design](../ARCHITECTURE.md#runtime) to specify each case separately.

| Scenario | Allowed behavior | Required check |
| --- | --- | --- |
| Reopen the window while the original connection and request are still valid | Show the prompt again and let the user respond once | Even a double click sends exactly one response to the original request |
| After a disconnect, a new connection reuses a request ID | Show the new request and wait for a fresh decision | A stale click sends zero responses. The new request still accepts a response |
| Deny a file operation | Send the denial to the original request | The operation leaves the corresponding file in the test directory unchanged |
| Lose the final status after dispatch | Show an unknown outcome and allow verification | No automatic retry, approval on the user’s behalf, thread switch, or claim of rollback |

### 2. Design review of the final decision point

Trace one real execution path. At each step, ask who supplies information, who can decide, and what happens on failure. For high-risk changes, involve someone outside the design process. Solo developers can ask a fresh read-only session to review the design and list counterexamples, then evaluate each one themselves. [OWASP’s four threat modeling questions](https://community.owasp.org/Threat_Modeling) · [NIST SSDF design review PW.2](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218.pdf#page=21)

In Kavo, trace the UI choice → native bridge → pending approval in Rust → CLI execution. Compare two designs. A lookup by request ID alone cannot distinguish IDs reused across connections. Mapping a single-use token for each interaction back to the original request distinguishes them. Then answer three questions.

- **Who verifies authorization?** The UI presents choices. Before writing a response, Rust checks the original connection, session, turn, request, allowed choices, and single-use token. The backend enforces the sandbox.
- **What invalidates authorization?** Resolving the request, completing the associated tool call, ending the turn, or disconnecting invalidates the token. Reusing the same ID cannot revive it. If cancellation and a response race, distinguish responses already written from those still pending.
- **What happens on failure?** Withhold authorization if permissions cannot be confirmed. A disconnect during the write may leave side effects. Keep the outcome unknown and never resend automatically. Log only essential diagnostic state. Exclude raw conversations and credentials.

These are design requirements. Compare the [Kavo protocol design](../ARCHITECTURE.md#harness) with [OWASP guidance on single-use authorization](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html).

### 3. Behavioral acceptance after implementation

Give the acceptance reviewer the original requirements and allowed side effects. Have them write the expected results independently before reading the implementer’s explanation. For a bug fix, reproduce the issue on the old version, rerun the same case after the fix, and test a neighboring case. Record observations, evidence, and gaps. [OWASP on AI rewriting tests](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html) · [Kavo verification table](../DEVELOPMENT.md#verification)

| Evidence | What can be confirmed? | What is still missing? |
| --- | --- | --- |
| [UI test](../../tests/App.test.tsx) `permission prompts and queued messages do not cross sessions` | Prompt visibility when switching sessions | Check [`live()`](../../components/workspace/preview.ts) first. The UI alone cannot establish what the CLI received |
| [Rust test](../../ext/kavo-native/src/codex/tests.rs) `resolved_token_cannot_authorize_a_reused_request_id` | After a request is resolved, its old token cannot approve a new request with the same ID on the same connection | Test an actual connection change separately and count responses on both sides |
| Proposed test using a stand-in for two connections | Disconnect A. Have B send a request with the same ID. Replay the old choice and verify that B receives 0 responses. Deny the new request and verify that B receives exactly 1 denial | Before release, check the actual backend’s effect on files in a disposable project |

Checking the new response rules out an implementation that silently drops every reply. A real CLI may consume quota or change files. Record results separately by version and mark unconnected backends as unverified.

### 4. Code review of why the behavior holds

1. **Review the full change.** Read the file list and diff. Examine deleted tests, weaker assertions, new mocks, lockfiles, CI, `AGENTS.md`, and tool permissions separately. Split out unrelated changes and leave formatting to tools. [Google’s guide to small changes](https://google.github.io/eng-practices/review/developer/small-cls.html) · [OWASP guide to coding with AI, sections 6–8](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html)
2. **Work backward from side effects.** Start at `server.write` in [`Approvals::answer`](../../ext/kavo-native/src/codex/approvals.rs). Trace where the original request ID came from, when the pending record was removed, and how choices were restricted. Check switching, stopping, and disconnects through [`Server::turn`](../../ext/kavo-native/src/codex.rs), the [bridge](../../ext/kavo-native/src/lib.rs), and [UI responses](../../components/workspace/codex.ts). Unchanged callers can also determine the outcome.
3. **Check that tests catch the error.** Which assertion would fail if a stale choice were accepted? If the only assertion checks that a button disappears, add a protocol or file check. People should define high-risk assertions and verify each AI suggestion. [Google’s review guide](https://google.github.io/eng-practices/review/reviewer/looking-for.html) · [GitHub on AI review limitations](https://docs.github.com/en/copilot/responsible-use/agents)

The brief instructions for the AI reviewer can be reused directly.

> Perform a read-only review. Read the original acceptance criteria and list behaviors this change must preserve. Inspect every changed file and trace success, denial, cancellation, and unknown outcomes along the critical call paths. For each issue, give the trigger, user impact, files and line numbers, existing tests, and missing evidence. Separate confirmed problems from hypotheses. If you find nothing, describe what you inspected and what you did not cover. Do not modify code or assertions or approve on my behalf.

### 5. Choosing bug detection tools for the problem

Start with existing tests. Static checks, dependency advisories, and secret scanning address different problems. Cross-session interference, duplicate sends, and out-of-order events need dedicated tests. [NIST IR 8397 software verification techniques](https://csrc.nist.gov/pubs/ir/8397/final)

Investigate one user action at a time. Ask AI to compare the requirements, implementation, and existing assertions, identifying untested sequences and the visible effects of failure. Replay the highest-impact examples with local test doubles. Record reproducible failures as defects and missing evidence as pending verification.

For example, check for duplicated streaming replies. The [existing Rust test](../../ext/kavo-native/src/codex/tests.rs) receives two deltas, “Hel” and “lo”, followed by the final “Hello”. Feed the [UI merge logic](../../components/workspace/codex.ts) the same two deltas for one item and a slightly different final reply, “Hello!”. Expect only one “Hello!”. The extra exclamation mark catches both duplicate concatenation and ignored final replies. This is a proposed case without a claim of an existing bug.

| When | Check | Available evidence and limitations |
| --- | --- | --- |
| Each relevant change | Run `bun run lint`, `nsh check`, targeted `nsh test` cases, and Rust tests. For cross-layer changes, run the full `nsh test` suite | These catch static errors and known regressions. Verify that filters selected the intended tests. [Commands](../DEVELOPMENT.md#verification) |
| Rust changes | Consider adding [Clippy](https://doc.rust-lang.org/stable/clippy/usage.html) | Flags common mistakes. Inventory existing warnings before deciding which new warnings should block a merge |
| Before committing and merging | Run [Gitleaks](https://github.com/gitleaks/gitleaks) on staged content and the commit range respectively, with redacted output | History scans miss uncommitted files. [Revoke or rotate](https://docs.github.com/en/code-security/tutorials/remediate-leaked-secrets/remediating-a-leaked-secret) any exposed active keys |
| Dependency changes and weekly checks | Run [`cargo audit`](https://rustsec.org/) in `ext/kavo-native` and [`bun audit`](https://bun.com/docs/pm/cli/audit) at the root | Check [Cargo.lock](../../ext/kavo-native/Cargo.lock) and [bun.lock](../../bun.lock) against published advisories. Bun sends a package list to the registry. Review skipped entries and check [nsh.lock](../../nsh.lock) and external CLI versions separately |
| Too many state combinations | Start with fixed sequences, then consider [Proptest state machine tests](https://proptest-rs.github.io/proptest/proptest/state-machine.html) | Generate sequences and verify that each request gets at most one response and stale connections never change current state. Shrink failures into regression cases |
| Suspected gaps in tests | Limit [cargo-mutants](https://mutants.rs/in-diff.html) to changed Rust code | It temporarily alters logic to see if tests fail. [Review each surviving mutant](https://mutants.rs/using-results.html) because some preserve the original behavior |
| Deeper static analysis | Try [CodeQL](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/) if the repository [qualifies](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning) | Rust and TSX are supported. Verify actual behavior across the NSH bridge and CLI separately |

**Which warnings should block a merge?** Block on mandatory checks that fail or have not run, confirmed leaks, unauthorized access, or data corruption. Record the affected path, evidence, owner, and deadline for each new warning. Pause affected releases while high-impact risks remain unresolved. Keep other warnings advisory and narrow the scope of rules with repeated false positives. After a fix, add regression coverage and inspect similar paths. [Google’s experience with static analysis](https://abseil.io/resources/swe-book/html/ch20.html) · [NIST SSDF defect response and root cause analysis RV.2 and RV.3](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-218.pdf#page=27)

## Limiting the coding assistant's own permissions

A coding agent may run commands before review begins. Treat issues, web pages, repository instructions, and tool output as untrusted input. Keep review sessions read-only. Limit development writes to the approved workspace and grant network and tool access as needed. Run untrusted code in isolation, away from personal credentials, production data, and release permissions. Require human confirmation for changes to approval policies, test rules, or CI. Enforce permissions independently of the model’s claims. [OWASP guidance on prompt injection, tools, and sandboxes](https://cheatsheetseries.owasp.org/cheatsheets/Secure_Coding_with_AI_Cheat_Sheet.html)

## Measuring the value of review

Try the process on the next two weeks of changes. Record one line per task with risk level, minutes of human review, the first step that caught each issue, required fixes, and anything missed until after the merge. Count each issue once.

- Within each risk level, compare **valid issues independently found per hour of human review**. Report risks of unauthorized access or data loss separately. Also record mistakes avoided during requirements review.
- Compare **confirmed findings / investigated warnings** by tool and track time spent investigating. Automate tests for issues that reviewers and tools keep finding.
- Track **defects found after merging and their severity** over equal observation periods. With small samples, examine individual cases. Comment counts, a single green run, and two incident-free weeks cannot establish safety.

If you can try only one thing, pick the next change to approvals or recovery. Before starting, write down “zero responses for the old choice, exactly one for the new choice.” Have a test double count the responses after implementation. That count directly determines whether the change meets the requirement.
