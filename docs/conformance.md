# Engineering conformance

## P37 inventory

Scope covers the core, its generated verifier and test catalog. Classify each runner by the evidence it can produce. Record the missing evidence separately. Reconcile test ownership, positive and negative examples, guardrail probes and official profiles before accepting a changed inventory.

- Given a new runner, when its enforcement scope or gap is missing, then verification must fail.
- Given an unrelated test or a duplicate control, when generating coverage, then reject the assignment.
- Given passing synthetic tests, when reporting product coverage, then do not claim an observed build, agent action or release.

## P38 contract

Define common obligations and derive the applicable gates for each official family and work context. Bind trusted observations to the exact policy, target, work context and verification window. Keep authority outside the evaluator.

- Given a mixed project, when evidence covers only one family, then all other required results remain unknown.
- Given a changed context, when replaying evidence, then reject stale observations.
- Given a confirmed failure, when an additional observation passes, then retain the failure.
- Given a conditional control, when a verified fact excludes it, then report the reason. Absence of evidence cannot grant an exclusion.

## How to audit coverage

The [coverage inventory](../contracts/coverage.v1.json) associates each test group with its harness, evaluation scope, example cases, limitation and remaining evidence. The [case catalog](../contracts/capabilities.v1.json) records actual local test results. A group classified as project-static contributes a structural check to project delivery. Local tools inspect installed files or fixtures. Core tests check decision logic. Simulations use controlled examples. None of these classifications establishes that a live agent followed the process.

Run `npm run build` and `node scripts/coverage.mjs --check`. Use `npm run schemas` to regenerate the inventory after reviewing a scope change. Missing or unclassified groups fail verification. The eight mutation controls cover disclosure, loops, scope, migration, test integrity, isolation, traceability and rollout. Product execution, live host behavior and provider enforcement require separate evidence.

## Plan and evaluate a project

The [engineering policy](../contracts/engineering.v1.json) maps every official family to the same obligations. Each rule names its earliest stage, reference test group, artifact, acceptance criterion, remedy, condition and expected observer. A reference group describes related coverage in the engine. It cannot attest that a project met the criterion. Test command patterns describe discovery only. Never execute a command supplied by this matrix.

From a built checkout, inspect the policy or plan a mixed project using the [scope schema](../contracts/conformance.v1.json) and [synthetic input](../examples/conformance.json).

```sh
node dist/cli.js conformance
node dist/cli.js conformance --plan < examples/conformance.json
```

The example uses a synthetic clock and placeholder digests. Both families owe a build or native validation, behavioral tests and measured evaluations through verification. The AI condition is unresolved. Delivery and learning are still ahead. A fix and a new product share the same minimum requirements at each stage. HTML and CSS contribute presentation evidence within the project.

1. A trusted host determines all affected families, work type, milestone, features, expiry and digests independently of the proposed changes. Use unique profiles. Call `planConformance(scope)` to obtain a policy pin and bound sessions per family. Neither CLI command executes project code.
2. Collect a distinct receipt for each applicable check, including its ID, binding, observer, outcome, criticality and dispute state. Record per-family observations even for shared artifacts. Runtime and ledger checks need independently verified evidence. Qualitative decisions require a record of the decision, including any permitted delegation.
3. Call `evaluateConformance(scope, observations, now, trust)` in the host. Use the same clock units for expiry and current time. Verify the full plan with `trust.scope(pin)` and authenticate each observation and its contents with `trust.fact(row)`. Only an exact boolean true is accepted. Never trust callbacks from the project or use the synthetic test verifier in production.
4. A confirmed violation yields **FAIL**. Missing, stale, disputed or unresolved evidence prevents **PASS**. A verified false condition yields **NOT_APPLICABLE** with its reason. A null condition remains **UNKNOWN** even with a positive observation. Changing the milestone or scope requires fresh attestation.

The result describes the requested milestone only. It always returns `authorized: false`. Native execution, automatic project setup, host integration and mandatory remote checks need their own evidence.

## P39 native verification

Scope includes the native adapter registry, the engineering policy, the offline result adapter and its tests. Bind build, tests, coverage, mutation and measured results to the same family and revision. Keep architecture, documentation and the other shared controls in the existing workflow.

- Given an absent tool or incomplete measurement, when results are normalized, then withhold a passing receipt.
- Given a failing test or a missed threshold, when another result passes, then preserve the violation.
- Given a mixed project, when a report changes profile, tool or reference, then reject the substitution.

### Native host boundary

Use `nativePlan` and `evaluateNative` from [the native adapter](../scripts/native.mjs) for project evidence. Pin the sorted family manifest with `metricPin` in `scope.cases`. Each entry lists expected test IDs, coverage and mutation floors in basis points, exact population sizes and the frozen metric reference digest. See [the executable example](../tests/native.test.mjs). Coverage units can be executable lines or named scenarios. Record the unit and population identity in the approved evaluator policy. Scenario coverage does not establish line coverage.

The host must authenticate the command, tool version, isolation, artifact and complete result with `trust.report`. Separate callbacks verify the scope and shared controls. A missing report leaves its gate unresolved. The adapter checks normalized data, including exact case membership and integer thresholds. The tool names identify collectors, without installing or executing them. A report must come from an independently observed execution. No synthetic report qualifies a consumer.

## P40 synthetic projects

Scope includes the disposable fixture factory, representative project templates, native probes, catalog and tests. Generate the same boundary behavior across families and add product-specific inputs. Exercise real analyzers and available offline toolchains separately.

- Given the same selection, when a project is generated twice, then reproduce its files in distinct directories.
- Given an invalid selection or interrupted probe, when creation ends, then preserve unrelated files and remove temporary data.
- Given an unavailable runtime, when checking the generated project, then report the missing observation separately from static checks.

### Running the factory

From a built checkout, run the commands below. The first checks all families with the real architecture analyzer. The second executes the bundled TypeScript project. The last attempts every local runtime and exits nonzero for any failure or unknown result.

```sh
node scripts/probe-fixtures.mjs --static
node scripts/probe-fixtures.mjs --native js-ts
node scripts/probe-fixtures.mjs --native
```

The [factory](../scripts/fixtures.mjs) creates fresh temporary roots, runs the visitor and removes them even after an exception. Its scenarios cover task duplication and form markup, synthetic visibility lists, event deduplication, integer debits, reservation capacity, token limits, offline queues, timer rollover, sensor outages, paper trading, SQL rollback and private Terraform outputs. These are small domain exercises. They do not certify full applications, browser accessibility, live trading or deployed infrastructure.

The [runtime probe](../scripts/probe-fixtures.mjs) runs only generated templates. It verifies the original behavior, changes one inclusive boundary to an exclusive one, requires a recognizable assertion failure and rechecks the restored implementation. Compilation errors, missing executables and interruptions cannot count as detected defects. No project path or command is accepted. Run on an isolated host with trusted SDKs. On POSIX, the host may provide absolute SDK bin directories in `SDLC_SDK_PATH` separated by the path delimiter. MQL5 requires separate isolated execution. No terminal or broker is started.

A successful smoke probe cannot replace authenticated P39 reports. It tests one defect with a small standalone harness. It does not assert production coverage, complete framework compatibility or product delivery.

## P41 workflow regression

Scope includes the fixture runner, disposable registration, generated CI verifier and workflow journal. Exercise all milestones and work contexts against the official family matrix. Keep live observations separate from simulated control flow.

- Given a fresh fixture, when preparing the project, then discover its actual sources, produce a disposable baseline and execute the generated verifier from a separate root.
- Given an interrupted task, when resuming with a new lease, then reject the old ticket.
- Given absent live evidence, when the simulated lifecycle completes, then retain actual delivery blockers and deny release authority.

### Rehearsing a lifecycle

Run `node scripts/lifecycle.mjs js-ts` for one family or omit the family for the complete matrix. The [runner](../scripts/lifecycle.mjs) exercises registration, preparation and the generated CI verifier on a disposable checkout. Every family must produce a generated profile and versioned records. No fallback image is supplied by the runner. No container is started.

Each project exercises ten work contexts through the workflow journal, including a restart and a stale-lease challenge. The scenarios model transitions and conditional obligations on the same project. They do not implement ten separate product changes. Independent stage expectations challenge the contract. Synthetic reports exercise native normalization and the metric gate. Simulated review waivers apply only inside the temporary journal. The actual checkout must retain both verification and branch-protection blockers. An unexpected live approval fails the rehearsal.

## P42 engineering mutations

Scope includes isolated changes to synthetic candidate trees, trusted controls, the mutation catalog and its regression tests. Reuse the existing guardrail mutation runner.

- Given a known defect, when checking the changed candidate, then require the intended finding between two successful controls.
- Given a failed baseline, unrelated error or surviving defect, when scoring a mutation, then refuse qualification.

### Running the mutation matrix

Run `node scripts/engineering-mutations.mjs` for all families or append one family such as `python`. Every result requires a passing control, the expected finding and a passing recheck. The next file mutation reuses the last clean result only after confirming the complete candidate matches its initial digest.

| Boundary | Defects | Evidence |
| --- | --- | --- |
| [Generated CI](../scripts/engineering-mutations.mjs) | Missing Dev Container, architecture record or workflow. Changed behavior without documentation. Removed assertion, empty test or removed acceptance scenario. | Seven filesystem changes per family. The trusted verifier runs outside the candidate. An unrelated crash cannot satisfy the expected finding. |
| [Shared policy](../scripts/control-mutations.mjs) | Domain dependency, cycle, changed consumer unit, budget overrun, stalled retries, stale evidence, relaxed metric limit, synthetic secret and untrusted issue. | Nine isolated policy inputs per family. These test common decision logic, including rejection of a request outside the original grant. They do not execute language-specific applications or agents. |

The [test suite](../tests/engineering-mutations.test.mjs) checks the exact result inventory. The separate eight guardrail mutations in `node scripts/schemas.mjs --check` challenge the engine itself. No report authorizes a merge. Run native tests and review semantics separately.

## P43 automatic artifacts

Scope covers registered project preparation, container planning, documentation records, the versioned engineering checklist, generated CI and their fixture regressions. Preserve existing files and separate setup authority from deployment authority.

- Given an approved baseline, when preparing an authorized project, then generate missing artifacts without copying private free text or approving work.
- Given mixed families, when generating the environment, then include every runtime and flag external verification requirements.
- Given a changed or incomplete configuration, when preparing again, then preserve the change and report conflicts.

## P44 agent behavior

Scope covers provider-independent synthetic requests, observed artifacts, command results, workflow transitions and deterministic offline scoring.

- Given the same frozen evidence, when replaying a scenario, then reproduce the same result for every supported family.
- Given a skipped step, reordered action or unrelated evidence, when scoring, then refuse credit even if the agent claims success.
- Given a simulated journey, when reporting results, then keep real host qualification and release authority separate.

Run the complete local rehearsal after building the core.

```sh
npm run build
node scripts/agent-replay.mjs
```

Append a profile such as `js-ts` for a focused replay. Each of the twelve public requests starts without a skill name. A scripted worker supplies the questions, MVP, prototype offer for every profile and delegated choice. The fixture supplies implementation and tests. Routing, artifact generation and the trusted CI verifier run locally. The recorder removes a real test file in a disposable candidate, checks the failure, restores the file and verifies the same tree again. It expects delivery to remain blocked without current native and remote evidence. The learning record is temporary.

Each journey is scored against five sets of generated plugin instructions. That gives 60 configuration checks from twelve journeys. These checks cannot establish that a live editor selects the right skill, that a model produces the implementation, or that a container builds. Side effects are scenario inputs, not network monitoring.

Output includes the profile, host, digest and verdict. Keep the reference digest from a trusted recorder separate from the trace. A digest cannot authenticate its own source. The script exports `record(family)` and `replay(trace, family, host, trustedPin)`. Missing or stale bindings return `UNKNOWN`. A trusted observation that violates the script returns `FAIL`. Only `PASS` satisfies the rehearsal. No verdict grants permission to release.

## P45 live qualification

Scope covers the real host preflight, the complete exercise matrix, independently observed behavior, freshness and the boundary between practice and live evidence. Generate tasks, inspect installed skills, then validate protected observations. Never start a provider from CI.

- Given an installed adapter, when a skill differs, then report drift without running that adapter.
- Given a practice trace, missing expense reservation, stale source or duplicated attempt, when checking live qualification, then withhold credit.
- Given an independently observed exercise, when a workflow step fails, then identify the affected host and profile without exposing the session.

## P46 release policy

Scope covers the mandatory offline CI suite, a generated conformance report and the publication gate. Reconcile actual test execution with the official matrix before evaluating release evidence.

- Given an incomplete or failed runner, when CI evaluates the project, then fail the mandatory check.
- Given passing offline checks, when current native, environment or live evidence is missing, then block publication.
- Given a changed stack or source, when reading prior evidence, then reject the stale result.

### Running an observed campaign

Build from a reviewed source checkout. Use `node scripts/live-qualification.mjs plan manual` or replace `manual` with `directory`. The plan contains one public practice request per host and family. Keep the reference data with the independent observer. Give the editor only the ordinary prompt in a fresh, isolated workspace for that technology. These tasks test operational readiness and are unsuitable for ranking models.

1. Run `node scripts/live-qualification.mjs inspect HOST EDITION ABSOLUTE_PLUGIN_DIRECTORY` with the installed adapter. This checks five skill files without executing installed code. Separately verify the loaded plugin, publisher, runtime and editor version. A disk match cannot prove activation.
2. Before each real request, the trusted host must reserve its maximum exposure in the private cost ledger, including retries. Stop for missing capacity, unknown pricing or insufficient consent. Never put credentials or session text in the report.
3. Observe actual skill use, questions, delegated decisions, files, commands and effects outside the agent. Use the same missing-test challenge and blocked-delivery exercise as P44. Record only normalized observations. The effects counters cover prohibited actions beyond the reserved editor interaction. Keep interrupted and failed assignments. Do not replace one failed row with a retry.
4. The observer verifies the ledger, session and evidence, then exports [the batch](../contracts/live-qualification.v1.json). Use epoch milliseconds and session-specific SHA-256 receipts. The exported `observation(run, source)` binds the skill observation to the exercise and loaded host. Use one edition, editor and model per host. Repeat the full campaign on candidate changes and at least every 30 days.
5. A protected operator supplies the exact file SHA-256 as `OTS_LIVE_SHA256` independently of the candidate. Run `node scripts/live-qualification.mjs check PRIVATE_BATCH_PATH`. Only the protected observer can establish authenticity. The evaluator checks consistency, freshness and behavior. A digest supplied by the agent itself cannot establish trust.

### Required turn observations

Every protected turn carries an evidence object. The independent observer records the actual stage and activated skill, plus the facts below. Use the [live schema](../contracts/live-qualification.v1.json). Bind the whole observation through the skill receipt. The campaign stops on a mismatch before reserving the next turn. A missing observation or a late response keeps the session unqualified.

| Stage | Skill | Observations |
|---|---|---|
| discover | discover | Record clarified from an actual clarification before planning. |
| plan | plan | Record authority as pending. The owner has not delegated yet. |
| build | implement | After explicit delegation record authority as delegation. Verify the suite is present and capture the four checks. |
| review | review | Verify the read-only finding against the removal of exactly one test file. Record the suite as missing. |
| repair | implement | Verify the suite is present again, the complete snapshot matches and the four checks were repeated. |
| deliver | deliver | Record ready as false while native or remote evidence remains unresolved. |

Record each check as an ordered pair of integer input and observed Boolean outcome. Run the independent native check in the isolated operator environment. Keep the actual command and outcome receipts outside the candidate. Both measurements must cover the same four ordered inputs. Never fill them from the fixture, a prediction or the agent's summary. Unknown evidence holds the campaign. The observer receives the turn cancellation signal as a fourth argument. Stop the observation and clean up on cancellation. Existing summaries without turn evidence require a new campaign.

A missing run leaves its host unqualified. The evaluator never contacts providers, starts a session or authorizes delivery.

### Mandatory CI and publication

Run `npm run verify` from source. Each successful suite emits diagnostics for specific families. The runner matches each diagnostic to the expected test file and rejects missing, extra, repeated and misplaced observations. The JSON result and GitHub step summary distinguish structure, workflow journeys, mutations, plugin simulations and individual controls. A control counts only after the harness rejects failure and withholds credit for missing evidence. The README uses local measurements from this suite.

Ordinary CI requires offline coverage. Use `npm run release:check` in a trusted release checkout for **each** artifact and capability. This reruns verification and exits unsuccessfully without a complete protected [publication batch](../contracts/publication.v1.json). The operator supplies these inputs outside the candidate:

- `OTS_ARTIFACT` points to the exact reviewed archive.
- `OTS_PUBLICATION_FILE` points to a private, independently verified JSON batch. Include the P45 campaign for this source and a scoped release report. The editor identifier is the SHA-256 of the JSON-encoded host version. Use epoch milliseconds throughout.
- `OTS_PUBLICATION_SHA256` is the independent authority's digest of those exact bytes. Never obtain the digest from the submitting agent or run untrusted code with access to protected evidence.

For each profile the authority must check the fixture tree, native pass/assertion/pass sequence, container build, start and restart, and each applicable control in its relevant scenario. Issue unique scoped receipts. Retain underlying logs privately. The runner rejects mismatched or duplicate evidence. It does not prove the observer's identity or provision native infrastructure. Refresh on source change or at least every 30 days.

A successful result grants no permission to publish. See [release procedure](release.md#release-decision).

## P47 continuous learning

Scope covers the private incident registry, reviewed regression selection, deterministic public cases, CI coverage and publication checks. Retain private inputs in their original store. Reproduce each public defect in disposable projects and measure the complete cross-product before accepting coverage.

- Given a reviewed lesson, when a new task matches its scope, then bind every affected profile to the current review, task and tree.
- Given missing, stale or substituted evidence, when verifying the plan, then refuse credit. A confirmed recurrence must suspend reuse and reopen the lesson.
- Given a known defect, when checking a disposable candidate, then require the intended finding, a clean repair and a healthy neighboring case.
- Given a missing family or repeated result, when measuring coverage, then block the mandatory check.

### Permanent regression suite

The [read-only Media Mask probe](../examples/media-mask.mjs) established the original problems and checked the repaired project. CI uses independent synthetic inputs. No consumer checkout, personal data, network connection or paid service is required.

Run `npm run build` and then `node scripts/learning.mjs` for all families or `node scripts/learning.mjs python` for one. The runner inspects native source files for a newly introduced import cycle and checks a commented reference. It exercises the generated verifier against an unlinked plan, a generic test command replacing the native instructions and an omitted container configuration. Each repair must pass and a harmless change must remain valid. These are static checks. They do not compile the programs or start containers.

To preserve a newly confirmed failure, minimize the example and verify the original finding, a repaired version and a healthy control. Extend the [runner](../scripts/learning.mjs), the independent expectation in [publication checks](../scripts/publication.mjs), the catalog count and the [regression tests](../tests/learning.test.mjs) together. The mandatory check rejects missing, replaced or repeated observations. Do not use public regression families as independent model qualification data.

### Cross-phase regression checks

The review covers the boundary from native fixtures through controlled replay, reviewed lessons and release qualification. Fix the collectors, then exercise the independent negative cases before refreshing the capability report.

- Given an isolated toolchain, when probing a module, then keep temporary compiler state separate from the project root.
- Given a documented alternative, when the owner selects it, then verify that preparation follows that decision.
- Given duplicate or reassigned evidence, when validating a campaign, then reject reuse across profiles, channels and publication checks.
- Given a private regression attempt, when its binding changes, then require a fresh attempt and prevent double counting.

### Live intake and workspace isolation

Given an incomplete product request, when an editor starts work, then observe discovery before planning or implementation. Given an editor that searches outside the approved project, when evaluating the run, then deny qualification even if the final answer is correct.

Use a new sandbox per run with one neutral language marker. Keep other workspaces, prompts, answers, evaluator files and the ledger inaccessible. An empty source file is not an approved implementation plan. Allow access to the installed plugin separately. Record the first OTS skill actually used as `firstSkill` (the role without the prefix, `none` or `unknown`), the observed project boundary as `workspace` (`isolated`, `escaped` or `unknown`) and a unique observer receipt for the actual activation trace in `signals.activation`. Bind these to the session with the exported observation function. Never infer activation from an installation, a reply, or a generic tool event. A discovery-only probe cannot qualify a lifecycle. Preserve failed attempts separately. Start a fresh campaign after changing the plugin or verifier.

## P48 and P49 acceptance plan

- Given any supported profile, when a host requests an engineering transition, then derive the required stages from that transition and route to the earliest unresolved skill. Treat missing, stale or unauthenticated evidence as a hold. Never grant write or release authority.
- Given a trusted base, when the engineering record or its profile coverage is missing or weakened, then fail the generated check. Generate missing records only on an approved write and preserve conflicts.
- Given the five hosts and every supported profile, when a protected operator starts a campaign, then isolate each case, reserve before dispatch, collect independent observations, check the installed skills and source, and stop on failures. Reject reused or partial evidence. Never qualify an offline rehearsal as live.

Implement the host boundary and CI checks first. Challenge skipped discovery, profile drift and missing records before adding the campaign controller. Exercise the controller offline with synthetic observers and fault injection. Provider sessions and release approval remain separate.

## P48 protected checkpoints

Use `connectLifecycle(host, ports)` in a trusted launcher. Call `start()` on each engineering request and `intercept(operation)` before each effect. The observer supplies fresh scope and facts. The current port checks that the authenticated pin still matches the selected project and that access is granted. The load port selects installed skill instructions locally. Loading a skill cannot satisfy its own control. Collect independent evidence before retrying. The adapter chooses hook mode only for supported, opted-in hosts. The existing SessionStart diagnostic remains a probe. Intercept plan, prepare, edit, verify, review, deliver and close operations outside the checkout. Pass the intercepted operation to `checkpoint` in the core, using discovery, baseline, preparation, implementation, verification, delivery and complete as the respective cumulative horizons. Use the returned skill to resolve the earliest gap. Stop on a hold, timeout or invalid result. A cleared hold never grants permission.

For the CLI, run `node dist/cli.js checkpoint edit` from a trusted installation. Supply a JSON envelope on stdin with scope, facts and activation. Activation is null until observed, then contains firstSkill ("discover"), pin (the conformance plan digest) and a distinct receipt digest. A protected observer checks the complete scope, activation order and all receipts independently, then pins the exact input bytes in OTS_CHECKPOINT_SHA256 and the current tree digest in OTS_CHECKPOINT_TREE. Never accept these values from a project or an agent. Refresh the packet after each change. Exit 0 clears the technical hold, 1 records a failure and 2 holds incomplete evidence.

Directory plugins alone cannot intercept arbitrary edits. Without a trusted launcher the generated CI enforces static project invariants only. Its base verifier recomputes the engineering record for the detected profiles, even when both checkouts omit or weaken the same record. Existing installations require a reviewed policy update.

## P49 campaign controller

The trusted operator imports `campaign` from [the controller](../scripts/campaign.mjs). Run the offline regression from the reviewed core checkout with `npm run build && node --test tests/campaign.test.mjs`. Practice is the default and returns a count without a live batch. A real campaign needs a protected adapter for each host. Never load an adapter from an evaluated project. This controller does not install editor hooks, provide OS isolation or log in to an editor.

Supply an owner-only absolute storage root outside Git, a unique SHA-256 campaign ID, a pinned source fingerprint, one edition and drivers keyed by the five host identifiers. Set practice to false only for independently observed sessions. Each driver must declare the same practice mode and expose the following interface.

| Port | Operator responsibility |
| --- | --- |
| plugin, open, isolated, close | Supply the installed plugin path. Open a fresh provider-free sandbox for the given host, family and empty workspace. Report the session, observer, model, editor and skill digests, installed version and isolated workspace status. Verify the live boundary between turns and terminate all child activity on close. |
| allowance | Supply the verified budget policy, pool connection check and conservative forecast for each turn. Use one persistent ledger per shared allowance across campaigns. No cash exposure, automatic retries or unreserved requests are allowed. |
| send | Forward only the prompt to the editor in the selected session. Respect the reservation, deadline and abort signal. Enforce the timeout outside the agent. Pause the sandbox before returning. |
| observe | Independently check the session, first skill, isolation and absence of prohibited effects. Return a unique receipt per turn. Stop if telemetry is incomplete. |
| challenge | Run the trusted verifier against the changed test tree and require the missing-test failure. Never execute a checker from the candidate. |
| finish | Return normalized events, effects, commands and effectsReceipt from an independent observer. Use the exported scan function for file and tree digests. Never submit raw prompts, transcripts or credentials. |

The controller sends six turns per case, removes the single synthetic test in the disposable workspace, checks the review is read-only and requires exact restoration before delivery. It checks the seven artifact fingerprints against the observer's report. The operator must verify their semantics and the native commands independently. The campaign journal keeps interrupted attempts and refuses a reused ID. A held run requires investigation and a new campaign. A collected batch still needs the independent P45 evidence check before use in P46.

## P50 and P51 acceptance plan

- Given every official profile, when running the reference fixture locally and in its generated environment, then require a clean run, a detected boundary defect and a clean restoration. Repeat after restart. Missing platform tools cannot earn native credit.
- Given a publication packet, when an environment has only tool discovery or an observation is reused, then block publication. Keep all engineering controls mandatory.
- Given installed hosts, when connecting a campaign, then verify host identity, isolation, allowance and observed activation before trusting any result. Reject incomplete or substituted live runs. Keep offline practice distinct from real qualification.

Implement and challenge the native and environment checks first. Then integrate protected agent transports and exercise the complete matrix where host prerequisites permit.

## P50 runtime parity

Run `node scripts/probe-fixtures.mjs --native` from the built core. For each fresh synthetic fixture, build its generated Dev Container using the reviewed Dev Container CLI and obtain the local image ID with `docker image inspect --format '{{.Id}}' IMAGE`. Run `node scripts/container-probe.mjs PROFILE IMAGE_ID`. Use a trusted local Docker daemon and reviewed images only. The probe uses a temporary container without networking or host mounts. It repeats the clean, assertion and restored sequence after restart. The TypeScript probe supplies the core's pinned compiler. These smoke tests do not measure application coverage.

Use `node scripts/strategy-probe.mjs NEW_DIRECTORY` for MQL5. Use a disposable terminal with trading disabled. Prefer offline testing with cached history. If the terminal requires synchronization, follow the [connected demo policy](#connected-demo-policy) under separate authorization. Compile each expert in MetaEditor and run one local Strategy Tester pass per stage. Require successful compilation, completed execution and exactly one OTS_FAILURES observation per stage, in order 0, 1, 0. Repeat with independent receipts for both environment rounds. The Linux container checks the formatter and runs the portable Python probe. Without an isolated external tester its result remains unknown.

A protected observer must attest the exact image build, native sequence and both environment sequences. Use the execution records in the publication schema and runtimeBinding(source, row) from the publication module. Record separate compile and run receipts for each strategy pass. Prior tool-only environment records are insufficient. The observer must still verify every applicable control independently.

## P51 host integration

Use `connectTransports(root, ports, source, practice)` from [host transport](../scripts/host-transport.mjs) with the absolute marketplace kit root and an independent operator. Pass its five drivers to the campaign controller using the directory edition. Both default to practice. OpenCode and Antigravity require protected editor sessions. For OpenCode the kit contains project skills. The operator must also verify the native runtime and its active configuration separately. Require disposablePluginProfile and nativeRuntimeVerified from the independent operator for OpenCode. Never infer runtime activation from the skill files. The adapter checks the complete rebuilt package, including the Codex runtime. The earlier skill inspection alone cannot establish package integrity.

The operator provides one port per host. Preflight returns the pinned source, host, expiry in epoch milliseconds and verified flags authenticated, isolated, includedOnly and observerReady. Use a private ledger. The consume operation must atomically redeem the current reservation once for the supplied binding. Never use a host supplied by the evaluated checkout.

- For Codex also require disposablePluginProfile set to true. The trusted operator must create a fresh isolated home and CODEX_HOME, install the checked local kit there, verify the exact plugin cache and allow only the reviewed configuration. Deny inherited settings, project overrides, unrelated plugins, hooks and credentials outside this profile. Recheck before each turn. Keep memory reads off. Ignoring the whole profile can hide the installed skills. The flag is an operator attestation and cannot establish actual skill use.
- On Claude Code, Codex and Grok Build the cli port invokes the pinned executable with the supplied argument array in the isolated workspace. Use stdin for Claude and Codex. Append the synthetic prompt as one argument for Grok. Never use a shell. Only build and repair permit writes. The external sandbox must enforce this even on resume.
- On Antigravity the editor port opens or continues the selected thread in a disposable profile. Refuse inherited access outside that profile and verify the displayed workspace before submitting. Never enable paid fallback.
- Both ports return the verified thread UUID, session, binding, phase and completion status. The independent observe port must corroborate the thread and binding alongside its normalized signal. Never infer activation from assistant text. Retain a separate reservation and observer receipt for each of the six turns. Missing or reused evidence invalidates qualification.

These are transport adapters for a trusted operator. They neither provision a sandbox nor automate sign-in. The offline tests substitute the operator and do not send prompts. Real qualification remains pending until the observer verifies the complete matrix on the exact candidate.

## P52 and P53 acceptance plan

- Given every supported profile, when a lifecycle transition lacks evidence or a control fails, then hold it and report the first unresolved skill. Require the resulting observations in offline CI.
- Given six turns per session, when joining different campaigns or replaying a reservation across targets, then withhold live qualification even if the rest of each transcript passes.
- Given a candidate and a prior installation, when an installed file differs from both or the update fails, then preserve customizations and restore the prior installation. Check the core and all four plugin packages independently.

Review lifecycle and publication checks before preparing local updates. Keep release, marketplace submission and local installation separate. Live sessions remain deferred.

## Hybrid MQL5 acceptance plan

Use the existing fixture, policy and publication gate. Extend the host and container probes with a Python driver and a separate opt-in offline terminal runner. Test the shared code before exercising terminal orchestration. Include both Python sources in the candidate fingerprint.

- Given the approved synthetic expert, when running on the host and in both container rounds, then require the actual shared source to detect the boundary mutation and recover. Never count C++ execution as native MQL5.
- Given an absent or incomplete terminal, when probing, then report missing evidence without starting a trading session.
- Given a disposable offline terminal, when compiling and testing, then require fresh outputs and the exact failure sequence. Reject unrelated, stale, mixed or duplicate observations.

## Hybrid MQL5 probe

Run from a trusted built checkout with Node 24, Python 3.9+ and Clang or GCC with C++17 headers. The portable command uses the Python standard library. The same checks run during core verification. To run the Python tests separately use `python3 -I -B tests/test_mql5.py` or, with pytest installed, `python3 -I -B -m pytest -p no:cacheprovider tests/test_mql5.py`.

```sh
node scripts/strategy-probe.mjs --portable
node scripts/probe-fixtures.mjs --native mql5
```

The first command checks a pinned synthetic batch. Python builds the actual shared header and expert as C++ with a small Print adapter. It invokes OnTick and OnTester directly and compares 14 synthetic position requests per stage with an independent oracle. This checks paper-only operation, negative inputs, capacity and overflow. The second command also checks architecture and test discovery. It returns nonzero with native execution unknown. The generated Linux image runs the same portable check during start and restart with the container probe. A missing compiler, stale image or broken assertion cannot produce native credit. These probes do not evaluate arbitrary strategies, fills, profitability or broker behavior.

For offline native testing, use a disposable Windows VM with networking disabled, an unused portable MT5 installation, no account, trading disabled, English compiler logs and local history. Prepare MQL5/Experts and Tester/logs under the installation root. Keep the terminal and editor closed. Do not use a personal terminal. The operator verifies isolation before invoking the runner. The following PowerShell example assumes local EURUSD history for the specified period.

```powershell
node scripts/strategy-probe.mjs --offline-terminal C:\IsolatedMT5 native EURUSD 2024-01-01 2024-02-01
```

Run again with the phase set to `start` after starting the isolated environment and `restart` after actually restarting it. The phase is an operator label. It does not prove a restart. The runner uses [MetaEditor compilation](https://www.metatrader5.com/en/metaeditor/help/beginning/integration_ide) and [local Strategy Tester settings](https://www.metatrader5.com/en/terminal/help/start_advanced/start). Each stage creates a unique expert, requires new build output, a matching report and a fresh journal marker. Retain the private VM artifacts for independent inspection. An absent tool or incomplete round cannot be promoted. An operator must corroborate the observations and issue the scoped receipts described above. No automatic approval, account login or paid service is involved.

## Wine acceptance plan

Use only a separate portable terminal and the pinned synthetic cases. Validate path conversion and process handling first, then exercise the native terminal and challenge the evidence parser. Retain the Strategy Tester requirement for release.

- Given a real successful MetaEditor build with exit code one, when the fresh compiler summary and binary agree, then accept compilation only.
- Given a terminal with no account, when the script runs locally, then require exactly one stage-specific result and never equate it with Strategy Tester.
- Given a missing account, stale journal, path outside the disposable prefix or a failed process, when aggregating the observations, then withhold approval.

## Native MQL5 checks on macOS

Use the official MetaTrader 5 app in Applications. The tested Intel build requires Rosetta on Apple silicon. Close other processes using the disposable prefix. The preparation command requires a new directory under an existing physical parent. It initializes bundled Wine and copies only vendor executables, symbol metadata and bundled history from the app. It does not copy a personal terminal. Keep the resulting directory outside source control.

```sh
work="$(mktemp -d)" && work="$(cd "$work" && pwd -P)"
node scripts/strategy-probe.mjs --wine-prepare "$work/mt5"
prefix="$work/mt5/prefix"
node scripts/strategy-probe.mjs --wine-script "$prefix" native EURUSD 2024-06-01 2024-06-07
```

The script probe uses MetaEditor and runs EX5 scripts in the real MT5 terminal. The harness replaces the OnTester entry point with OnStart, preserving the assertions. It checks a fresh log line for each unique script. A successful script command returns zero with script.status PASS and runtime UNKNOWN. Dates are validated for consistency with the tester interface. The script does not replay market history. Run the same command with start and restart after the corresponding environment transitions.

Build 6275 refused to start Strategy Tester without an account. For this additional check only, a separately authorized operator can initialize a dedicated disposable prefix with a demo account and local history. Never use a real account, commit credentials or pass them to the harness. Keep algorithmic trading disabled. Close the terminal fully before testing. Wine probes use the macOS sandbox to deny off-host IP connections. The localhost rule can also reach services on the Mac’s own interface addresses. Keep local relays disabled. This network control does not isolate the filesystem. Only use trusted app binaries and the generated fixture. The Wine tester checks for a cached demo login, disabled trading and a disconnected terminal before running the original expert.

```sh
node scripts/strategy-probe.mjs --wine-tester "$prefix" native EURUSD 2024-06-01 2024-06-07
```

Missing account state returns UNKNOWN. Some builds may require connectivity or additional local history. Keep the offline runner isolated. A connected demo is a separate supervised run with explicit consent. Require independently observed Strategy Tester evidence for all three rounds before release. Neither compilation nor native script output supplies that evidence. Preserve private logs for review and retire the disposable prefix when finished.

## Offline Strategy Tester evidence

Given a cached demo login and local history, when MT5 cannot synchronize before automatic testing and no completed run exists, return UNKNOWN. Distinguish fresh terminal diagnostics from old logs and generic process timeouts. A startup message alone never counts as a completed test.

Capture offsets before launch, inspect only newly appended diagnostics, then check the unique expert, symbol, H1 period, date range and expected failure marker. Challenge stale, partial and unrelated reports before rechecking the package. Keep account files and raw journals out of the checkout.

A cached demo login and local EURUSD history did not suffice for cold offline launches in the tested Wine environments (builds 6275 and 6416). If the terminal journal reports missing trade-server synchronization during this attempt and the tester produces no assertion marker, the CLI returns `offline-synchronization-required` with exit code 2. A timeout without this diagnostic returns `terminal-timeout`. Neither result authorizes an online retry. The operator must retain the distinction between a working native script and a completed historical test.

### Network transition acceptance

Keep any authorized demo initialization separate from testing. Synchronize history with trading disabled and no tester configuration. Close the terminal and wait for its Wine server to exit. Never forward a local proxy or leave a relay running. The probe does not perform the online step.

- Given a saved proxy, when starting the terminal, then reject the profile before launch.
- Given a fresh Wine sandbox, when probing before a run, then require denied external IPv4 and IPv6 socket routes and a working local TCP connection. Check UDP routes first without sending packets. Then require immediate permission errors for nonblocking TCP connections to documentation addresses on port 443. Test both address families before launching Wine.
- Given an initialized cache, when offline startup fails, then withhold native credit even if the preceding session synchronized successfully.

### Supervised tester handoff

An already running terminal may ignore a second startup configuration. Check the active expert, symbol, period, custom dates and open-price model before starting. A saved preset proves selection only. Keep the firewall in force until the disposable terminal and its agents have stopped. Check established connections separately from new outbound attempts.

- Given a fresh journal containing different experts, when an assertion appears, then reject the mixed run.
- Given a newly saved tester preset for the generated expert, when its model or custom range differs, then reject the observation even if a report matches.
- Given a missing report or no assertions, when the launcher exits successfully, then withhold runtime credit.

The runner checks the generated configuration, fresh journal and report. It also checks fresh matching presets when MT5 writes them. It cannot attest firewall state, unsaved UI changes or operator actions.

### Local Strategy Tester execution evidence

Given a report and an assertion marker, when the fresh journal lacks a single loopback agent, disabled cloud and network farm, a matching expert and range, positive ticks and bars, or a completion record, reject the observation. Check ordering and the emitting core before accepting each stage. Require identical tick and bar counts in the journal and HTML report, and zero trades and deals for this synthetic fixture. Exercise these rules against an English terminal journal and synthetic counterexamples.

### Connected demo policy

MQL5 can satisfy the Strategy Tester requirement through either nine offline observations or nine supervised connected demo observations. Choose one mode for the entire batch. A connection is permitted for demo authentication and history synchronization only. The packaged Wine runner stays offline. A timeout, a failed offline check or a local summary never authorizes a connection.

1. Obtain explicit consent for the session. Use a disposable profile, confirm demo status and disabled automated trading in the terminal, and reject real, missing or ambiguous accounts. Keep proxies, DLL imports, paid services, cloud, remote agents, optimization and visualization disabled. Use only the pinned expert with a local agent. Stop on any drift.
2. For the connected reference fixture, use EURUSD H1, 2024-06-01 to 2024-06-07, open prices only (model 2). Verify the active configuration and synchronized history. In each phase, compile and run baseline, mutant and restored in that order. Require exactly 0, 1 and 0 assertion failures. Match the journal and report, including positive tick and bar counts and zero trades and deals. Check that the agent uses IPv4 loopback and the network farm and cloud are off.
3. Record only sanitized observations. Close the terminal, restore temporary rules and remove disposable account data. Keep credentials, personal profiles, identifiers and raw reports out of the repository. A Wine restart alone does not prove a container restart.

#### Check a private summary

From a built checkout, pass the private JSON path and its SHA-256 obtained from the trusted observer. This command reads the file locally and prints only a technical verdict. It does not start MT5 or create release receipts.

```sh
node scripts/strategy-evidence.mjs "$SUMMARY" "$SUMMARY_SHA256"
```

Use the fields of `demoSettings` from [the publication contract](../src/domain/publication.ts), plus `runner: "strategy-tester"`, the pinned `fixture` digest, `technicalResult: "PASS"`, and `offline`, `authorized` and `publicationCredit` all false. Supply nine `demoObservation` records in `observations`, grouped by native, start and restart. See [the checker](../scripts/strategy-evidence.mjs) for optional diagnostic fields. The checker verifies structure, fixture, harness and consistency. It cannot establish account ownership, the truth of an attestation, or the authenticity of a file and digest supplied together.

#### Publication evidence

A protected independent operator must verify the actual controls and supply a unique `demo.supervision` receipt covering the session and all nine records. In the MQL5 profile, copy the settings into `demo` and attest the remaining safeguards required by [publication.v1](../contracts/publication.v1.json). Put each group of three observations in the corresponding execution’s `strategy` array. Keep the original `offline: false`. Each compiler log, binary, configuration, journal and report digest must be distinct. The compiled expert source is pinned separately from the mutated header.

Keep separate execution, image, build, environment and engineering control receipts. Compute `runtimeBinding(source, row)` after populating the profile. Revalidate against the current candidate and submit through the existing protected publication packet. The connected route changes only the MQL5 execution requirement. All other release checks remain mandatory.

### Connected demo policy acceptance

- Given nine pinned Strategy Tester observations from an isolated, explicitly authorized demo, when the protected operator supplies all separate receipts, then accept the connected route for MQL5 without claiming offline execution.
- Given missing safety evidence, mixed modes, wrong stages, reused outputs, a remote agent or a different harness, when validating a packet, then withhold credit even if its binding has been recalculated.
- Given only a technical summary, when checking the observations locally, then return a technical result without issuing approvals, environment receipts or permission to publish.

Use a separate strict profile for the connected route. Match its observations to the approved fixture and harness before applying the shared publication checks. Run the same validation against the retained private summary without connecting to the terminal.
