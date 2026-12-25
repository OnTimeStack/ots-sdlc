<img src="docs/mark.svg" width="78" height="78" alt="OTS SDLC delivery cycle">

# OTS SDLC

Take a product idea from discovery to a testable release decision. Size the scope, connect requirements to tests, and challenge a change against what actually happened.

**Public beta 0.2.0-rc.8** · [MIT](LICENSE) · [Stack](#stack-and-engineering-coverage) · [Harnesses and evals](#harnesses-and-evals) · [Plugins](#plugins-and-local-automation) · [Privacy](PRIVACY.md)

Try a [community room booking](docs/start.md) without an account or a model. The local core runs offline after setup. It does not install hooks or publish changes. Agent clients and CI runners may incur charges. No marketplace listing or production enforcement has been verified.

| Your task | Start here | What you get |
| --- | --- | --- |
| Product engineering | [Discovery](docs/discovery.md) and [sizing](docs/commerce.md) | A measurable outcome, UI catalog guidance, scope in function points and a proposal draft |
| Software engineering | [Workflow](docs/workflow.md) and [review](docs/review.md) | Linked acceptance criteria, tests, adversarial findings and recovery checks |
| AI evaluation | [Harnesses](docs/harness.md) and [quality](docs/quality.md) | Deterministic checks for tool effects, retrieval, calibration and regressions |
| Adopt in a team | [Agent setup](docs/host.md) and [CI](docs/ci.md) | Five shared skills, optional read-only MCP and signed change verification |

## Choose where to work

No workspace registration is required. Mention a skill such as `ots-plan` or use the editor's skill picker. In Claude Code, try `/ots-sdlc:ots-plan Give acceptance tests for two people booking the same room.` For guidance, the request alone is enough. For code changes, select the project in the host and specify the allowed scope. [Optional project selection](docs/host.md#choose-a-project) stays local to the user.

## Generate a Dev Container for your project

From the consumer root, run `ots-sdlc devcontainer` with a trusted installation to preview the detected stack. Review the versions and warnings. Run `ots-sdlc devcontainer --write` to create one new `.devcontainer.json`. Existing configurations are protected. Supports Node.js/TypeScript, Python, Go, Rust, Java and .NET, including mixed projects. [Detection, limits and examples](docs/dev-container.md#consumer-projects).

## Run locally

Optional [Dev Container](docs/dev-container.md) for contributors. Open the checkout with **Dev Containers: Reopen in Container** to install and build in Linux. Docker is optional for the native workflow below.

Use Git, Node 24.21.0 and npm 11.19.0 in a clean source checkout. For an installed package, skip the build and run the tour from its directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node scripts/tour.mjs
```

The [tour](docs/start.md) measures a booking scope and checks a denied action. A clean refusal passes. A hidden reservation fails. An old observation leaves the decision open. The tour changes no input files. With a populated cache add `--offline` to the installation command.

Run the individual check and the full local verification after setup.

```sh
node dist/cli.js check < examples/refusal.json
npm run verify
```

Exit 0 means a match, 1 a failure and 2 invalid or insufficient evidence. The [check input](contracts/evaluation.v1.json) accepts one JSON object up to 16,384 UTF-8 bytes. Use unique keys and unsigned decimal integers without fractions or exponents. A trusted caller must supply independent observations. Run `npm audit --include=dev --audit-level=low --ignore-scripts` separately when connected to refresh advisories.

[Remove or roll back](docs/start.md#remove-or-roll-back) · [Troubleshooting](docs/start.md#troubleshooting) · [Distribution and roadmap](docs/distribution.md)

## Where the ideas show up

A customer needs to change a reservation without losing the current slot. The [walkthrough](docs/inspirations.md) connects each decision to a test or a planned capability.

| Inspiration | What the team does | Status |
| --- | --- | --- |
| [ECC](https://github.com/affaan-m/ECC) · early influence | Ask a reviewer to challenge a cancellation without editing the booking. | Shared roles |
| [AWS AI-DLC](https://awslabs.github.io/aidlc-workflows/guide/workflow-profiles/) · comparison | Treat a payment change more carefully than a label change. | Local profiles |
| [Evals for AI Engineers](docs/inspirations.md#evals-for-ai-engineers) by Shreya Shankar and Hamel Husain | Analyze false confirmations, measure failed writes and improve the failing step. | Local controls |
| [Evaluation FAQ](https://hamel.dev/blog/posts/evals-faq/) | Check that a denied request made no reservation. | Offline evaluator |
| [IFPUG](https://ifpug.org/ifpug-standards/fpa) | Size booking and search before quoting. | Assisted count |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) · later reference | Preserve the double-booking rule when adding a new slot. | Evidence links |
| [GitHub Spec Kit](https://github.com/github/spec-kit) · later reference | Follow the requirement to a conflict test. | Local trace |
| [Superpowers](https://github.com/obra/superpowers) · later reference | Reproduce the bug before reviewing the correction. | Local workflow |

## Stack and engineering coverage

| Family | Guidance | Discovery | Static checks | Native build | Behavior | Gate |
| --- | --- | --- | --- | --- | --- | --- |
| TypeScript and Node | Local | Structured inputs | Core types and contracts | TypeScript 5.9.3 | Local suite | Local exit only |
| Python 3.14.8 and Flutter 3.24.2 | Pilot | Supplied metadata | Unverified | Pilot only | Synthetic assertion | Unverified |
| Web and mobile UI | [Catalog selection](docs/discovery.md) | Supplied stack | Metadata checks | Unverified | Journey evidence only | Unverified |
| AI applications | [Eval protocol](docs/harness.md) | Supplied observations | Schemas | Unverified | Synthetic controls | Local evidence only |
| JVM, .NET, Go, Rust, C and embedded | General review | Manual | Unverified | Unverified | Unverified | Unverified |
| SQL, queues, containers, infrastructure and cloud | Risk review | Manual | Unverified | Unverified | Unverified | Unverified |

## Structure and evidence

- The source tree separates `src/domain`, `src/application`, `src/adapters` and the CLI. The domain evaluates effects, completion and bounded evidence. The application checks optional comparators against an independent rule. Adapters handle input and minimal telemetry.
- The integration harness runs the cases in [the inventory](tests/cases.json) with Node's test runner. Verify also compiles the source and checks generated schemas. Regenerate after a reviewed change with `npm run schemas`.
- Checks cover unauthorized calls, writes, reservations and disclosures, stale inputs, disputed failures and failed comparators. No judge or model is required. Tests use fictional data.
- This is a library and a local CLI. Production spend enforcement, full project audits, automatic price selection and marketplace availability are outside this snapshot. Keep release evidence under independent control.

## Engineering scope

Software engineering coverage includes staged Git changes, requirement traceability, behavioral tests, mutation checks, scoped reviews and recovery. Product engineering coverage includes links between a problem, hypothesis, alternatives, outcome metric, guardrails and observed results. The owner supplies evidence and resolves ambiguous intent. These checks do not establish product impact.

## Optional private memory

A trusted, isolated local host can use `connect` with a separate context directory or private checkout, an independently current policy and a local SQLite index outside Git. The default CLI needs none of them. See `docs/context.md` in the source tree and the [synthetic context](examples/context.json). Access checks cover tenant boundaries, grants, lineage, caps, retention, concurrent promotion and recovery. Exports contain status and kind only. The application embedding this library is responsible for identity, isolation, synchronization and review.

## Workflow and evidence

The [workflow contract](contracts/workflow.v1.json) and `openWorkflow` API support local, versioned plans, review choices, trace queries and interrupted runs. See `docs/workflow.md` and the two simulated hosts in `tests/workflow.test.mjs`. The Git adapter reads staged blobs without installing hooks. The library records reservations for bounded local actions. It never dispatches a tool or signs its own review.

## Adversarial review

The workflow checks a [frozen review snapshot](contracts/review.v1.json) before delivery. The same rules support tasks, diffs, PR pairs, repositories, architecture, journeys and releases. The read-only interface separates defects, hypotheses, inherited findings and design alternatives. A trusted host supplies observations and independent review evidence. A human skip cannot clear a technical block. See `docs/review.md` in the source tree.

## Discovery and proposals

Start with the [fictional discovery example](examples/discovery.json). The library identifies missing scope, suggests a compatible design catalog, and checks rendered journey evidence. It prioritizes existing components. New candidates include Storybook, on-device stories, Widgetbook and native previews. Backend-only work skips UI setup.

Prepare a private, unpriced discovery draft before plan approval. The [scope contract](contracts/discovery.v1.json) separates private notes and approved customer fields. Export editable DOCX and A4 PDF with an approved supplier name, letter mark and color, or choose a neutral layout. See `docs/discovery.md` in the source tree. No estimate, signature or transmission is implied.

### Measurement before price

A function point measures functional size much as a square metre measures area. Booking a slot and searching availability are candidate functions. Optional reminders remain outside the agreed scope until reviewed. The [sizing workflow](docs/commerce.md) shows the measured scope, uncertainty and exclusions first. Only then ask what the team charges per function point and in which currency. Never assume a rate. A changed rate or scope requires a reviewed revision. Use observed team hours per point and available capacity to estimate a delivery range. Without comparable history leave timing open.

| Discovery capability | Availability |
| --- | --- |
| Branded unpriced [DOCX and PDF drafts](docs/discovery.md) | Local library with private approval |
| Function points, editable rates, priced DOCX and PDF | Local with explicit decisions and revision approval |
| Effort and schedule range | Comparable team history required |
| Shared cost reservations and retry limits | Local simulation only |

Run the [booking example](examples/sizing.json) after building the source.

```sh
node dist/cli.js measure < examples/sizing.json
```

The included booking input (3 FP), lookup (3 FP) and logical records (7 FP) total 13 FP. Reminders remain uncounted. What do you charge per point, and in which currency? You may defer, revise or clear the answer. This example contains no rate.

## Product quality

[Quality checks](docs/quality.md) cover mixed SQLite clients, replay and recovery, workload tails, browser journey evidence and AI session diagnostics. The [validation examples](examples/quality.json) exercise grounded claims and field units. Local graders measure first failures, retrieval coverage, over-refusal, model judge disagreement and uncertainty. A holdout is reserved for independent qualification. No live model, human usability or provider quality claim follows from these cases.

## Experiments

Run a bounded synthetic spike or prototype through the [experiment workflow](docs/experiment.md). Freeze the hypothesis, baseline, sample and stop rules. The built-in worker compares integer predictions offline. Stop, redesign, extend within the original time limit or discard owned files. Successful experiments still require a new, independently reviewed production task and clean holdout evidence. No deployment or arbitrary code execution is available.

## Progressive release

[Rehearse a rollout](docs/rollout.md) with shadow checks, canary stages and an independent health monitor. The local workflow remembers pauses and outcomes across restarts. It separates safety stops from product decisions and measures false blocks and sampling uncertainty. It cannot deploy, reverse a release or collect live telemetry.

## Learning from incidents

[Turn a verified incident into a scoped regression](docs/incident.md). The private store groups alerts, preserves changes in impact, checks independent approval and excludes known failures from blind evaluation. Recheck active lessons before the next task.

## Comparing agents and evaluators

[Compare matched tasks](docs/benchmark.md) across versions or with and without assistance. Track first attempts, repeated success, review errors, recovery, prohibited effects and full workflow cost. The rehearsal uses fictional projects and deterministic workers. Live performance and cross-provider rankings remain unverified.

## Deterministic qualification

The [eight guardrail probes](docs/harness.md#p20--guardrail-qualification) deliberately weaken one decision at a time. Each requires a clean pass, the specific failing assertion and a restored pass. Run `node scripts/mutation.mjs` after building. These are local regression witnesses, separate from live release qualification.

## Signed Git changes

The [CI command and GitHub Action](docs/ci.md) share a read-only verifier for signed task pairs, explicit review skips, inventory binding and implementation scope. Keep native tests required. A trusted signer is a prerequisite. Hosted execution is unverified.

## Plugins and local automation

Read [installation and removal](docs/host.md) before use. The manual generator adds read-only local MCP. The directory edition supplies advisory workflows without hooks or MCP. Use the CLI for deterministic checks. Host routing, live handoff and preventive enforcement remain unverified.

The [marketplace builds](docs/distribution.md#build-the-listing-candidates) share five skills across Claude Code, Codex, Antigravity and Grok Build. The first Codex desktop candidate bundles the read-only MCP server. The other marketplace packages supply guidance only. No official distribution is claimed.

The installed [profile generator and diagnostic](docs/host.md#p19--local-plugin-profiles) check the exact catalog. The manual diagnostic runs a synthetic read-only MCP exchange directly with the shared runtime. This does not establish agent behavior or official marketplace availability.

| Skill | Starting point |
| --- | --- |
| ots-discover | Clarify product outcomes, design system reuse and unpriced scope |
| ots-plan | Define evidence, constraints and review choice for this task |
| ots-implement | Reproduce a failure and verify the scoped change |
| ots-review | Challenge a PR, codebase or workflow against explicit invariants |
| ots-deliver | Reconcile checks and separate technical results from release decisions |

A signed skip applies to the selected task only. Independent human task review remains the default. Native checks and artifact decisions still apply.

| Surface | Local evidence | Limits |
| --- | --- | --- |
| Claude Code CLI 2.1.318 | Strict validation, install, list and remove in disposable profiles | No editor or inference trial |
| Codex CLI 0.180.0-alpha.5.1 | RC8 desktop package registration, direct stdio test from the installed cache and removal | No editor or inference trial |
| Antigravity CLI 1.6.4 | Strict ZIP validation, local directory install, five skills, one rule and removal in a disposable profile | No editor or inference trial |
| Grok Build (Cursor plugin format) | Native manifest, catalog schema and five shared skills | No editor installation or model routing verified |

Run `node scripts/compatibility.mjs` from the built source or the installed package to probe both editions without contacting a provider. The [compatibility guide](docs/host.md#p21--compatibility-evidence) explains the scope of the local results. The manual GitHub workflow targets Linux, Windows and macOS. Only macOS arm64 has local runtime evidence here.

## Release and migration

[Qualify an exact package and rehearse rollback](docs/cutover.md). The private registry tracks a simulated switch, keeps the prior installation available and checks each consumer for missing controls. Existing repositories and their hooks remain untouched. A closed rehearsal provides no marketplace or production approval.

## Verification and distribution

A harness isolates work and observes effects. An eval compares the result to a frozen criterion. A gate can stop progress. External action still requires authorization. [Read the methods](docs/harness.md) and [review limits](docs/review.md). Counts below are local test cases, not model trials or estimates of accuracy. A confirmed critical failure blocks progress. Missing evidence withholds qualification.

See [archives, checksums, upgrade and removal](docs/release.md), [contributing](CONTRIBUTING.md), [security reporting](SECURITY.md), [notices](NOTICE.md) and [changes and roadmap](CHANGELOG.md). No distribution channel is public in this rehearsal.

<!-- capability results -->
## Harnesses and evals

The [versioned catalog](contracts/capabilities.v1.json) records 674 passing local cases on macOS with Node 24.21.0. Each check runs without a model. Pilot observations are dated 2026-12-24.

| Runner and tests | Input | Cases | Constraint |
| --- | --- | ---: | --- |
| [Dev Container](tests/dev-container.test.mjs) | Startup isolation, consumer profiles and write protection | 18 | Offline configuration checks only. No Docker required |
| [Marketplace packaging](tests/marketplace.test.mjs) | Desktop MCP, Grok Build and shared roles | 10 | Local files only. No listing approval |
| [Distribution integrity](tests/package-integrity.test.mjs) | Required skills, rule, license and declared surface | 5 | Requires a separately trusted inventory |
| [First use](tests/presentation.test.mjs) | CLI tour and local documentation | 4 | No live provider |
| [Host compatibility](tests/compatibility.test.mjs) | MCP negotiation, routing and frame isolation | 15 | Local transport only |
| [Qualification integrity](tests/qualification.test.mjs) | Lineage, cancellation and retry isolation | 9 | Synthetic evidence only |
| [Local profiles](tests/local-profiles.test.mjs) | Local profile and MCP probes | 7 | No editor or model |
| [Signed Git changes](tests/ci.test.mjs) | Synthetic signed pairs | 16 | No hosted enforcement |
| [Release and migration](tests/cutover.test.mjs) | Bound receipts and cohort rehearsals | 49 | Local release rehearsals only |
| [Agent and evaluator comparisons](tests/benchmark.test.mjs) | Matched synthetic family panels | 44 | No live provider ranking |
| [Incident learning](tests/incident.test.mjs) | Reviewed regression controls | 33 | Private local simulations |
| [Progressive rollout](tests/rollout.test.mjs) | Synthetic aggregate signals | 53 | Simulation only, no deployment |
| [Product and data quality](tests/quality.test.mjs) | Scoped validation cases | 50 | Local controls and simulated decisions |
| [Experiments](tests/experiment.test.mjs) | Isolated synthetic comparisons | 45 | Fresh production evidence required |
| [Sizing, proposals and budgets](tests/commerce.test.mjs) | Reviewed scope and simulated usage | 54 | No live spending authority |
| [Distribution checks](tests/release.test.mjs) | Scoped receipts | 31 | Offline rehearsal only |
| [Host adapters](tests/host.test.mjs) | Bound events | 35 | Simulated hosts only |
| [Discovery and proposals](tests/discovery.test.mjs) | Approved scope | 39 | Unpriced local drafts only |
| [Adversarial review](tests/review.test.mjs) | Frozen observations | 28 | Trusted independent context required |
| [Effects and comparison](tests/core.test.mjs) | Observed actions | 7 | Independent observer required |
| [Input and telemetry](tests/core.test.mjs) | Bounded JSON | 9 | Fixed projection only |
| [Private memory](tests/context.test.mjs) | Scoped fixtures | 34 | Simulated authority |
| [Workflow and Git](tests/workflow.test.mjs) | Versioned plan | 33 | Two simulated hosts |
| [Harness and evals](tests/harness.test.mjs) | Bound evidence | 46 | No production estimate |

| Local host | Node | Python | Flutter |
| --- | --- | --- | --- |
| macOS arm64 | 24.21.0 local suite | 3.14.8 pilot | 3.24.2 pilot |
| Linux | Unverified on this host | Unverified on this host | Unverified on this host |
| Windows | Unverified on this host | Unverified on this host | Unverified on this host |

A pilot covers a synthetic assertion and clean recheck. Workflow and adapter handoffs are simulated. CLI installation does not establish editor behavior, live enforcement or remote CI. See `docs/harness.md` in the source tree for methods and limits.
<!-- end capability results -->
