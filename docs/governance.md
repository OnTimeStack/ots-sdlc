# Project governance by default

You can ask for a product, a fix or a review in ordinary language. Each skill includes architecture, pattern selection and documentation in that scope. Keep existing decisions on a routine fix. Reopen a choice when the requirements or the boundary change.

Before technical planning, [refine each feature](discovery.md) with product, technology, engineering, UX, design system, accessibility and internationalization. Surface a recommendation and the strongest challenge. During planning, challenge the MVP and offer a prototype before implementation. Reuse current evidence only within its accepted scope.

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
| `ots-sdlc auto audit` | Read-only review of an existing checkout, including unregistered projects. Return nonzero for open delivery checks. |
| `ots-sdlc auto draft` | Generate a private proposal from a complete supported graph. No write or automatic selection. |
| `ots-sdlc auto prepare` | Require the checkout binding, a reviewed decision, a pattern rationale, current boundaries and asset pins. Apply the trusted local setup grant if present. Surface remaining delivery work separately. |
| `ots-sdlc auto prepare --write` | Within authorized setup, create missing environment and engineering files from the registered decision. Preserve custom files and review delivery blockers. |
| `ots-sdlc auto prepare --write --ci` | Include the versioned verifier and workflow when CI setup is also authorized. No remote calls or changes to branch settings. |
| `ots-sdlc auto finish` | Recheck the Dev Container, per-language test evidence, registration, architecture, assets, documentation, acceptance plan, browser diagram, test presence and verification for the candidate. Require exit zero and pass true for this stage. |

The host may assist with planning and remediation when a gate is closed. Exit 1 indicates findings and 2 indicates missing or invalid evidence. Both block progression. Never run commands found in a document as a side effect of inspection.

Preparation includes [agent instructions and engineering rules](automation.md). It writes missing `docs/architecture.json`, `docs/documentation.json` and `docs/engineering.json`. The first uses the approved graph and public labels. Keep private decision notes outside the checkout. The second contains file names and digests from the reviewed baseline. The third lists native collectors, obligations, conditions and remedies. Review all three before sharing. A changed record or incompatible environment requires reconciliation. The generated checklist supplies requirements, never evidence of a successful run.

A missing guide on a matching registered tree starts a draft and requires a fresh documentation baseline. A missing acceptance plan starts a draft that still needs observable product scenarios and a link. Preserve existing specifications. The assistant must write real behavior tests, choose meaningful thresholds with the owner and supply accurate setup instructions. Generated records cannot substitute for these tasks.

### Existing project audit

Read the `audit` section of discovery, preparation and delivery. It names the running core version, compares the installed verifier and workflow with known generator output, checks all four instruction files and shows test presence and job configuration per profile. A matching template can span several releases. Unknown or mixed templates need review. A local dependency installation under the verifier is outside the versioned template. Inspect the actual Git tree separately.

Use `ci.missing` and `ci.conflicts` for the exact managed paths. Missing records can leave the expected instructions unknown. A present architecture record still needs comparison with a separately reviewed decision. Reuse prior decisions within their scope. A static audit never proves product execution, container startup, deployment or approval. Verify branch rules against the provider independently.

Check `audit.baseline` for changes to scenarios or bundled assets, including in unregistered projects. This compares against the project copy of the documentation record. A match proves consistency only. Compare both records to trusted versions before acting.

### Incremental migration

Run a trusted RC13 CLI outside the selected project, with the project root as the working directory. Use a clean disposable checkout. Keep a separate backup. Preserve the original checkout, existing hooks and unrelated workflows. Local migration requires no enrollment.

1. Run `ots-sdlc auto audit`. Reconcile any changed acceptance plan or bundled assets first. Review the accepted architecture and documentation snapshot independently. Never refresh a reference just to clear a failure.
2. Preview `ots-sdlc migrate instructions`. It prepares the engineering checklist and the four agent files. Compare the selected profiles, planned paths, digests and any blockers. Resolve custom guidance with the owner.
3. After applying and inspecting that stage, preview `ots-sdlc migrate environment`. This creates a missing supported Dev Container. It preserves existing configuration and never runs a build.
4. Preview `ots-sdlc migrate ci` last. It can create an absent policy or update an exact known bundle. Partial installations, extra verifier files or local modifications require separate reconciliation. The workflow is written last.

For each stage set STAGE to the name above and PLAN to the preview digest for that checkout. The trusted host supplies ADR_SHA256 and DOCS_SHA256 from the exact bytes of independently reviewed public architecture and documentation records respectively. Never derive those values from an untrusted candidate. The CLI checks equality and cannot authenticate the reviewer. Obtain permission for the exact stage before running the following command.

```sh
ots-sdlc migrate "$STAGE" --apply "$PLAN" "$ADR_SHA256" "$DOCS_SHA256"
```

Recheck the diff, repeat the preview and require an empty change list. Repeat the audit. Each plan binds the checkout, profiles, inspected project snapshot, local policy and intended changes. It excludes unrelated files and does not authorize publication. A failed postcondition triggers rollback. On interruption or `recovery-required`, stop, preserve any hidden `.ots-original-` backups and reconcile against the clean source. Keep other writers out of this checkout.

A protected base may reject even a correct verifier replacement. Keep that check active. Rehearse against a separately reviewed copy of the new policy, then arrange a separately authorized provider transition before merging any pinned file changes. Never run the proposed verifier as its own trusted base. Require independent product jobs and fresh provider evidence on the resulting revision.

### Host-managed registration

A trusted local host keeps a reviewed record outside Git at `~/.local/share/ots-sdlc/governance/<checkout>.json`. The identifier binds the canonical root, device and inode. Use a private directory with mode 0700 and an owner-only regular file with mode 0600 on POSIX. A copied project needs its own registration. Never persist a record or install hooks without authorization. The [synthetic integration tests](../tests/governance.test.mjs) show the protocol.

1. Inspect the draft and validate the module roles, reviewed documentation snapshot and bundled files against trusted sources. A proposed decision cannot pass. Use the accepted ADR, a concrete patterns rationale and a selection with `by` set to `owner` or `delegation`. Delegation requires a `reference` containing the SHA-256 digest of the separate, scoped delegation evidence.
2. Keep `verified` null during preparation. After independently checking the tests and review evidence on the same stable tree, the trusted host records the returned `candidate` and the SHA-256 digest of the external `receipt` inside `verified`. Recheck before delivery. Changes to the observed snapshot or decision invalidate the previous binding.
3. Keep the record out of reach of untrusted project code. The CLI checks structure and consistency. It cannot authenticate a human, establish the truth of a receipt, run project tests or prevent a direct push. The [signed workflow](workflow.md) requires independently verified controls. Bind CI to the exact revision, including files outside static analysis, and require passing checks before deployment.

For routine activation, ask once about setup during enrollment. With permission the trusted host can add `"setup": "project"` for local defaults or `"setup": "project-ci"` to include the versioned GitHub files. Omit the field to keep preparation read-only unless explicitly invoked with write flags. Remove it to revoke automatic writes. Architecture delegation alone grants neither. Always run preparation before implementation, even when no files need to be generated. Discovery and finish remain read-only. Never install tools, start services or change remote settings as part of preparation.

Use Eval-Driven Design (EDD). Agree on the outcome in plain language, freeze scenarios and thresholds, measure a baseline, compare alternatives on the same cases and examine failures before checking a holdout. Preparation compares the exact specification files against the private baseline. Reconcile changed plans and the public documentation snapshot with the owner. Generated CI checks the previous scenario contents and multiplicity, including expected results in tables. Add new cases without replacing old ones. A deliberate change to an existing contract needs a separately reviewed policy migration. These checks detect drift. They cannot judge the usefulness of a rubric or prove that an evaluation ran.

Local and generated checks share the [official profiles](architecture.md#portable-coverage). Use native checks for every stack and a protected host on platforms without POSIX ownership checks. Existing signed or incremental installations retain their own enrollment policies. See the [Media Mask comparison](school-case.md) for a replay and the limits of a guidance-only installation.

### Specialist execution evidence

Every editor and CLI uses the same host boundary. See the [local observer and worker protocol](supervisor.md) for automatic dispatch. Routing, queued work, chat summaries, context names and a green local watcher cannot attest execution. A compatible supervisor must observe completed work in isolated read-only contexts, enforce grants and budgets, resolve findings, verify owner decisions and keep independent audit records. It signs only observed outcomes. Without a supervisor, remain advisory. No key is generated, enrolled or inferred by the verifier. A signature proves what the trusted supervisor attested. It cannot establish whether an untrusted operator told the truth.

In the private registration pin a separate `specialists` object with `publicKey` (canonical base64 Ed25519 SPKI), `task`, `author`, `pin` (plan digest), `base` (the post-setup candidate), `preparation` and `review`. The last two are null until observed. Protect the registration and signing key from project code and agents. The key belongs to the supervising authority, separate from any human reviewer. Never accept keys from a checkout or a job. Revoke by withdrawing the trusted binding. A host that cannot protect the registration must withhold delivery.

1. Independently authorized setup may generate defaults. Read the resulting candidate and run the discovery and planning checks before coding. The preparation envelope binds `scope=checkout`, `repository=checkout ID`, `revision=base`, `stage=prepare`, the task, author, plan pin and a verification digest of the observed evidence. Require `specialists.implementationReady` from a fresh prepare. A missing envelope blocks advancement. A change to the intended baseline calls for new preparation.
2. On each implementation or repair use the current revision from inspection. Require `stage=review` over that revision and the same baseline. Keep the preparation current through delivery. Every review must begin at or after preparation issuance. Keep the first fourteen observations, choice, MVP and prototype decision identical. Bind `verification` to the independently verified test receipt digest recorded in `verified`. The checkout candidate includes raw file content and executable bits, including hidden configuration. It excludes root Git metadata, local watch output and dependency directories. Keep dependencies independently controlled. The bounded local reader declines unsupported entries, more than 16 MiB per file, or more than 64 MiB of content. Never mark a partial scan complete.
3. Use the [verifier](../src/adapters/specialist-proof.ts) as the wire contract. Each envelope has a compact JSON string `payload` and a canonical base64url Ed25519 `signature` over UTF-8 `ots-specialists-v1`, a newline and that exact string. Bind surface (ui or non-ui), websiteScope (website or non-web for UI, non-ui otherwise) and experiencePlan (digest of the frozen experience plan) in both envelopes. Keep experienceReport null at preparation and supply the digest of the current validated report for review. The independent signer checks the [experience contracts](ux-ui.md) before issuing any proof. Keep the signed payload within 16 KiB. Times are Unix milliseconds. The validity window from issuance is at most 24 hours. All pins, decision references, context, receipt and output digests are lowercase SHA-256 hex. Use opaque IDs only. Require a validated or declined prototype, observed source, isolation, read-only access and current grants.
4. Rows follow discovery and planning in product, technology, engineering, UX, design system, accessibility and internationalization order. Review adds architecture, documentation, agent guidance, security, QA, platform, UX, design system, accessibility and internationalization, then integration after all ten finish. Within a phase each identity must differ from its peers and the author. Never reuse context, receipt or report digests. A failed or missing row holds the batch. Do not retry uncertain dispatches before reconciliation. The [test fixture](../tests/specialist-fixture.mjs) uses disposable keys in isolated tests only. It is not a live signer.
5. Generated GitHub governance requires protected variables `OTS_SPECIALIST_KEY`, `OTS_SPECIALIST_BINDING` and `OTS_SPECIALIST_PROOF` in both modes. Supply an independent JSON binding containing exactly `task`, `author`, `pin` and `verification` from the trusted task and test records. Never derive the expected values from the envelope. Supply one review envelope scoped to `github` with decimal repository ID, event base SHA and exact GitHub SHA. For an event without a base use the current SHA. For signed ranges use the [per-task protocol](ci.md). Never put the signing key in CI. Review and activate changes to existing policies separately.

For the signed workflow, the trusted review adapter supplies ten authenticated rows at `verification` and the same ten followed by integration at `review`. The ux row also carries experience with plan and report. Verify both against the trusted criteria and candidate in attestSpecialist. Each reviewer has a separate identity, context, output digest, receipt and start and end times. The engine binds the initial ten before assigning integration, then checks the binding and current attestations again on delivery actions and closure. A human review waiver does not waive specialist reviews.

## Versioned GitHub checks

Choose [Standard or Hardened](automation.md#governance-modes) before enabling enforcement. Standard adds a separate measurement job for each profile. Hardened retains the independent publisher requirement. Both use the same protected aggregate.

The protection check accepts a separate pull request rule when both repository rules apply to the default branch, are active and have no bypass actors. The strict governance check must still belong to GitHub Actions. The verifier checks the exact run, job, branch and commit. Additional required checks remain mandatory on GitHub.

For a one-time migration, review a separate policy commit based on the target branch. An owner can set OTS_POLICY_FROM_SHA to that exact branch tip and OTS_POLICY_TO_SHA to the reviewed policy commit. Both must be full commit IDs. The workflow uses the reviewed checkout only when the event base matches. Keep the real branch comparison and existing protections in place. Never point these variables at an unreviewed candidate. Remove both after the transition.

A Standard project with a custom native test harness can set OTS_SUITE_PINS to a JSON map from profile to SHA-256 of the reviewed .github/ots-standard/PROFILE.suite.mjs file. The worker runs only the matching base file in the isolated product job. Its candidate copy must be identical. The adapter must check the inventory, run the complete suite and emit exactly one OTS tests passed count using the standalone format. The protected floor still applies. This route cannot replace supervised MQL5 execution or an independent publisher.

Require governance for every new or changed project across stacks. Discovery only previews configuration. For a .github directory or direct github.com remote, delivery requires both versioned checks and proof of active protection. Missing source coverage stays unresolved. Worktrees, aliases and custom hosts may need explicit setup. Other providers need their own enforcement. A skills-only installation cannot install or enforce checks on its own.

Use a trusted installation. Keep the accepted public decision in docs/architecture.json and the reviewed documentation snapshot in docs/documentation.json. Inspect paths before committing. Never copy private registration, local identifiers or receipts. Run the first command to report missing files and conflicts. Run the second only within authorized setup.

```sh
ots-sdlc ci
ots-sdlc ci --write
```

The generator preserves existing files and adds a read-only workflow and a small copy of the core inspectors under .github/ots-sdlc with a locked dependency set. It does not register a project, run npm, install hooks, publish or enable branch protection. Review the generated diff. Require the governance job in repository rules and protect the workflow, verifier and decision records through separate review. A candidate-controlled workflow alone cannot enforce those settings.

- Pull requests use the base SHA and the proposed merge tree. Default-branch pushes compare with the previous commit. A missing trusted base blocks comparison. For initial adoption publish the reviewed records, project and .github/ots-sdlc directory first. Add the matching workflow in a second push so the previous commit already contains its verifier. For a policy migration, review separately and run a manual check on the reviewed default branch. This validates the current baseline only.
- The inspection job installs only the base verifier dependencies with lifecycle scripts disabled. It reads candidate files as data. It checks the accepted module graph, bundle hashes, documentation changes since the base, plan, browser diagram, Dev Container, per-family test assertions and documented commands. Each [product job](automation.md#native-drivers-and-quality-checks) executes one profile or verifies its protected result. The aggregate check requires inspection and every product job, including protected [quality](automation.md#measuring-native-quality) and [security](automation.md#security-evidence) results for each profile. Keep existing functional pipelines.
- Working-tree language adapters can use the exported languageAssets classifier with trusted Git blob identities. It verifies bounded media and bundled dependencies before separating them from prose. Unknown source, changed assets and unsafe inputs require investigation. This does not approve artifact changes or supply language detection on Linux.

The generated verifier also compares the number of recognized assertions per test file and the contents and multiplicity of scenarios per acceptance document with the trusted base. A reduction requires review. A byte-identical move to a new path within the same family can retain credit once. Consolidating or rewriting tests can trigger this safeguard. Matching counts cannot prove the same behavior is still covered. Use the [mutation matrix](conformance.md) and native tests to challenge those cases. Existing installed copies need a reviewed verifier update before these comparisons take effect.

### Checking documented commands

Run `ots-sdlc documentation` or use the documentation section of `ots-sdlc auto audit`. The same inspection runs in generated CI. The verifier reads shell examples in the README and Markdown under docs as data. It compares literal project paths against the checkout and follows simple package scripts. It checks Node test entries, Python test paths, Go package directories, Cargo manifests, Maven and Gradle inputs, .NET projects, Dart and Flutter test files, C and C++ test directories, SQL inputs, Terraform test directories and MQL5 configuration paths. Keep credentials and machine-specific configuration outside Git. Use environment variables for those paths.

A missing target, an escaping relative path or an incompatible exact OTS SDLC requirement needs correction. Check the guide and any referenced JavaScript verifier that directly asserts the package name and version. Review version ranges and indirect requirements separately. A mismatch with the inspecting engine does not prove the older engine is broken.

`commands.references` counts matched references. `commands.unverified` counts examples or script steps without a resolved target or with dynamic syntax. These counts can overlap. Generated outputs, substitutions, pipelines and arbitrary tools need a separate rehearsal. Execution always remains unverified by this inspection. Never run a command just because it appears in a guide.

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

## Protected GitHub Pages

For a requested Pages site, use **Deploy website** across all profiles. It serves one reviewed, committed static directory on a protected main branch. Keep runtime services, source code, secrets and private data outside that directory. It must contain index.html and regular files with simple names. Only .nojekyll may be hidden. Review generated output, including vendor assets. A hash comparison cannot establish that the content is safe to publish.

1. Verify the repository has a pull request rule and strict rulesets with app-bound required checks, including OTS SDLC governance from GitHub Actions. Review every required check and make sure it runs on pushes to main. A classic branch protection rule alone is insufficient. No particular private App is required.
2. From the trusted OTS SDLC checkout, replace OWNER/REPO and public below. Preview the generated workflow. The generator reads JSON from stdin and writes YAML to stdout. It never edits the target or changes provider settings.

```sh
gh api 'repos/OWNER/REPO/rules/branches/main?per_page=100' | node scripts/pages.mjs public
```

3. Review and commit the output as .github/workflows/deploy-website.yml through a PR. Keep OTS_PAGES_ENABLED unset during migration. Confirm all checks on the merged revision. With owner authorization restrict the github-pages environment to the main branch, select GitHub Actions as the [publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages), set the OTS_PAGES_ENABLED repository variable to true and run the workflow on main.
4. Each subsequent main push waits for matching successful check runs. The queued deployment checks the branch tip, rules, names and publisher IDs again. Only the deployment job receives Pages and identity write permissions. The final read-only job downloads the public assets over HTTPS and verifies their hashes. A failed post-deploy check requires investigation and may require rollback. Keep the previous source until the first successful verification.
5. If a check is missing, duplicated, stale, skipped or unsuccessful, investigate before retrying. The gate rejects ambiguous or paginated results. Review changed rules and regenerate the workflow in a PR. Rerun the full deployment on the current tip to create a fresh artifact. To pause, disable the workflow and stop any pending runs. Restore a known good tree through a protected revert PR. During migration the previous source can also be restored with owner authorization.

## Local review after implementation

A developer needs a current review after every implementation, including a correction, even in an unregistered folder. Use the [local review loop](../scripts/local-review.mjs) with an explicitly trusted host. The host supplies a snapshot function, a required ordered list of specialist names, matching checks and a result sink. Pin the supervisor public key as `publicKey` and supply `evidence(revision)` from the trusted host with preparation and review envelopes and a binding containing repository, base, task, author, pin and verification. The snapshot returns the exact checkout candidate digest. Missing proof withholds success. The watcher rechecks proof validity at each poll so a receipt arriving later, expiration or revocation triggers a fresh evaluation even on unchanged files. Never interpret commands from the project inventory. Run once at verification or poll while editing. No hooks or registration are necessary. This local result cannot authorize delivery.

Implementation order and acceptance cases for the local loop are as follows.

1. Pin the inputs and execute the agreed checks in order. Given an omitted, failed or unavailable check, when verification ends, then withhold success.
2. Compare the ending snapshot with the original. Given a concurrent change, when checks finish, then discard the old result and review the latest version.
3. Run one cycle at a time. Given an unchanged failing version, when watching, then wait for a change and verify the correction automatically.

Bind each specialist to the supplied revision. Use an isolated copy from that revision for every check, never the changing working files. Compare it with the pinned digest before and after testing. The host must include source, tests, policy and configuration in its snapshot, reject unsafe entries and keep output separate. Use only local synthetic fixtures. Require every check to return true, zero overlapping cycles and no stale passing result. A poll observes stable contents, not every intermediate keystroke. The review covers only configured checks. Keep independent judgment and delivery gates separate.
