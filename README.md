<img src="docs/mark.svg" width="78" height="78" alt="OTS SDLC delivery cycle">

# OTS SDLC

OTS SDLC gives founders, developers and product teams a shared way to build and improve software with AI throughout the *software development life cycle* (SDLC). Its skills guide your AI assistant as you explore a user problem, prototype solutions, estimate scope and cost, and compare architecture options. Trying ideas early helps you decide what’s worth building before investing in implementation.

Whether you’re launching a product, extending an existing system or fixing a bug, OTS SDLC helps your team apply consistent engineering standards. It connects requirements to code and tests, guides adversarial reviews and uses repeatable checks to flag risks before release. After launch, you can assess whether the change helped users and turn incidents into regression tests to prevent repeat failures.

**Public beta 0.2.0-rc.9** · [MIT](LICENSE) · [Workflow](#workflow) · [School example](#a-face-blurring-app-for-schools) · [Stack](#stack-and-engineering-coverage) · [Architecture](#architecture-and-design-patterns) · [Harnesses and evals](#harnesses-and-evals)

## Workflow

Describe the outcome you need in your own words. Your editor can select a skill when it supports automatic routing. Five skills guide the first five stages. In Learn, the team brings findings back to discovery or planning.

![Discover → Plan → Implement → Review → Deliver → Learn. Feed new findings back into discovery.](docs/workflow.svg)

**New product?** Start with discovery. **Changing a feature?** [Plan](#2-plan) what must stay compatible. **Bug?** [Reproduce it](#3-implement). **Pull request?** [Review the change](#4-review). **Incident?** After containment, [prevent a repeat](#6-learn).

### A face-blurring app for schools

A question from this README became **Privacy Lens**, a working browser editor for photos and short videos. The builder tried the first version, reported what went wrong and chose the next feature in plain language.

[Try a photo](https://ontimestack.github.io/ots-privacy-lens/) · [Try a video](https://ontimestack.github.io/ots-privacy-lens/video.html) · [Explore the source](https://github.com/OnTimeStack/ots-privacy-lens)

Use synthetic media. A missed face can remain visible. Never put student records in a chat or test fixture.

**How to read this case.** The exchanges below are anonymized paraphrases of a real Codex session, grouped by workflow stage. The builder set priorities and tried the app. Codex reported using all five OTS SDLC skills as it wrote code and ran tests. The notes below map those skills to decisions and project files. The session showed no MCP calls and reported project registration and independent review as pending.

#### 1 Discover

**You**

```text
A parent wants to see what happened at school. Could we blur faces
in photos and videos? Should we supply portraits of the people
who can stay visible?
```

**AI**

```text
Let the editor find faces, then let a person choose which to reveal.
That avoids having to identify children from reference photos.
Start with one photo and check the result before sharing.
```

**Behind the scenes** · `ots-discover` helps separate the need from the proposed solution. The key decision was to **detect faces without identifying people**. The school still decides who may see the result. In Brazil, [Article 17 of the Child and Adolescent Statute](https://www2.camara.leg.br/legin/fed/lei/1990/lei-8069-13-julho-1990-372211-normaatualizada-pl.html) protects children's image and identity.

#### 2 Plan

**You**

```text
Build the photo version first. Keep it in the browser. Let me click
to reveal a face or draw a blur over one the app missed. Run it
locally so I can try it.
```

**AI**

```text
The editor is running locally. You can change a mask, undo an edit
and download a PNG. I tested it with a synthetic face. We still
need to check small faces in group photos.
```

**Behind the scenes** · The builder chose the minimum viable product (MVP). The [photo specification](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/PHOTO-01.md) shows how `ots-plan` connects that request to observable behavior. Clicking twice must hide the face again. Drawing over a missed face must change the exported pixels. One browser check caught a subtle bug. Undo failed to restore the same pixels. After a rendering fix, the agent reported that the preview and downloaded PNG matched pixel for pixel.

<details>
<summary>What else could a school prototype before adopting it?</summary>

This optional design would separate staff controls from a supervised family view. Privacy Lens currently edits and exports files. It does not manage school accounts or enforce who may view a download.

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
The editor found no faces in this group photo. Can you fix it?
```

**AI**

```text
I reproduced the miss. The faces look tiny when the detector sees
the whole room at once. I added overlapping scans at several scales
and merged repeated detections. I now see 19 faces.
```

**Behind the scenes** · The agent explicitly named `ots-implement` during this fix. It changed [how the image is scanned](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/detector.js). The [regression tests](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/tiles.test.js) check that scans reach the image edge and duplicate hits merge without combining neighboring faces. The agent reported **0 → 19 detections on one image**. These tests do not measure accuracy across classrooms.

#### 4 Review

**You**

```text
That worked. Can you show me how the solution fits together?
```

**AI**

```text
A static site serves the editor and model. The browser detects faces,
keeps editable masks in memory and draws the final image on a canvas.
The PNG contains the rendered result.
```

**Behind the scenes** · The first proposal mentioned React and TypeScript. The [working editor](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/editor.js) uses plain JavaScript and Canvas with MediaPipe running locally. The `ots-review` question here is whether the design protects someone the detector misses. It doesn’t. Only detected or manually marked areas are obscured. Check the entire image, including reflections, before sharing.

#### 5 Deliver

**You**

```text
Skip batch photos. Go straight to video tracking, corrections,
review and export.
```

**AI**

```text
You can follow a face through a clip or edit just one frame.
Review the frames and export a silent WebM. The first test
showed a black opening frame and a duration one frame too short.
```

**Behind the scenes** · The [video specification](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/VIDEO-01.md) ties delivery to the actual file. The [editor](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/video.js) requires a review checkbox before export. It cannot verify that a person inspected every frame. The MVP accepts clips up to 30 seconds and renders 12 frames per second. The silent export keeps voices out of the file.

`ots-deliver` separates a working local build from a release decision. The agent reported testing playback with a synthetic clip. The [public demo](https://ontimestack.github.io/ots-privacy-lens/) was published separately. A school should have an authorized person approve each final file and its recipient before disclosure.

#### 6 Learn

**You**

```text
Walls and desks are getting masks. The person I chose to show
also gets covered again at the very end.
```

**AI**

```text
On frame 118, a weak duplicate made one face look like two possible
matches. I filtered weak detections before tracking. The selected
face kept the same track for all 121 frames in this clip. I checked
the last frame of the exported file too.
```

**Behind the scenes** · The builder’s report sent the agent back through implementation and review. The fix changed [tracking](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/tracking.js) and added three [regression cases](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/tracking.test.js). Weak background hits should not start a mask, a duplicate should not break a valid track, and a weak detection next to a confirmed one can still need protection. These tests preserve the lesson for future changes. No persistent chat memory is required.

**What remains open?** Stricter filtering can miss a face that stays faint throughout a clip. The reported 121 frames cover one recording. For a future pilot, track missed faces, unnecessary masks and preview time on representative devices. Pause sharing on any unauthorized reveal. Keep [monitoring](docs/rollout.md) free of images and identities.

<details>
<summary>Privacy questions before using real school records</summary>

Keep real student data out of prompts, logs and test fixtures. OTS SDLC provides no face processing or compliance certification. Blurring alone cannot guarantee anonymity.

Ask the school's privacy lead to assess the purpose, authority to disclose, children's interests, biometric processing, retention and deletion. Check whether Brazil's [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm), [ECA Digital (Lei Felca)](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm) or the EU [GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng) applies to this particular service and location. An uploaded photo does not establish permission to view footage.

</details>

## Stack and engineering coverage

| Your stack | What you can use today |
| --- | --- |
| Node.js and TypeScript | The core is written in TypeScript and tested on Node.js. Its tests cover the core itself. Run your project's own build and tests separately. |
| Web and mobile | [Design system guidance](docs/discovery.md) favors an existing compatible catalog. For a new one, consider Storybook for supported web frameworks, on-device stories for React Native, Widgetbook for Flutter or native previews for Compose and SwiftUI. Skip this for backend-only work. |
| Python and Flutter | Small local pilots tested a sample failure and a successful rerun. Full application builds remain project-specific. |
| Node.js, Python, Go, Rust, Java and .NET | [Generate a Dev Container](docs/dev-container.md#consumer-projects) for one or more detected stacks. Privacy Lens ran from a static server without a container. |
| Other languages, databases and infrastructure | Use the planning and review skills. Supply native test, migration and performance results for claims about your system. |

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

**Check the design against the code.** The optional [architecture CLI](docs/architecture.md) maps JavaScript and TypeScript imports, proposes a decision record and checks changes against the owner's reviewed boundaries. In [Privacy Lens](docs/architecture.md#real-regression), it distinguishes browser modules from Node tests and bundled libraries. The dependency graph alone cannot establish Clean Architecture or compliance with SOLID.

The team chooses the architecture. Validate these answers with project tests and [experiments](docs/experiment.md). A design review alone cannot establish production capacity or reliability.

## Harnesses and evals

A [harness](docs/harness.md) runs a controlled scenario and records effects. An eval judges the evidence against a rule. The core uses **deterministic** rules to score fixed evidence. Model responses, human judgments and device measurements can vary.

**In Privacy Lens**, the [tracking tests](https://github.com/OnTimeStack/ots-privacy-lens/blob/34beb0bf67f522b63c6a3835b35f547b7b7efe76/tracking.test.js) feed synthetic detections into the tracker and check which masks survive. The linked revision has 12 project tests across masks, scans and tracking, counted separately from the OTS SDLC inventory. The browser checks reported in the conversation also covered rendering and export.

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
- [Agent comparisons](scripts/rehearse.mjs) use fictional tasks and scripted behavior. They cannot rank live models.
- The [browser exercise](scripts/journey.mjs) needs a separate isolated browser. It checks keyboard use, focus, feedback and layout in a sample booking app. It is outside the default test count.

The [deterministic metric gate](docs/metric-gate.md) compares every scenario with a frozen baseline. A gain on easy examples cannot cancel a failure on a critical one. Missing measurements block a pass.

[Harness methods](docs/harness.md) · [AI evaluation](docs/quality.md) · [Compare agents](docs/benchmark.md) · [Experiments](docs/experiment.md) · [Gradual rollout](docs/rollout.md) · [Rollback](docs/cutover.md)

## Test inventory

<!-- capability results -->
**27 test groups · 733 registered cases.** [Case IDs](tests/cases.json) · [Coverage by group](contracts/capabilities.v1.json)

<details>
<summary>Full test inventory, case counts and platform limits</summary>

All registered cases passed locally on macOS with Node 24.21.0. Each case counts once, even when a group spans multiple files. Pilot observations are dated 2026-12-24.

| Runner and tests | Input | Cases | Constraint |
| --- | --- | ---: | --- |
| [Deterministic metrics](tests/metrics.test.mjs) | Per-case limits and baseline regressions | 16 | Frozen evidence only. No model or network |
| [Documentation governance](tests/documentation.test.mjs) | Reader guidance, links and change coverage | 17 | Local structural checks only. Accuracy needs review |
| [Architecture governance](tests/architecture.test.mjs) | Module evidence and owner decisions | 19 | Static JavaScript and TypeScript checks only |
| [Dev Container](tests/dev-container.test.mjs) | Startup isolation, consumer profiles and write protection | 18 | Offline configuration checks only. No Docker required |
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
| [Host adapters](tests/host.test.mjs) · [workflow.test.mjs](tests/workflow.test.mjs) | Bound events | 35 | Simulated hosts only |
| [Discovery and proposals](tests/discovery.test.mjs) | Approved scope | 39 | Unpriced local drafts only |
| [Adversarial review](tests/review.test.mjs) | Frozen observations | 28 | Trusted independent context required |
| [Effects and comparison](tests/core.test.mjs) | Observed actions | 7 | Independent observer required |
| [Input and telemetry](tests/core.test.mjs) · [inventory.test.mjs](tests/inventory.test.mjs) | Bounded JSON | 10 | Fixed projection only |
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

The guide also covers [Codex, Antigravity and Grok Build](docs/install.md#other-editors). The optional [Model Context Protocol (MCP) tools](docs/install.md#optional-mcp-tools) let your editor run checks on your computer using evidence you supply.

[Offline tour](docs/start.md#run-locally) · [Help](docs/start.md#troubleshooting) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Releases](docs/release.md) · [Notices](NOTICE.md) · [Changes](CHANGELOG.md)
