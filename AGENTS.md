# Kavo maintenance rules

Use the source, configuration, and executable tests in the working tree as the authority on current behavior. When they disagree, describe the expected behavior, actual behavior, and evidence separately. Verify before changing anything.

**Do not write comments in code.** Express intent through names, types, and structure. Preserve counterexamples in tests. Never use docstrings, empty annotations, or disabled checks to bypass this rule. Keep interpreter directives, compiler directives, and license notices for their intended purposes.

## Before you start

Inspect the working tree diff and preserve existing changes. Start at the actual entry point and trace the callers, execution, and tests. Consult [Development and maintenance](docs/DEVELOPMENT.md#responsibilities) before crossing module boundaries, changing dependencies, or modifying data formats.

- [Projects and sessions](docs/subsystems/PROJECTS.md) · [Workspace interactions](docs/subsystems/WORKSPACE.md) · [Local terminal](docs/subsystems/WORKSPACE.md#local-terminal)
- [Execution and handoffs](docs/subsystems/APP-SERVER.md) · [Approvals and stopping](docs/subsystems/APPROVALS.md)
- [Product acceptance](docs/PRODUCT.md) · [Design](DESIGN.md) · [Architecture constraints](docs/ARCHITECTURE.md)

By default, skip archives, research, historical experiments, temporary workflow directories, and build artifacts. Preserve historical evidence in its original form. Never infer current capabilities from it.

## Before delivery

- Add tests for behavior changes. For [bug fixes](docs/DEVELOPMENT.md#fixing-bugs), reproduce the problem first. Use the same check to show failure before the fix and success afterward.
- Run `bun run check` for changes that span layers or involve authorization, file writes, launching external programs, or recovery. Otherwise, verify the affected scope.
- Follow the [evaluation rules](docs/perf/EVALUATION.md) for performance or memory work.
- Update the relevant document when requirements, trade-offs, or rules change. Report verification results, unverified items, and risks at delivery.
