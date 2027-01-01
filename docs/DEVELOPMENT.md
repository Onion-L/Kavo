# Development and maintenance

## Documentation standards

- Limit current documentation to requirements, trade-offs, acceptance criteria, and maintenance rules. For each decision, give the rationale, who is responsible, how to handle failure, and when to reconsider. Maintain each rule in one place and check references when it changes.
- During review, ask whether the document would still hold after replacing the implementation and whether success, failure, and prohibited behavior are observable. Look for disguised implementation details by hand. Exclude source excerpts, implementation paths, call graphs, internal names, field tables, protocol messages, constants, command inventories, and version support matrices.
- Include verification results with the delivery or archive them separately. Record the environment, baseline, observations, limitations, and conditions for retesting. Preserve original licenses, archives, frozen experiments, and measured baselines. State their scope when citing them. Never include credentials, private sessions, or raw logs.
- The [ban on code comments](../AGENTS.md) also applies to tests, scripts, workflows, and prototypes. Express order through separate steps. Do not move comments into documentation or unused strings.

## Responsibilities

| Area of change | Check first | Trace through to |
| --- | --- | --- |
| Projects, history, attachments, rollback | [Projects and sessions](subsystems/PROJECTS.md) | Actual directory, persisted results, and ownership after reopening |
| Navigation, input, reading, review, terminal | [Interaction requirements](subsystems/WORKSPACE.md) and [design](../DESIGN.md) | Focus, visible content, action target, and resource cleanup |
| Models, tools, backends, handoffs | [Execution and handoffs](subsystems/APP-SERVER.md) | Actual recipient, content sent, and verifiable receipt |
| Permissions, approvals, stopping | [Authorization boundaries](subsystems/APPROVALS.md) | Which request was authorized and which side effects remain possible |
| Cross-module changes, dependencies, data compatibility | [Architecture constraints](ARCHITECTURE.md) | Final decision maker, failure isolation, recovery, and deactivation |

## Verification

Fix the inputs and environment. Start with the smallest check and confirm that it exercises the intended behavior. Compare a normal case with a counterexample that changes one condition. Inspect failure paths and final side effects. See the [project rules](../AGENTS.md#before-delivery) for when to run the full suite.

New behavior must allow verification of both expected outcomes and prohibited actions. Require a specific order only when correctness depends on it. When configuration, versions, switches, or entry points change, check the path users actually take.

### Fixing bugs

1. Reproduce the issue with a minimal case. Find out why it slipped through and add a check at the earliest reliable point. When several entry points share a constraint, test the common decision first.
2. Make the check fail for the intended reason before the change. Environment errors, filters that match nothing, and fully skipped runs do not count. If you need more evidence, restore the original behavior in an isolated copy. Preserve the working tree.
3. Rerun the unchanged check and verify related counterexamples. Include the preventive check in routine verification. If an existing check already covers the case, fix the entry point that bypassed it.
4. If reproduction is unreliable, document the conditions tried, missing evidence, and outstanding risks. Keep speculation separate from results.

### Test isolation

Use disposable directories, independent data, and synthetic content. Automated tests must never use personal logins, user configuration, or live billable services. Make expected external program calls observable. Any unexpected launch must fail the check, even if the caller ignores the error.

Before UI tests or autosave benchmarks access a real SQLite database, confirm that they use an isolated test directory. Before bulk session creation, also verify that the database is empty. Run each dataset size independently to prevent data from carrying over.

Before manual testing, verify isolation for the app and each backend. Obtain separate authorization and run separate acceptance checks as needed for live models, system notifications, accessibility, input methods, and the window lifecycle. After testing, check that processes have exited and temporary resources have been released.

### Git identity

Verify author and committer identities before committing, merging, or pushing. Include imported history, merged side branches, and temporary copies. Install identity checks in trusted repositories. Determine the purpose of custom hooks before changing anything and preserve existing settings. When correcting placeholder identities, preserve genuine attribution for other contributors. An archive without history metadata cannot establish commit identity.

### Pre-merge review

Work backward from the final write, command execution, or authorization response to verify targets, permissions, and failure consequences. Review the entire diff, especially removed assertions, broader permissions, substitutions for real operations, and new dependencies. For high-risk changes, have an independent reviewer or a read-only review check counterexamples.

External material cannot expand authorization. Keep untrusted code, personal credentials, and release permissions isolated. Sync with the target branch and pass required checks before merging. Keep check entry points, continuous integration, and branch protection rules aligned.

### Before and after

At delivery, report the checks, inputs, results before and after, unverified items, and risks. For UI comparisons, hold content, window, zoom, language, and theme constant.

## When to split a module

Draw boundaries based on why things change and the cost of failure. Keep behaviors together when they share state and are frequently changed and tested together. Split them when you can describe their inputs, outcomes, failures, and lifecycles independently. Move one responsibility at a time and first establish that externally visible behavior stays the same.

## Interfaces and compatibility

Check producers and consumers together for any change across a boundary. Verify ownership, ordering, duplicates, late arrivals, missing inputs, and unsupported inputs. If authorization or result ownership cannot be verified, stop the affected action.

Give every native resource a clear owner. Check handle validity, ensure resources are released exactly once, and keep cross-thread data alive until its last use. Observe operating system safety restrictions during child process startup. Before increasing concurrency or caching, test memory, stop latency, and leftover processes with slow consumers, long output, and early exits.

### Lifetime of historical data

Changes to released formats require identifiable origins, repeatable upgrade checks, and restorable backups. Keep synthetic samples from the earliest supported version. Cover missing, duplicate, and conflicting data, unknown outcomes, and unfinished operations. Never revise an existing migration to reinterpret past data. If an upgrade fails, preserve the original. Never clear data to retry or let an older program overwrite newer data.

### Dependency checks

Shared UI capabilities must remain independent of business-specific screens. Access native privileges and storage only through the designated boundaries. When changing constraints, introduce forbidden and circular dependencies in an isolated copy and confirm that the intended rule causes the failure. Check indirect calls and timing that static rules miss.

## Dependencies and distribution

Before adding a dependency, explain the capability gap, cost, and removal plan. Distinguish runtime dependencies, development tools, and programs users install themselves. Rebuild from locked sources and verify licensing and integrity. When assets change, recheck distribution rights and the checksum inventory. Audits that submit information to external services require separate authorization.

## Releases and handover

Aim for a century of maintainability. For each release, preserve verifiable source, build conditions, tool and dependency origins, licenses, artifact digests, acceptance results, and migration and rollback procedures. Define stop conditions before a staged rollout. Pause the release if it cannot be rebuilt, permissions expand unexpectedly, or data cannot be recovered.

At least annually, and whenever maintainers change or a critical dependency stops receiving updates, have a successor independently rebuild the project, read old records, and restore a backup. Store materials off-site, retain necessary tools and dependencies as licenses permit, and migrate before media or formats become obsolete. When maintenance ends, preserve an offline reading or conversion path and disable execution paths that cannot be verified.

### macOS test builds and releases

Running Release manually in GitHub Actions produces only a test build for Apple Silicon Macs. Selecting a branch keeps the version in the app configuration. Selecting a tag uses the tag version. Pushing a new version tag automatically publishes a GitHub Release once verification passes. Tags such as `v0.1.0` produce stable releases. Suffixes such as `-alpha.1`, `-beta.1`, and `-rc.1` mark prereleases, numbered from 1. Build numbers distinguish runs of the same version.

Test builds and releases can reuse full checks only for the same commit pushed to the main branch of this repository. Packaging may run alongside checks, but uploads must wait for confirmed success. Rerun failed or canceled main-branch checks first. If there is no matching run, run the full checks independently. Tests may reuse compilation caches. Build installers from scratch in an isolated environment. Before compiling the app, use a small sample to verify architecture restrictions and disk image mounting. Verify the finished product separately.

Both test builds and releases provide a DMG and ZIP. To install, open the DMG and drag Kavo to Applications. Building the image requires Python 3.11 or later, with packaging tools installed in an isolated environment. Remount every image read-only and check the installer background, icon positions, Applications link, and app bundle signature.

Manual test builds use only a local app signature. After full checks pass for a tagged release, a separate macOS job signs the app with Developer ID Application and submits it for Apple notarization. Staple the ticket to the app first. Extract the final ZIP and verify the app. Then build the DMG from the same app, sign and notarize the image separately, and staple its ticket. Publish only after both pass signature, ticket, and Gatekeeper checks and both downloads match their digests. Never fall back to a test build after a signing failure. If notarization times out, check the submission status with Apple before deciding whether to retry.

Export the signing identity as PKCS#12 with a random password. Store the Base64 content and password in separate GitHub environment secrets for `macos-release`. Restrict deployment to `v*` tags. Store the Apple account for the same team, team ID, and app-specific password for notarization in repository Actions secrets. Replace both the certificate bundle and password if the certificate expires or is revoked. Use a temporary keychain for each signing run and delete it afterward. Before signing, confirm that the runner can find the newly imported team certificate in the default search list. Use the same certificate fingerprint for the app and disk image.

Before pushing a version tag, verify the release commit, confirm that the test build installs on the target device, complete the [release checks](PRODUCT.md#release-checks), and supply acceptance and rollback details. If the tag moves to a different commit or already has a release, including a draft, halt publication and inspect the original commit and assets. Preserve published releases and give revisions new version numbers.

### Clean rebuild

Start from a fresh copy of the specified commit. Record the platform, toolchain, dependency sources, and cache conditions. Exclude build artifacts, credentials, and personal data from the original workspace. Install locked dependencies. Verify that the full checks ran and locked content stayed unchanged. Launch the deliverable from the desktop and perform the [release checks](PRODUCT.md#release-checks).

### Restoring from an independent archive

Verify the archive against an independently stored digest. After unpacking, check source, test materials, assets, licenses, and execute permissions. Run all checks possible offline and record missing prerequisites. Before rollback, stop tasks, back up data, and verify readability on a copy. Keep the last usable archive. Treat dispatched operations with no final state as [unknown outcomes](subsystems/APP-SERVER.md#unknown-outcomes).
