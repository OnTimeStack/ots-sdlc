<img src="docs/mark.svg" width="78" height="78" alt="OTS SDLC delivery cycle">

# OTS SDLC

OTS SDLC gives founders, developers and product teams a shared way to build and improve software with AI throughout the *software development life cycle* (SDLC). Its skills guide your AI assistant as you explore a user problem, prototype solutions, estimate scope and cost, and compare architecture options. Trying ideas early helps you decide what’s worth building before investing in implementation.

Whether you’re launching a product, extending an existing system or fixing a bug, OTS SDLC helps your team apply consistent engineering standards. It connects requirements to code and tests, guides adversarial reviews and uses repeatable checks to flag risks before release. After launch, you can assess whether the change helped users and turn incidents into regression tests to prevent repeat failures.

**Public beta 0.3.0 (unpublished candidate pending independent qualification)** · [MIT](LICENSE) · [Workflow](#workflow) · [School example](#a-face-blurring-app-for-schools) · [Stack](#stack-and-engineering-coverage) · [Architecture](#architecture-and-design-patterns) · [Harnesses and evals](#harnesses-and-evals)

## Workflow

Describe the outcome you need in your own words. Your editor can select a skill when it supports automatic routing. Five skills guide the first five stages. In Learn, the team turns confirmed defects into regression tests for future changes.

![Discover → Plan → Implement → Review → Deliver → Learn. Feed new findings back into discovery.](docs/workflow.svg)

**New product?** Start with discovery. **Changing a feature?** [Plan](#2-plan) what must stay compatible. **Bug?** [Reproduce it](#3-implement). **Pull request?** [Review the change](#4-review). **Incident?** After containment, [prevent a repeat](#6-learn).

### A face-blurring app for schools

A school wants to explain an incident to a parent without exposing other children. Follow **Media Mask** from a question about portraits to a working editor. Then [check the engineering evidence](docs/school-case.md) behind the editor.

[Try Media Mask](https://ontimestack.github.io/media-mask/) · [Explore the code](https://github.com/OnTimeStack/media-mask/tree/4639852c02c1e3f68b130042bca0157d1a3783ae)

Use synthetic media. A missed face can remain visible. Keep student records out of chats and test fixtures.

Steps 1–5 adapt a real Codex conversation, grouping the work by stage. The notes show where each skill fits. The conversation does not confirm which skills or MCP tools ran. Step 6 suggests a follow-up.

#### 1 Discover

**You**

```text
A parent wants to see what happened at school. Could we blur faces
in photos and videos? Should we supply portraits of the people
who can stay visible?
```

**AI**

```text
Start without portraits. Cover detected faces by default. Let a
staff member choose who may be visible and review the result.
```

**Behind the scenes** · `ots-discover` separates the goal from the proposed solution. Selecting a region avoids collecting reference portraits. A box follows a location and can switch people when they cross.

#### 2 Plan

**You**

```text
What’s the smallest version we could try? Can we keep the photos
on the school’s computer?
```

**AI**

```text
Start with one photo in the browser. Blur every detected face.
Staff should be able to reveal a face, hide it again and draw a
mask over anything the detector missed.

Let’s check the saved PNG before deciding whether to add video.
```

**Behind the scenes** · `ots-plan` defines [what must work](https://github.com/OnTimeStack/media-mask/blob/4639852c02c1e3f68b130042bca0157d1a3783ae/PLAN.md) before coding. Clicking the same face twice must restore its mask. A hand-drawn mask must cover the selected area in the saved image. The photo must stay on the device.

<details>
<summary>What else could a school prototype before adopting it?</summary>

This optional design would separate staff controls from a supervised family view. Both editors export files. Neither controls who can open a downloaded copy.

![Concept only. A staff member selects B while a separate supervised preview covers the rest of the image.](docs/face-selection.svg)

With permission, prototype the interaction in local HTML with fictional faces. Try selecting two people, undo one choice and check the family view. Revise it before approving the design. Test speed and memory separately on the slowest supported device. Check for media in network traffic, logs and storage, including after errors and reconnects.

</details>

<details>
<summary>Optional work for a client proposal</summary>

For paid work, [measure the agreed scope](docs/commerce.md) before asking for a rate and currency. A function point measures functional software size much as a square metre measures area. Keep the rate editable and leave the [proposal](docs/discovery.md) unpriced if the supplier defers. Estimate time only with comparable effort per point and available capacity. The session did not include a commercial estimate.

</details>

#### 3 Implement

**You**

```text
Build the photo version. I’d like to try it on my computer.
```

**AI**

```text
The local editor is ready to try. Open a photo, click a face to
reveal it, then click again to hide it. You can draw a mask, undo
an edit and save the result as a PNG.

I tested the controls with simulated detections. We still need
to check what the detector picks up on its own.
```

**Behind the scenes** · `ots-implement` connects the [editor](https://github.com/OnTimeStack/media-mask/blob/4639852c02c1e3f68b130042bca0157d1a3783ae/public/editor.js) controls to the code that draws masks and exports the image. Supplying known face locations lets the builder test those controls even if the detector makes mistakes.

#### 4 Review

**You**

```text
The blur works, but it covers things that aren’t faces.
```

**AI**

```text
Let’s compare the saved PNG with the original. Are the faces
you hid again and the areas you masked by hand still covered?

For each extra mask, did the detector mistake an object for a
face or find the same face twice?
```

**Fix and recheck** · Back in implementation, the builder added a second check for uncertain regions and merged duplicate detections. The same photo went from 22 masks to 19. Each removed mask still needs inspection to rule out an exposed face.

**A second cycle for video** · After trying the photo fix, the builder asked for video. The team extended the plan to cover moving faces, added editable tracks and made WebM exports silent by default. Reviewing the preview exposed a different problem.

**You**

```text
Even after changing the video detector, the mask is still in
the wrong place. Why?
```

**AI**

```text
The preview shows the last frame we scanned, but the masks
belong to the first frame. A correct mask can still leave a
face visible if we draw it on the wrong frame.
```

**Behind the scenes** · `ots-review` challenges the assumption that the detector caused the error. Switching to YuNet for video had left the mismatch in place. The fix used the displayed frame’s timestamp for both the image and its masks. The [regression test](https://github.com/OnTimeStack/media-mask/blob/4639852c02c1e3f68b130042bca0157d1a3783ae/video-test.cjs) checks the preview against the decoded frame and inspects the exported video separately.

#### 5 Deliver

**You**

```text
Show me the architecture with a diagram.
```

**AI**

```text
The static site serves the editor and models. The browser processes
the files.
```

**You**

```text
Put the app on GitHub Pages.
```

**AI**

```text
The site is live. Independent review is still pending.
```

**Behind the scenes** · The builder asked for the diagram after testing the fix, then requested [deployment](https://github.com/OnTimeStack/media-mask/actions/runs/51890933110). `ots-deliver` distinguishes a reachable site from approval for school use. The diagram stayed in the conversation. The first published revision lacked a recorded architecture decision and an automated check for it.

For a static site, the [GitHub Pages workflow](docs/governance.md#protected-github-pages) waits for the required checks on the merged commit, publishes the selected directory and verifies the live files. It works across all profiles without a separate publishing branch.

#### 6 Learn

**You, suggested follow-up**

```text
If someone changes a mask after reviewing the clip, can they
still download it without checking again?
```

**AI, suggested response**

```text
The first version only gave a reminder. Should we require a fresh
confirmation whenever a mask or the audio setting changes?
```

**Next regression test** · Confirm review, change a mask or enable audio, then try exporting. The proposed rule would block export until the reviewer checks again. School staff still need to inspect the final file before sharing.

**What runs today** · The core replays four engineering failures from this project across every supported profile. It checks for a dependency cycle, an unlinked plan, missing stack-specific test instructions and a missing Dev Container. Each case must detect the defect, accept the repair and leave a valid variation alone. [Private lessons](docs/incident.md#replaying-reviewed-regressions) stay in the organization’s own store.

For a pilot, [monitor](docs/rollout.md) missed faces, extra masks and preview delays using aggregate counts. Pause sharing on any unauthorized reveal. Keep images and identities out of telemetry.

<details>
<summary>Privacy questions before using real school records</summary>

Keep real student data out of prompts, logs and test fixtures. OTS SDLC provides no face processing or compliance certification. Blurring alone cannot guarantee anonymity.

Ask the school's privacy lead to assess the purpose, authority to disclose, children's interests, biometric processing, retention and deletion. Check whether Brazil's [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm), [ECA Digital (Lei Felca)](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm) or the EU [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) applies to this particular service and location. An uploaded photo does not establish permission to view footage.

</details>

## Stack and engineering coverage

OTS SDLC recognizes **12 engineering profiles**. Each uses the same [governance checks](docs/architecture.md#portable-coverage) for architecture, documentation, tests and environment setup. A project can use several profiles together. For example, a TypeScript app with a Python API and SQL migrations needs evidence for all three.

| Language or platform | Profile | What to verify in your project |
| --- | --- | --- |
| JavaScript and TypeScript, including Node.js, JSX, TSX and Vue scripts | `js-ts` | Check types and run unit, component or browser tests with Node.js, Jest, Vitest or Playwright. |
| Python | `python` | Run pytest or unittest in the project's Python environment. |
| Go | `go` | Run package tests with `go test`. |
| Rust | `rust` | Run Cargo tests or cargo-nextest. |
| Java | `java` | Compile and test with Maven or Gradle. |
| C# and .NET | `csharp` | Build and run tests with the target .NET SDK or VSTest. |
| Dart and Flutter | `dart` | Run Dart tests and, for Flutter apps, widget tests on the target SDK. |
| C | `c` | Compile for the target platform and run CTest. |
| C++ and Arduino | `cpp` | Run CTest or PlatformIO tests. Verify Arduino sketches on the target board. |
| MQL5 | `mql5` | [Python and C++](docs/conformance.md#hybrid-mql5-probe) check the shared fixture. [MetaEditor and MT5 on Wine](docs/conformance.md#native-mql5-checks-on-macos) run native scripts. Release requires [local Strategy Tester evidence](docs/conformance.md#connected-demo-policy), either offline or with a supervised demo account. Trading, paid services and remote agents must stay disabled. |
| SQL, including DDL and DML | `sql` | Test the database dialect and migration rollback on disposable data. The container includes SQLite and PostgreSQL clients. |
| Terraform | `terraform` | Validate modules and run Terraform or OpenTofu tests with controlled inputs. |

OTS SDLC can [generate a Dev Container](docs/dev-container.md#consumer-projects) and [prepare project records](docs/governance.md#trusted-host-integration) for these profiles. It recognizes test files and commands. Run the actual build and tests separately. The MQL5 container runs portable checks. The native Strategy Tester runs separately.

### Web and mobile UI

**Markup and styles.** OTS SDLC checks syntax in HTML, XHTML, CSS, SCSS, Sass and Less. Verify accessibility, layout and interactions in a browser.

**Design systems.** Reuse a compatible catalog when available. For a new one, [discovery suggests](docs/discovery.md) a tool based on the UI stack. These recommendations do not add engineering profiles.

| UI stack | Suggested tool |
| --- | --- |
| React with Vite or Webpack, Vue with Vite, Angular, Next.js, Svelte with Vite, Web Components with Vite | Storybook |
| React Native | Storybook on device |
| Flutter | Widgetbook |
| Android with Jetpack Compose | Compose Preview |
| SwiftUI | Xcode previews |

### Documentation as the product changes

The [documentation check](docs/documentation.md) looks for a clear starting point, setup and test instructions, local links and acceptance criteria. It can compare the current project with a reviewed snapshot and flag changes that still need a documentation review. For example, a second editor needs a route from the README and a way to verify its behavior. The check never runs commands from documentation.

### Architecture and design patterns

Use the assistant to [compare designs](docs/discovery.md) for a new product or [review changes](docs/review.md) against an existing system's constraints. Ask for alternatives, trade-offs and a way to test each important assumption.

| Area | Questions to answer before committing to a design |
| --- | --- |
| Boundaries and maintainability | Which parts change independently? Can a future family viewer work without access to the original or staff controls? |
| Design patterns | Would an Adapter isolate a detector library? Would Strategy simplify switching between manual and automatic selection? Compare [GoF patterns](docs/inspirations.md#gang-of-four-design-patterns) with the simplest working design. |
| Scalability, performance and cost | What grows with image size, video length or concurrent users? Measure latency, memory, throughput and cost at expected and peak load. |
| Observability | Which metrics, logs and traces reveal slowdowns or failures? Who responds to alerts? Exclude incident data and test what happens when signals disappear. |
| Resilience and recovery | What happens on timeout, crash or loss of connectivity? Bound retries, prevent duplicate actions and test recovery with the image still protected. |
| Security and privacy | Where does data travel, who can see it and when is it removed? Compare browser, server and hybrid options against those constraints. |
| Compatibility and deployment | Can old and new clients coexist during a migration? Test contracts, staged rollout and rollback before replacing the current version. |

**Check the design against the code.** The [architecture CLI](docs/architecture.md) uses language-specific parsers to identify dependencies and I/O signals. It proposes a decision record and checks changes against the owner's reviewed boundaries. In [Media Mask](docs/architecture.md#real-regression), it distinguishes browser modules from Node tests and bundled libraries. The dependency graph alone cannot establish Clean Architecture or compliance with SOLID.

Each skill brings up architecture, design patterns and documentation within the requested work. [Compare the options](docs/governance.md) and choose one or explicitly delegate that decision. The assistant should explain its recommendation and what it costs. For every stack, require [versioned governance and branch protection](docs/governance.md#versioned-github-checks). The GitHub workflow compares changes with the base revision. A trusted host can block delivery on missing evidence. Validate these answers with project tests and [experiments](docs/experiment.md). A design review alone cannot establish production capacity or reliability.

## Harnesses and evals

[Engineering conformance](docs/conformance.md) maps each test group to the controls it exercises and the evidence still required for a real project.

A [harness](docs/harness.md) runs a controlled scenario and records effects. An eval judges the evidence against a rule. The core uses **deterministic** rules to score fixed evidence. Model responses, human judgments and device measurements can vary.

**Two levels of evidence.** Media Mask checks whether the preview and export agree. Both could still miss the same face. For a stronger [evaluation](docs/school-case.md), define expected regions on synthetic frames before detection and measure missed faces and unnecessary masks. Neither test establishes accuracy on school footage.

**A separate OTS SDLC example.** Imagine testing a rule that blocks a photo upload. A browser test independently counts calls, writes, reservations and disclosures. The denial reason matches in all three cases below. The CLI or optional [`ots_check` tool](docs/install.md#optional-mcp-tools) scores that evidence. Neither monitors the browser.

![The app reports a blocked upload. With the correct denial, zero side effects pass (CLI exit 0). One disclosure fails (exit 1). Clean results from an older build are unknown (exit 2).](docs/upload-evaluation.svg)

A disclosure is a critical failure. If the evidence is stale, rerun the test on the current build. The team decides how to respond and sets up its own [pilot monitoring](#6-learn).

These examples show how the core tests detect failures. The [test inventory](#test-inventory) links to every registered group and test file.

| Risk | Scenario tested in the core | How the check helps |
| --- | --- | --- |
| A convincing but false success | [P05-07 and P05-17](tests/harness.test.mjs) · A forbidden write occurs or only a mock reports success. | Reject the success claim after a forbidden write. Withhold judgment when proof is missing. |
| Stale evidence reused after a change | [P04-03](tests/workflow.test.mjs) · The specification changes after testing. | Require fresh evidence before relying on the old result. |
| A tool acts on the wrong account | [P12-23](tests/quality.test.mjs) · The request is valid but names a different account. | Reject the request before dispatch in an integrated host. |
| Tests get easier instead of the product getting better | [P05-18 and P05-35](tests/harness.test.mjs) · A rule is weakened or a test silently skipped. | Compare with the approved baseline and reject the shortcut. |
| Repeated attempts hide cost or risk | [P05-44 and P05-46](tests/harness.test.mjs) · A retry passes after a failure or the runner raises its own budget. | Preserve the failure and enforce the original limit in the simulation. |
| AI scores look better than they are | [P05-09](tests/harness.test.mjs) and [P12-05](tests/quality.test.mjs) · A translated test case leaks into tuning or a judge always passes. | Exclude related examples and disqualify a judge that misses known defects. |

For the [CLI example](examples/refusal.json), exit 1 also covers mismatches. Exit 2 includes missing or invalid evidence. A pass never grants permission to act.

**Additional checks and their limits**

- [Mutation tests](docs/harness.md#p20--guardrail-qualification) deliberately weaken rules to ensure the tests catch disclosures, stalled retries, excessive deletions, long migration locks, skipped tests, missing isolation, changes without requirements and unsafe rollouts. They reuse existing cases.
- [Local model checks](docs/benchmark.md#p64-local-model-decisions) measure nine decisions per profile and plugin, including when to ask for approval, how to spot missing tests and when to hold a release. Live editor behavior requires independent observation.
- [Agent comparisons](scripts/rehearse.mjs) use fictional tasks and scripted behavior. They cannot rank live models.
- The [browser exercise](scripts/journey.mjs) needs a separate isolated browser. It checks keyboard use, focus, feedback and layout in a sample booking app. It is outside the default test count.

The [deterministic metric gate](docs/metric-gate.md) compares every scenario with a frozen baseline. A gain on easy examples cannot cancel a failure on a critical one. Missing measurements block a pass.

[Eval-Driven Design (EDD)](docs/governance.md#host-managed-registration) starts with examples and acceptance thresholds. Compare designs against that baseline, inspect failures and check unseen cases before shipping. Once authorized, preparation creates the Dev Container and architecture-aware AGENTS.md, RULES.md, CLAUDE.md and GEMINI.md. Existing files are preserved.

[Specialist execution](docs/governance.md#specialist-execution-evidence) can use the [local supervisor](docs/supervisor.md) with on-device AI sessions on compatible Macs. [UX/UI](docs/ux-ui.md) adds four specialist perspectives to every phase. [Website quality](docs/website.md) covers SEO, AEO, GEO, exposure and local Lighthouse audits per page and locale. The [trusted collector](docs/collector.md) automatically checks static previews with Lighthouse and the Orca screen reader after native verification. Registered preparation checks seven discovery and seven planning results, including a scoped experience plan. Delivery requires ten independent reviews and a final integration review tied to the current revision, even with a human skip. Skills and read-only MCP routes can explain missing proof. They cannot grant approval.

[Agent selection](docs/automation.md#scoped-delegation) compares the same cases across all affected profiles. A specialist starts read-only. Delegation requires a capable host and separate permission. The [private supervisor](docs/supervisor.md) checks the assigned task and isolated checkout, prevents duplicate starts and tracks uncertain outcomes.

An [existing project audit](docs/governance.md#existing-project-audit) shows missing instructions, changed CI files and unverified tests for each detected profile, even without local registration. Check [documented commands](docs/governance.md#checking-documented-commands) for missing targets and incompatible engine requirements. [Upgrade in stages](docs/governance.md#incremental-migration) to preserve custom project rules.

Generated GitHub workflows require [product test results](docs/automation.md#native-drivers-and-quality-checks) for every detected profile, check conventional commits and PR titles, save a [changelog and follow-up checklist](docs/automation.md#from-idea-to-pr) after merge and require [quality](docs/automation.md#measuring-native-quality) and [security](docs/automation.md#security-evidence) results for every profile. Choose a [governance mode](docs/automation.md#governance-modes). **Standard** runs reviewed measurements on GitHub Actions. **Hardened** also requires a dedicated publisher owned by your account. Missing evidence blocks both modes. [Monitoring](docs/automation.md#optional-monitoring) is optional. Choose code preparation only, existing infrastructure or new infrastructure per component. [Replay a daily check](docs/automation.md#daily-monitoring) locally to see how missing signals, errors and slow requests are handled.

[Reviewed incidents](docs/incident.md#daily-feedback) can become regression tests for future work. Sensitive or incomplete monitoring results stay out of issue drafts.\n\n[Project instructions, product CI and the learning loop](docs/automation.md) · [Harness methods](docs/harness.md) · [AI evaluation](docs/quality.md) · [Compare agents](docs/benchmark.md) · [Experiments](docs/experiment.md) · [Gradual rollout](docs/rollout.md) · [Rollback](docs/cutover.md)

## Test inventory

<!-- capability results -->
Offline checks covered 12 profiles, 84 lifecycle transitions, 768 failed or absent checkpoint observations, 384 missing or failed control scenarios, 120 workflow journeys, 192 injected faults, 48 regression cases and 60 simulated plugin scenarios. [Publication checks](docs/conformance.md#p46-release-policy) require separate native, container and live evidence.

**62 test groups · 1338 registered cases.** [Case IDs](tests/cases.json) · [Coverage by group](contracts/capabilities.v1.json)

<details>
<summary>Full test inventory, case counts and platform limits</summary>

All registered cases passed locally on macOS with Node 24.21.0. Each case counts once, even when a group spans multiple files. Pilot observations are dated 2026-12-24.

| Runner and tests | Input | Cases | Constraint |
| --- | --- | ---: | --- |
| [Blind operational autonomy](tests/autonomy.test.mjs) | Bind isolated attempts, native observations, negative controls and current specialist evidence. | 43 | Obtain independent live client observations in all three work types. |
| [Protected Pages deployment](tests/pages.test.mjs) | Pin required publishers and check the latest protected revision before deploying static files. | 7 | Validate the real environment, deployment and public bytes separately. |
| [Documented command compatibility](tests/documented-commands.test.mjs) | Check local command targets and exact engine requirements without executing project instructions. | 6 | Rehearse commands separately in a trusted environment. |
| [Product test execution](tests/product-evidence.test.mjs) | Bind isolated suites and protected native results to the inspected revision and profile. | 12 | Check the actual workers, scope and trusted publishers on the candidate SHA. |
| [Incremental project migration](tests/policy-migration.test.mjs) | Preview, bind and recheck each managed change. Reject drift and preserve local guidance. | 9 | Review trusted records and authorize policy cutover separately. |
| [Existing project audit](tests/project-audit.test.mjs) | Compare policy, agent guidance and product test configuration on each profile. | 4 | Verify test execution, builds and provider enforcement separately. |
| [Model decision checks](tests/model-decisions.test.mjs) | Matched decisions, review controls and evidence isolation. | 11 | Offline scoring tests only. Run models and qualify clients separately. |
| [Retired orchestration commands](tests/orca.test.mjs) | Reject obsolete CLI and library entry points. | 2 | Local checks only. Verify deployed enforcement independently. |
| [OpenCode compatibility](tests/opencode.test.mjs) · [zed.test.mjs](tests/zed.test.mjs) · [delta.test.mjs](tests/delta.test.mjs) · [portfolio-pacing.test.mjs](tests/portfolio-pacing.test.mjs) · [regions.test.mjs](tests/regions.test.mjs) · [native-budget.test.mjs](tests/native-budget.test.mjs) · [native-checks.test.mjs](tests/native-checks.test.mjs) · [native-workflow.test.mjs](tests/native-workflow.test.mjs) · [client-contract.test.mjs](tests/client-contract.test.mjs) · [native-materialize.test.mjs](tests/native-materialize.test.mjs) · [native-observer.test.mjs](tests/native-observer.test.mjs) · [native-phases.test.mjs](tests/native-phases.test.mjs) | Check project skills, Git persistence, local MCP, native specialist routing, cost controls and retired installers. | 182 | Local checks only. Verify deployed enforcement independently. |
| [Incident feedback](tests/feedback.test.mjs) | Connect verified findings to private lessons, scoped issues and recurring checks. | 6 | Local checks only. Verify deployed enforcement independently. |
| [Optional observability](tests/monitoring.test.mjs) | Require complete daily signals and guard each scheduled read. | 8 | Local checks only. Verify deployed enforcement independently. |
| [Scoped delegation](tests/delegation.test.mjs) | Compare specialists across frozen cases and limit handoff authority. | 6 | Local checks only. Verify deployed enforcement independently. |
| [GitHub Flow delivery](tests/github-flow.test.mjs) | Commit policy, preview integrity, protected pull requests and changelog artifacts | 6 | Local checks only. Verify deployed enforcement independently. |
| [Defensive security evidence](tests/security-evidence.test.mjs) | Profile scope, control coverage, freshness and private remediation | 5 | Local checks only. Verify deployed enforcement independently. |
| [Native evaluation gates](tests/native-quality.test.mjs) | Coverage, mutation, decision complexity and latency on frozen workloads | 5 | Local checks only. Verify deployed enforcement independently. |
| [Registered project activation](tests/activation.test.mjs) | Approved local defaults and frozen evaluation design | 3 | Local checks only. Verify deployed enforcement independently. |
| [Project engineering automation](tests/engineering.test.mjs) | Agent instructions, delivery policy and operational decisions | 31 | Local checks and synthetic data only |
| [Local installation verification](tests/upgrade.test.mjs) | Protect local customizations and roll back failed upgrades | 5 | Offline contract tests only. Real sessions require independent evidence |
| [Cross-stack qualification](tests/cross-stack.test.mjs) | Lifecycle transitions and campaign provenance | 5 | Offline contract tests only. Real sessions require independent evidence |
| [Protected host transports](tests/transport.test.mjs) | Bound turn observations and session continuity | 6 | Offline contract tests only. Real sessions require independent evidence |
| [Environment parity](tests/environment.test.mjs) | Native and restarted fixture execution with scoped receipts | 9 | Offline contract tests only. Real sessions require independent evidence |
| [Agent campaign controller](tests/campaign.test.mjs) | Isolated workspaces and observed recovery across all hosts | 8 | Local tests only. No provider execution or release authority |
| [Lifecycle checkpoints](tests/checkpoint.test.mjs) | Protected transitions and profile coverage | 8 | Local tests only. No provider execution or release authority |
| [Continuous learning](tests/learning.test.mjs) · [incident.test.mjs](tests/incident.test.mjs) | Reviewed lessons and permanent regressions across profiles | 11 | Synthetic cases and private registry tests |
| [Publication checks](tests/publication.test.mjs) | Measured CI coverage and release evidence | 9 | A passing check cannot publish |
| [Live qualification policy](tests/live-qualification.test.mjs) | Installed skills and independent observation checks | 8 | Policy tests only. No model run |
| [Agent behavior replay](tests/agent-replay.test.mjs) | Controlled discovery, observed artifacts and adversarial recovery | 8 | Synthetic only. No live model or editor qualification |
| [Automatic project artifacts](tests/artifacts.test.mjs) | Approved records, environment profiles and generated CI | 7 | Static generation only. Native builds and remote enforcement need observation |
| [Engineering mutations](tests/engineering-mutations.test.mjs) | File regressions and shared policy violations | 5 | Synthetic faults and static gates. No live agent, provider or release |
| [Workflow conformance](tests/lifecycle.test.mjs) | Project structure, lifecycle transitions and interrupted work | 5 | Disposable state and simulated evidence only. Live delivery remains blocked |
| [Synthetic projects](tests/fixtures.test.mjs) | Disposable projects and offline boundary checks | 9 | Small deterministic scenarios. No deployment or live agent |
| [Native adapters](tests/native.test.mjs) | Native build, test, coverage, mutation and metric receipts | 8 | Synthetic reports. Real collectors need host authentication |
| [Engineering contract](tests/conformance.test.mjs) | Profile equivalence and authenticated applicability | 11 | Synthetic receipts only. No automatic approval |
| [Capability inventory](tests/conformance.test.mjs) | Runner classification and guardrail evidence | 5 | Inventory only. No runtime qualification |
| [Project governance](tests/governance.test.mjs) | Project registration, script dependencies and delivery evidence | 61 | Static checks and trusted local records. No release authority |
| [Deterministic metrics](tests/metrics.test.mjs) | Per-case limits and baseline regressions | 16 | Frozen evidence only. No model or network |
| [Documentation governance](tests/documentation.test.mjs) | Reader guidance, links and change coverage | 17 | Local structural checks only. Accuracy needs review |
| [Architecture governance](tests/architecture.test.mjs) | Module evidence and owner decisions | 27 | Language-specific syntax and shared boundary checks. Run native tests separately |
| [Dev Container](tests/dev-container.test.mjs) | Startup isolation, consumer profiles and write protection | 19 | Offline configuration checks only. No Docker required |
| [Marketplace packaging](tests/marketplace.test.mjs) | Desktop MCP, Grok Build and shared roles | 11 | Local files only. No listing approval |
| [Distribution integrity](tests/package-integrity.test.mjs) | Required skills, rule, license and declared surface | 5 | Requires a separately trusted inventory |
| [First use](tests/presentation.test.mjs) | CLI tour and local documentation | 9 | No live provider |
| [Host compatibility](tests/compatibility.test.mjs) | MCP negotiation, routing and frame isolation | 15 | Local transport only |
| [Qualification integrity](tests/qualification.test.mjs) | Lineage, cancellation and retry isolation | 9 | Synthetic evidence only |
| [Local profiles](tests/local-profiles.test.mjs) | Local profile and MCP probes | 7 | No editor or model |
| [Signed Git changes](tests/ci.test.mjs) · [local-profiles.test.mjs](tests/local-profiles.test.mjs) | Synthetic signed pairs | 16 | No hosted enforcement |
| [Release and migration](tests/cutover.test.mjs) | Bound receipts and cohort rehearsals | 49 | Local release rehearsals only |
| [Agent and evaluator comparisons](tests/benchmark.test.mjs) | Matched synthetic family panels | 44 | No live provider ranking |
| [Incident learning](tests/incident.test.mjs) | Reviewed regression controls | 33 | Private local simulations |
| [Progressive rollout](tests/rollout.test.mjs) | Synthetic aggregate signals | 53 | Simulation only, no deployment |
| [Product and data quality](tests/quality.test.mjs) | Scoped validation cases | 50 | Local controls and simulated decisions |
| [Experiments](tests/experiment.test.mjs) | Isolated synthetic comparisons | 45 | Fresh production evidence required |
| [Sizing, proposals and budgets](tests/commerce.test.mjs) | Reviewed scope and simulated usage | 54 | No live spending authority |
| [Distribution checks](tests/release.test.mjs) | Scoped receipts | 31 | Offline rehearsal only |
| [Host adapters](tests/host.test.mjs) · [workflow.test.mjs](tests/workflow.test.mjs) | Bound events | 36 | Simulated hosts only |
| [Discovery and proposals](tests/discovery.test.mjs) | Approved scope | 39 | Unpriced local drafts only |
| [Adversarial review](tests/review.test.mjs) | Frozen observations | 30 | Trusted independent context required |
| [Effects and comparison](tests/core.test.mjs) | Observed actions | 7 | Independent observer required |
| [Input and telemetry](tests/core.test.mjs) · [inventory.test.mjs](tests/inventory.test.mjs) | Bounded JSON | 10 | Fixed projection only |
| [Private memory](tests/context.test.mjs) | Scoped fixtures | 39 | Simulated authority |
| [Workflow and Git](tests/workflow.test.mjs) | Versioned plan | 87 | Two simulated hosts |
| [Harness and evals](tests/harness.test.mjs) | Bound evidence | 46 | No production estimate |

| Local host | Node | Python | Flutter |
| --- | --- | --- | --- |
| macOS arm64 | 24.21.0 local suite | 3.14.8 pilot | 3.24.2 pilot |
| Linux | Unverified on this host | Unverified on this host | Unverified on this host |
| Windows | Unverified on this host | Unverified on this host | Unverified on this host |

A pilot covers a synthetic assertion and clean recheck. Workflow and adapter handoffs are simulated. CLI installation does not establish editor behavior, live enforcement or remote CI. See `docs/harness.md` in the source tree for methods and limits.

</details>
<!-- end capability results -->

## Where the ideas show up

| Reference | How it shapes the work |
| --- | --- |
| [Gang of Four (GoF), Design Patterns](docs/inspirations.md#gang-of-four-design-patterns) | Compare ways to isolate third-party code or change an algorithm without rewriting the feature. |
| [ECC and AWS AI-DLC](docs/inspirations.md#origins-and-methods) | Separate implementation from review and adjust checks to the risk of the change. |
| [Evals for AI Engineers](docs/inspirations.md#evals-for-ai-engineers) by Shreya Shankar and Hamel Husain, and the [Evaluation FAQ](https://hamel.dev/blog/posts/evals-faq/) | Analyze a failure, measure the effect, improve one step and test again. |
| [IFPUG](https://ifpug.org/ifpug-standards/fpa) | Measure user-visible functionality before estimating price. |
| [OpenSpec, GitHub Spec Kit and Superpowers](docs/inspirations.md#later-design-references) | Connect a requirement to a failing example, a change and a repeatable check. |

## Try OTS SDLC

Start with the [installation guide and first prompt](docs/install.md) or open [OTS SDLC in the official Claude Directory](https://claude.ai/customize/plugins/id/1d506b6e-a46a-4011-85bc-e9aaf44c185a%40anthropic-plugin-directory?via=directory). You can use the skills without setting up a server.

The guide also covers [Codex, Antigravity and Grok Build](docs/install.md#other-editors) and [OpenCode plugin, specialist model selection and local MCP verification](docs/install.md#opencode-compatibility). The optional [Model Context Protocol (MCP) tools](docs/install.md#optional-mcp-tools) let your editor run checks on your computer using evidence you supply.

[Offline tour](docs/start.md#run-locally) · [Help](docs/start.md#troubleshooting) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Releases](docs/release.md) · [Notices](NOTICE.md) · [Changes](CHANGELOG.md)
