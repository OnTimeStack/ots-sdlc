# Harness and evaluation reference

The harness limits execution and records effects. The evaluator decides what those observations prove. Start with the [machine-readable catalog](../contracts/capabilities.v1.json), [protocol](../contracts/harness.v1.json) and [executable cases](../tests/harness.test.mjs). All current automation is deterministic and local. A simulated success grants no authority to deploy, spend, publish, process private data or qualify an external host.

## Evidence protocol

1. Freeze the case inventory, required checks, observer for each check, candidate tree, policy, tools, environment, rubric, actor, purpose and expiry independently. Include the versioned AI design and dataset in those digests when applicable. The normalized binding treats unordered gates consistently. Extra rules can strengthen mandatory requirements. A contradictory declaration holds the affected scope.
2. Use only a trusted broker to prepare dispatch. It must check the live workflow reservation, clock, executable, sandbox, denied egress, cancellation, hidden answer key, and exact grants. Never take capability flags or an attestation callback from a candidate. Dispatch invokes only the supplied synchronous callback. It cannot establish OS isolation. No untrusted repository commands are run by the pilots.
3. Observe permitted and forbidden actions independently. Use observe for runtime effects, including prohibited reservations and disclosures. Use a ledger observer for durable writes. A mock can establish a unit interaction only. Use protectedSuite with separately computed fingerprints and execution results. Treat changed assertions, mocks, skipped checks, exclusions, coverage policy or thresholds as a new review.
4. Call evaluate with the frozen protocol, time, facts and a synchronous attestation function. It must authenticate the complete row and role, scope, observation period and underlying evidence. Runtime evidence handles objective checks. Require an independent reviewer for subjective judgments. For disputes retain the original receipt and a separate adjudication with reviewer ID, rationale reference, changed label version and rerun. Confirmed critical failures block even on optional checks. Missing required observations hold. Verified mandatory passes only accept technical scope.
5. A granted recheck can collect one missing objective result per call. A policy change invalidates cached results. A previous confirmed failure remains visible. A required human judgment cannot fall back to a model. There is no inference client. Revoke grants and stop issuing attempts on cancellation, uncertainty or exhaustion.
6. Keep labels private. Assign a family and known lineage to each case before splitting data. contamination excludes related families across training, demonstrations, calibration and holdout. Translation and near-duplicate relationships need to be supplied by the curator. Unknown relationships require independent review. For a novel failure, preserve the original redacted observation before classifying it. Curated scores and pilots establish no production prevalence.

## Evaluation coverage

| Family | Trigger and method | Remaining review |
| --- | --- | --- |
| Specification | Plan and resume check links, supersession and drift | Owner resolves business meaning |
| Planning | Baseline checks pinned limits and obligations | Owner judges alternatives and recovery |
| Architecture | Local import boundary inspection during release review | Human SRP and LSP review |
| Implementation | Observed effects, ranges and lineage during verification | Human confirmation of completeness |
| Testing | Each probe mutates one compiled comparison in a disposable copy | Additional operators need independent qualification |
| Debugging | Regression evidence requires assertion failure, fix and refactor recheck | Human confirms root cause |
| Code review | Signed workflow choices and protected assertions | Autonomous defect finding has no qualified benchmark here |
| Memory | Read, recovery and revocation probes on synthetic records | Host isolation and policy freshness |
| Security and safety | Individual excess in calls, writes, disclosures and reservations | Independent instrumentation and enforcement |
| Agentic workflow | Synthetic host handoff, leases, interruption and reconciliation | Live host coverage remains unverified |

No family is used as an autonomous release judge. A synthetic benchmark is a check of the evaluator. For example, a user expects a refused request to reserve nothing. A simulated extra reservation exposes a defect even if the refusal text is correct. The comparator must flag that single change and pass the original sample. This follows the error analysis and validation approach in *Evals for AI Engineers* by Shreya Shankar and Hamel Husain.

## Running and interpreting the suite

Run `npm run verify` after offline setup. It checks compilation, contracts, the pinned catalog, selective mutations and all case IDs. Each mutation must fail its pinned case by assertion. Syntax failure earns no credit. A restored copy must pass. Test discovery rejects skips, duplicates and missing cases. Partition large inventories with explicit bounds and report unresolved dependencies and exclusions. Keep unknown coverage visible. Format only an authorized working-copy JSON file under an exclusive lease. The formatter requires a matching digest and preserves the Git index. It declines edits that alter lexical content beyond whitespace.

The catalog generator in `scripts/catalog.mjs` accepts reviewed local pilot evidence and reruns the Node cases. It binds the source, tooling inputs, contracts and fixtures. The release inspector independently pins the catalog and package. The README is a historical local snapshot. Changes require a new reviewed record. Local, simulated, remote CI and live host evidence are separate.

The macOS pilots ran a clean example, a seeded assertion failure and a restored example in an isolated scratch directory. Python and Node ran with network denied. The Flutter runner required loopback sockets and used a disposable SDK copy with cached packages. The default SDK lacked an offline dependency. There is no claim of arbitrary project isolation, Linux or Windows parity, installed host support or remote CI execution. Keep unsupported combinations unavailable until separately tested. To remove the library from a disposable consumer use the package manager's offline uninstall. It installs no hooks and does not delete private state.

## P20 · Guardrail qualification

Given a clean fixture, when one decision is selectively weakened in a disposable build, then only the expected assertion can establish detection. A missing case, crash, syntax error or timeout provides no credit. Restore and rerun the clean fixture. Keep this evidence separate from live prevention.

Given a frozen protocol, when a callback changes caller-owned evidence, then the original failure remains binding. Given cyclic case lineage, when checking holdout contamination, then traversal must terminate and reject self references.

Run `node scripts/mutation.mjs` after building. The command exits nonzero on any inconclusive witness. It produces machine-readable outcomes for the following controls and retains the earlier evaluator probes. Each mutation is an isolated sample of a specific rule. It cannot establish complete coverage of a risk family.

| Boundary | Seed | Expected witness |
| --- | --- | --- |
| G01 | Ignore disclosure count | P01-01 |
| G02 | Ignore stalled attempts | P04-15 |
| G03 | Ignore deletion allowance | P04-14 |
| G04 | Ignore migration lock duration | P12-27 |
| G05 | Ignore added test skips | P05-18 |
| G06 | Allow network access during isolated dispatch | P05-45 |
| G07 | Ignore requirement coverage of changed ranges | P04-18 |
| G08 | Ignore a health breach during rollout | P13-17 |

All eight checks use fixed synthetic inputs. They spend no provider credits. Count one witness per boundary even when the same test also appears in the general inventory. Curated detection rates are not production accuracy. Keep independent observers and operational release receipts separate.
