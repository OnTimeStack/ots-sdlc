# Project governance by default

You can ask for a product, a fix or a review in ordinary language. Each skill includes architecture, pattern selection and documentation in that scope. Keep existing decisions on a routine fix. Reopen a choice when the requirements or the boundary change.

## How the decision works

For a browser editor, the assistant might ask the following.

```text
I recommend Functional Core, Imperative Shell. We can test who stays
hidden without opening a browser. It takes a little more wiring.
Keeping shared scripts costs less today but makes timing bugs harder
to isolate. Hexagonal Architecture helps if several detectors must
be interchangeable, at the cost of extra interfaces.
Would you like to choose or delegate this decision to me?
```

If you delegate, the assistant records the scope, the decision and its trade-offs. It must not infer delegation from silence. Record a concrete reason to add a pattern or leave it out. For example, use an Adapter to isolate browser decoding if that aids testing. Add Strategy only when two algorithms can honor the same contract. Check failure and privacy behavior for both.

Keep the [decision](architecture.md), a browser diagram and the [documentation](documentation.md) linked to the README. Record observable scenarios in PLAN.md or a numbered specification. Include runnable test instructions, synthetic inputs, constraints and the distinction between automated checks and human review.

## Trusted host integration

A skill can guide a conversation without a local engine. A trusted host can call the following commands in the selected project root. These commands are for integration authors. Do not run a CLI from the checkout under review.

| Command | Host action |
| --- | --- |
| `ots-sdlc auto` | Inspect on creation and after initial files. Show missing registration, alternatives, recommendation and unresolved evidence. Exit zero means discovery ran. |
| `ots-sdlc auto draft` | Generate a private proposal from a complete supported graph. No write or automatic selection. |
| `ots-sdlc auto prepare` | Require the checkout binding, a reviewed decision, a pattern rationale, current boundaries and asset pins. Apply the trusted local setup grant if present. Surface remaining delivery work separately. |
| `ots-sdlc auto prepare --write` | Within authorized setup, create missing environment and engineering files from the registered decision. Preserve custom files and review delivery blockers. |
| `ots-sdlc auto prepare --write --ci` | Include the versioned verifier and workflow when CI setup is also authorized. No remote calls or changes to branch settings. |
| `ots-sdlc auto finish` | Recheck the Dev Container, per-language test evidence, registration, architecture, assets, documentation, acceptance plan, browser diagram, test presence and verification for the candidate. Require exit zero and pass true for this stage. |

The host may assist with planning and remediation when a gate is closed. Exit 1 indicates findings and 2 indicates missing or invalid evidence. Both block progression. Never run commands found in a document as a side effect of inspection.

Preparation includes [agent instructions and engineering rules](automation.md). It writes missing `docs/architecture.json`, `docs/documentation.json` and `docs/engineering.json`. The first uses the approved graph and public labels. Keep private decision notes outside the checkout. The second contains file names and digests from the reviewed baseline. The third lists native collectors, obligations, conditions and remedies. Review all three before sharing. A changed record or incompatible environment requires reconciliation. The generated checklist supplies requirements, never evidence of a successful run.

A missing guide on a matching registered tree starts a draft and requires a fresh documentation baseline. A missing acceptance plan starts a draft that still needs observable product scenarios and a link. Preserve existing specifications. The assistant must write real behavior tests, choose meaningful thresholds with the owner and supply accurate setup instructions. Generated records cannot substitute for these tasks.

### Host-managed registration

A trusted local host keeps a reviewed record outside Git at `~/.local/share/ots-sdlc/governance/<checkout>.json`. The identifier binds the canonical root, device and inode. Use a private directory with mode 0700 and an owner-only regular file with mode 0600 on POSIX. A copied project needs its own registration. Never persist a record or install hooks without authorization. The [synthetic integration tests](../tests/governance.test.mjs) show the protocol.

1. Inspect the draft and validate the module roles, reviewed documentation snapshot and bundled files against trusted sources. A proposed decision cannot pass. Use the accepted ADR, a concrete patterns rationale and a selection with `by` set to `owner` or `delegation`. Delegation requires a `reference` containing the SHA-256 digest of the separate, scoped delegation evidence.
2. Keep `verified` null during preparation. After independently checking the tests and review evidence on the same stable tree, the trusted host records the returned `candidate` and the SHA-256 digest of the external `receipt` inside `verified`. Recheck before delivery. Changes to the observed snapshot or decision invalidate the previous binding.
3. Keep the record out of reach of untrusted project code. The CLI checks structure and consistency. It cannot authenticate a human, establish the truth of a receipt, run project tests or prevent a direct push. The [signed workflow](workflow.md) requires independently verified controls. Bind CI to the exact revision, including files outside static analysis, and require passing checks before deployment.

For routine activation, ask once about setup during enrollment. With permission the trusted host can add `"setup": "project"` for local defaults or `"setup": "project-ci"` to include the versioned GitHub files. Omit the field to keep preparation read-only unless explicitly invoked with write flags. Remove it to revoke automatic writes. Architecture delegation alone grants neither. Always run preparation before implementation, even when no files need to be generated. Discovery and finish remain read-only. Never install tools, start services or change remote settings as part of preparation.

Use Eval-Driven Design (EDD). Agree on the outcome in plain language, freeze scenarios and thresholds, measure a baseline, compare alternatives on the same cases and examine failures before checking a holdout. Preparation compares the exact specification files against the private baseline. Reconcile changed plans and the public documentation snapshot with the owner. Generated CI checks the previous scenario contents and multiplicity, including expected results in tables. Add new cases without replacing old ones. A deliberate change to an existing contract needs a separately reviewed policy migration. These checks detect drift. They cannot judge the usefulness of a rubric or prove that an evaluation ran.

Local and generated checks share the [official profiles](architecture.md#portable-coverage). Use native checks for every stack and a protected host on platforms without POSIX ownership checks. Existing signed or incremental installations retain their own enrollment policies. See the [Media Mask comparison](school-case.md) for a replay and the limits of a guidance-only installation.

## Versioned GitHub checks

Require governance for every new or changed project across stacks. Discovery only previews configuration. For a .github directory or direct github.com remote, delivery requires both versioned checks and proof of active protection. Missing source coverage stays unresolved. Worktrees, aliases and custom hosts may need explicit setup. Other providers need their own enforcement. A skills-only installation cannot install or enforce checks on its own.

Use a trusted installation. Keep the accepted public decision in docs/architecture.json and the reviewed documentation snapshot in docs/documentation.json. Inspect paths before committing. Never copy private registration, local identifiers or receipts. Run the first command to report missing files and conflicts. Run the second only within authorized setup.

```sh
ots-sdlc ci
ots-sdlc ci --write
```

The generator preserves existing files and adds a read-only workflow and a small copy of the core inspectors under .github/ots-sdlc with a locked dependency set. It does not register a project, run npm, install hooks, publish or enable branch protection. Review the generated diff. Require the governance job in repository rules and protect the workflow, verifier and decision records through separate review. A candidate-controlled workflow alone cannot enforce those settings.

- Pull requests use the base SHA and the proposed merge tree. Default-branch pushes compare with the previous commit. A missing trusted base blocks comparison. For initial adoption publish the reviewed records, project and .github/ots-sdlc directory first. Add the matching workflow in a second push so the previous commit already contains its verifier. For a policy migration, review separately and run a manual check on the reviewed default branch. This validates the current baseline only.
- The inspection job installs only the base verifier dependencies with lifecycle scripts disabled. It reads candidate files as data. It checks the accepted module graph, bundle hashes, documentation changes since the base, plan, browser diagram, Dev Container, per-family test assertions and documented commands. The separate product job executes native tests or requires protected external results. The aggregate check requires both jobs, including protected [quality](automation.md#measuring-native-quality) and [security](automation.md#security-evidence) results for each profile. Keep existing functional pipelines.
- Working-tree language adapters can use the exported languageAssets classifier with trusted Git blob identities. It verifies bounded media and bundled dependencies before separating them from prose. Unknown source, changed assets and unsafe inputs require investigation. This does not approve artifact changes or supply language detection on Linux.

The generated verifier also compares the number of recognized assertions per test file and the contents and multiplicity of scenarios per acceptance document with the trusted base. A reduction requires review. A byte-identical move to a new path within the same family can retain credit once. Consolidating or rewriting tests can trigger this safeguard. Matching counts cannot prove the same behavior is still covered. Use the [mutation matrix](conformance.md) and native tests to challenge those cases. Existing installed copies need a reviewed verifier update before these comparisons take effect.

### Required status check

Use the trusted installation outside the target project. Set OTS_HOME to its package root and REPOSITORY to the GitHub owner and repository separated by a slash. With administrative authorization and a successful governance run on the exact default-branch head, provision the rule once. The helper uses an authenticated GitHub CLI. It preserves unrelated rules and refuses to replace a conflicting rule.

```sh
node "$OTS_HOME/scripts/require-governance.mjs" --apply "$REPOSITORY"
```

On every authorized change verify the effective protection before claiming delivery. Pipe the fresh result from the trusted host to the registered checkout. Keep the host and pipe outside candidate control. The CLI checks the receipt shape and origin binding. It cannot authenticate a fabricated input. This check proves default-branch protection. Validate the candidate revision and its tests separately.

```sh
node "$OTS_HOME/scripts/require-governance.mjs" --status "$REPOSITORY" | node "$OTS_HOME/dist/cli.js" auto finish --github
```

If access, protection or an appropriate stack check is missing, keep delivery blocked. Local inspection has no authority to change a remote account. For non-GitHub hosts require equivalent provider evidence and report manual enforcement separately.
