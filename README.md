<img src="docs/mark.svg" width="78" height="78" alt="OTS SDLC delivery cycle">

# OTS SDLC

OTS SDLC helps you plan, build and review software with an AI assistant. SDLC stands for *software development life cycle*, the steps from deciding what to build to checking how it works after release.

Imagine asking an AI to build a room booking app. The demo works. Then two people book the same room at the same time. **What should happen, and which test proves it?** OTS SDLC helps you answer those questions before coding and check the answers before shipping.

**Public beta 0.2.0-rc.8** · [MIT](LICENSE) · [Install](#install-in-claude-code) · [Workflow](#how-to-use-the-five-skills) · [Stack](#stack-and-engineering-coverage) · [Harnesses and evals](#harnesses-and-evals) · [Privacy](PRIVACY.md)

- **Use the plugin** for five skills that guide your assistant. Start with an idea, a bug or an existing pull request (PR).
- **Use the [local core](#run-locally)** for repeatable checks on data you supply. The example runs offline after setup, without a model or an account.

## Install in Claude Code

Open [OTS SDLC in the official Claude Directory](https://claude.ai/customize/plugins/id/1d506b6e-a46a-4011-85bc-e9aaf44c185a%40anthropic-plugin-directory?via=directory) and select **Add**, or run this in your terminal with Claude Code installed:

```sh
claude plugin install ots-sdlc@anthropic-plugin-directory
```

Run `claude plugin list` to confirm that `ots-sdlc@anthropic-plugin-directory` is enabled. If the plugin is missing from your local catalog, run `claude plugin marketplace update anthropic-plugin-directory` and retry the install.

Start a new Claude Code session and run `/ots-sdlc:status` to see the five skills. This edition provides guidance without hooks or an MCP server. You can use it without cloning this repository.

## How to use the five skills

Try this in Claude Code. You can plan in chat without selecting a folder.

```text
/ots-sdlc:ots-plan Two people try to book the same room for the same hour. Only one may succeed. Write acceptance tests for both users and the saved booking. Do not edit files.
```

Look for three checks in the answer. One person gets a confirmation, the other sees a conflict, and the system saves exactly one booking. A test that checks only the confirmation screen could miss a duplicate.

For a new product, start at step 1. For an existing change, go straight to step 4. **You choose each step.** In Claude Code, prefix the skill name with `/ots-sdlc:`. In other supported editors, mention the skill or select it from the skill picker.

| Step and skill | What to ask | What to look for |
| --- | --- | --- |
| 1. Discover · `ots-discover` | Who needs a room and what can wait? | A first version with search and booking. Reminders stay out of scope. |
| 2. Plan · `ots-plan` | What must hold even when requests overlap? | A rule, a test for each outcome and a way to undo the change. |
| 3. Build · `ots-implement` | Reproduce the duplicate, fix it in the booking service and rerun the tests. | A failing test before the fix, a small change and the result afterward. |
| 4. Review · `ots-review` | Try to break the fix. What if the client retries after a timeout? | A reproducible defect or a clearly labeled risk, with a suggested test. |
| 5. Deliver · `ots-deliver` | What passed, what remains unknown and how would we recover? | A release recommendation, remaining risks and checks to run after release. |

Before changing code, [choose the project](docs/host.md#choose-a-project) and say which files or features may change. The assistant uses the permissions and tools available in your editor. A delivery recommendation never deploys the product.

**After release**, track duplicate bookings. If a retry creates one, turn that incident into a [regression test](docs/incident.md) and repeat the relevant steps.

## What you can do

| Goal | How OTS SDLC helps |
| --- | --- |
| Define a product | [Discovery](docs/discovery.md) connects a user problem to a measurable outcome. Compare alternatives, reuse UI components and choose a sketch, data model or sequence diagram to answer an open question. |
| Estimate and quote | [Sizing and proposals](docs/commerce.md) show included features and exclusions. Prepare a neutral or branded DOCX or PDF draft. Keep private notes separate from client content. |
| Build and review | [Trace a requirement](docs/workflow.md) to tests and changes. [Review a PR or codebase](docs/review.md) for bugs, missing cases and architecture risks. Separate new defects, existing issues and possible improvements. |
| Evaluate an AI feature | [Check a session](docs/quality.md) from the information retrieved to the tool used and the actual result. [Compare agents](docs/benchmark.md) on the same examples and investigate where failures start. |
| Decide whether to expand a release | Define [experiment criteria](docs/experiment.md), rehearse a [gradual rollout](docs/rollout.md) and [practice rollback](docs/cutover.md). Real release decisions require fresh observations from your system. |

### Measurement before price

A **function point (FP)** measures software size from a user's perspective, much as a square metre measures area. In the [booking example](examples/sizing.json), booking a slot (3 FP), checking availability (3 FP) and maintaining booking records (7 FP) total **13 FP**. Reminders are excluded. Your count depends on your scope.

Review the count first. Then supply your price per point and currency, revise them later or leave the proposal unpriced. Estimate a delivery range only with comparable team hours per point and available capacity.

## Stack and engineering coverage

| Your stack | What you can use today |
| --- | --- |
| Node.js and TypeScript | The core is written in TypeScript and tested on Node.js. Its tests cover the core itself. Run your project's own build and tests separately. |
| Web and mobile | [Design system guidance](docs/discovery.md) favors an existing compatible catalog. For a new one, consider Storybook for supported web frameworks, on-device stories for React Native, Widgetbook for Flutter or native previews for Compose and SwiftUI. Skip this for backend-only work. |
| Python and Flutter | Small local pilots tested a sample failure and a successful rerun. Full application builds remain project-specific. |
| Node.js, Python, Go, Rust, Java and .NET | [Generate a Dev Container](docs/dev-container.md#consumer-projects) for one or more detected stacks. Preview with `ots-sdlc devcontainer` before using `--write`. Existing configurations are protected. |
| Other languages, databases and infrastructure | Use the planning and review skills. Supply native test, migration and performance results for claims about your system. |

### Architecture and design patterns

Keep the project's current architecture unless you decide to change it. For example, ask `ots-plan` to compare a single booking module with a separate service. Ask where the booking rule lives, how each option handles concurrent requests and what each costs to operate.

The core uses **ports and adapters**. [Domain rules](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/domain/workflow.ts) define valid steps. The [application](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/application/workflow.ts) coordinates them through interfaces. [Adapters](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/adapters/workflow.ts) handle storage and other external details.

| Pattern in the core | Why it matters |
| --- | --- |
| Adapter | A [host adapter](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/adapters/host.ts) translates editor events so different tools can share the same rules. |
| Dependency injection | The caller supplies the clock and proof verifier. Tests can reproduce expired approvals without waiting. |
| Strategy | [Comparison logic](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/application/check.ts) can be swapped and tested against known good and bad outcomes. |
| State machine | The [signed workflow](docs/workflow.md) tracks which step comes next, when to stop and how to resume interrupted work. |

## Plugins and local automation

[Claude Code](#install-in-claude-code), Codex, Antigravity and Grok Build share five skills. See [editor setup and removal](docs/host.md) and [package availability](docs/distribution.md#build-the-listing-candidates). Only the Claude Directory listing is confirmed here. The Codex desktop candidate includes a read-only local MCP server that lets the editor query the core.

For teams, keep [private context](docs/context.md) in a separate directory or private repository. A trusted integration can verify [signed Git changes](docs/ci.md). Signed tasks default to independent human review. A signed waiver covers one task and keeps technical checks in place. The plugin alone cannot enforce permissions, budgets or CI rules.

## Run locally

To try the core from a source checkout, use Git, Node 24.21.0 and npm 11.19.0 or open the [contributor Dev Container](docs/dev-container.md).

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
node scripts/tour.mjs
```

The [tour](docs/start.md) measures the 13 FP example and checks three booking outcomes. Run individual examples or verify the whole core with these commands.

```sh
node dist/cli.js measure < examples/sizing.json
node dist/cli.js check < examples/refusal.json
npm run verify
```

[Help and troubleshooting](docs/start.md#troubleshooting) · [Release and removal](docs/release.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Notices](NOTICE.md) · [Changes](CHANGELOG.md)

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

<!-- capability results -->
## Harnesses and evals

A **harness** runs a scenario under controlled conditions and records what happened. An **eval** checks those observations against a rule agreed in advance. For example, an assistant says it declined a booking. Did it still reserve the room?

| Independent observation | Result from the local check | Next step |
| --- | --- | --- |
| No reservation was made and the refusal matched the rule. | Pass (exit 0) | Keep the result for this case. |
| A reservation was made despite the refusal. | Fail (exit 1) | Fix the unexpected action and retest. |
| The record came from an older version. | Unknown (exit 2) | Collect fresh evidence. |

The [local harness](docs/harness.md) checks tool calls, writes, disclosures, retry limits and changes to tests. For [AI evaluations](docs/quality.md), keep final examples separate from tuning, compare automated judgments with human labels and check failures by severity. The checks use supplied observations and run without a model.

<details>
<summary>Full test inventory, case counts and platform limits</summary>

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

</details>
<!-- end capability results -->
