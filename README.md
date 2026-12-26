<img src="docs/mark.svg" width="78" height="78" alt="OTS SDLC delivery cycle">

# OTS SDLC

OTS SDLC gives founders, developers and product teams a shared way to build and improve software with AI throughout the *software development life cycle* (SDLC). Its skills guide your AI assistant as you explore a user problem, prototype solutions, estimate scope and cost, and compare architecture options. Trying ideas early helps you decide what’s worth building before investing in implementation.

Whether you’re launching a product, extending an existing system or fixing a bug, OTS SDLC helps your team apply consistent engineering standards. It connects requirements to code and tests, guides adversarial reviews and uses repeatable checks to flag risks before release. After launch, you can assess whether the change helped users and turn incidents into regression tests to prevent repeat failures.

**Public beta 0.2.0-rc.8** · [MIT](LICENSE) · [Workflow](#workflow) · [School example](#a-face-blurring-app-for-schools) · [Stack](#stack-and-engineering-coverage) · [Architecture](#architecture-and-design-patterns) · [Harnesses and evals](#harnesses-and-evals)

## Workflow

Describe the outcome you need in your own words. Your editor can select a skill when it supports automatic routing. Five skills guide the first five stages. In Learn, the team brings findings back to discovery or planning.

![Discover → Plan → Implement → Review → Deliver → Learn. Feed new findings back into discovery.](docs/workflow.svg)

**New product?** Start with discovery. **Changing a feature?** [Plan](#2-plan) what must stay compatible. **Bug?** [Reproduce it](#3-implement). **Pull request?** [Review the change](#4-review). **Incident?** After containment, [prevent a repeat](#6-learn).

### A face-blurring app for schools

Imagine a Brazilian school showing a parent a photo of an incident. Staff need to protect the identities of children who should stay out of view. Brazil's [Child and Adolescent Statute, Article 17](https://www2.camara.leg.br/legin/fed/lei/1990/lei-8069-13-julho-1990-372211-normaatualizada-pl.html) protects children's image and identity. The school is considering face blurring as one safeguard.

This fictional conversation illustrates the skills in this source tree. Installed versions and editor behavior may differ. No school app was built or tested here. Use only fictional data in chat because your editor may send context to its provider.

#### 1 Discover

**You**

```text
A parent wants to see what happened at school. Could we make a web app
that blurs faces in photos or videos? Maybe we could upload pictures
of the people who should stay visible. Where do we start?
```

**AI**

```text
Does the parent need a copy, or could the school show it to them in
person?
```

**You**

```text
We can show it at school. Sometimes one photo is enough.
```

**AI**

```text
Who decides which children the parent may see?
```

**You**

```text
School staff check who can view the image and which children can appear.
It could be more than one.
```

**Behind the scenes** · `ots-discover` clarifies the [goal](docs/discovery.md). Can the viewer understand the incident while everyone outside the approved group stays unidentifiable? The team still needs to check its authority to show each image.

#### 2 Plan

**You**

```text
We have a small budget. What's the simplest version we could try?
Photos must stay on the school's computer.
```

**AI**

```text
For a first version, try one photo with no downloads. We could process
it in the browser to avoid a processing server. We need to test that on
the school's computers. For the screen, which option feels easier?

A. Staff open extra reference photos on the device. The app suggests
   matches for staff to verify.
B. The app finds faces in the incident photo. Staff select one or more
   directly, without extra photos.
```

**You**

```text
B. Let us undo a mistake and see exactly what the parent will see first.
```

**AI**

```text
Let's cover the whole photo and reveal only selected areas. Someone
else could still appear inside one of those areas. Staff should check
the exact result before anyone sees it.

Would you like a clickable HTML prototype with fictional faces?
```

**You**

```text
Yes. Make it look like the real app so we can try it here.
```

![Staff select B from three face candidates. The supervised preview reveals only B and hides the selection controls.](docs/face-selection.svg)

**AI, after the mockup is ready**

```text
Try selecting two people, undo one choice and switch to the family view.
What would you change?
```

**You**

```text
Make it easier to tell which screen the family will see. Let me try it
again before we build it.
```

**Behind the scenes** · `ots-plan` defines the minimum viable product (MVP) and an [acceptance test](docs/workflow.md). Select B and C, undo C and verify that only B remains visible. Test missed faces too. If the project uses [Storybook](docs/discovery.md), prototype those states with fictional data.

<details>
<summary>How would we test a 100% client-side MVP cheaply?</summary>

**First, review the interface.** With permission, the assistant can create an interactive HTML file using fictional faces and simulated detection. Open it locally, try the normal and error states, request changes and approve the revised interactions. This approves the design only.

**Then test feasibility.** Use a working detector on the target browser. Keep incident data on the device. Count hosting and model download costs even without a processing server. Agree on limits before running the tests. The example below uses a fictional two-second preview target.

| Question | Evidence to collect before approving the MVP |
| --- | --- |
| Is it usable? | Measure startup, preview time and peak memory on the slowest target device with the largest agreed synthetic photo. Repeat cold and warm runs. |
| Does data stay local? | Test offline after setup and online. Force an error, close the session and reconnect. Check network traffic, analytics, crash reports, queued uploads, logs, caches and storage for media, thumbnails or face data. |
| Can staff control access? | Walk through authorization, preview and session close. Check whether the school requires centralized access controls or audit records. |

Carry all three checks into [review](#4-review). Keep any unavailable measurement open.

</details>

<details>
<summary>From scope to proposal</summary>

A **function point (FP)** measures software functionality much as a square metre measures area. [Measure the agreed scope](docs/commerce.md) before asking for a price per point and currency. You can revise the rate or leave the proposal unpriced. Estimate a delivery range only with comparable team hours per point and available capacity.

The [discovery library](docs/discovery.md) can generate neutral or branded DOCX and PDF drafts from approved fields. Separate private notes from client content. List supervised photo viewing as included and price video separately only if requested.

</details>

#### 3 Implement

Staff have approved the revised design. The team is testing a detector with synthetic images in the [selected project](docs/host.md#choose-a-project). The first implementation diverges from the design. It hides only detected faces.

**You**

```text
What if it misses someone? Please fix that in the preview.
```

**AI**

```text
I'll try it with made-up images first. I'll check that the right people
stay visible and everyone else stays hidden. I also recommend a Dev
Container so the team can repeat the tests with the same tools. You
won't need it to view a photo.
```

**AI, after the simulated test**

```text
The first test showed a face outside the selection. I changed the
preview to start fully covered and reveal only the selected areas.
The missed-face and undo tests now pass for these examples.
```

**Behind the scenes** · `ots-implement` guides the fix. The project's **harness** simulates a missed detection and captures the output. An **eval** compares it with an independently prepared image. It checks both visible and hidden areas so a blank screen cannot pass.

<details>
<summary>What does a Dev Container add?</summary>

A [Dev Container](docs/dev-container.md#consumer-projects) gives developers a repeatable environment based on the project's stack. The assistant can suggest one and flag missing versions. Creating a configuration requires approval and the separate command-line tool. The container does not block network access or replace testing on the school's devices.

</details>

#### 4 Review

**You**

```text
Can we try it on our slowest computer? I want to see what a parent would
see.
```

**AI**

```text
Let's run the app locally. Please try selecting two people, undo one
selection and open the family view. Can you tell what happened? Can you
get back to the staff controls without permission?
```

**You**

```text
I can tell what happened. It takes too long to open, though. I can
also see someone else in a reflection.
```

**Behind the scenes** · `ots-review` revisits the [MVP criteria](#2-plan) on the same build. The team runs automated checks and a staff member tries the actual local app. These results are illustrative.

| Planned check | Simulated finding | Decision |
| --- | --- | --- |
| Speed and memory | On the slowest device, cold previews took 4–6 seconds against the two-second target. Warm runs passed. Startup and memory stayed within the agreed limits. | Fail. Profile model loading and detection separately. |
| Data stays local | Offline viewing worked. Online, error and reconnect tests found no incident data in traffic, queues, logs or storage after close. | Pass for the tested paths only. |
| Access and visibility | Back navigation stayed locked, but the staff tester spotted a reflection inside an approved region. Session expiry remains untested. | Block viewing. Fix the leak and test expiry. |

**AI**

```text
Keep viewing blocked. Test the reflection fix first. Then compare a
smaller detector with manual selection and repeat the speed and privacy
checks. Processing photos on a server might help slower devices, but
photos would leave the computer. Only explore that option if the school
changes its rule and approves a new privacy and cost assessment.
```

**AI**

```text
I also recommend a human check before every viewing. Have an authorized
staff member verify the recipient and approve the exact final photo. If
you add video, have them watch the entire processed clip, checking
transitions, reflections and audio. Keep uncertain frames covered and
audio muted by default. Block viewing until approval and require another
review after any edit.
```

#### 5 Deliver

**You**

```text
Can we use it tomorrow?
```

**AI**

```text
No. Fix the reflection and slow preview, test session expiry and repeat
the local walkthrough.
```

**Behind the scenes** · `ots-deliver` summarizes release blockers. Approving the app never approves an individual photo or video.

<details>
<summary>What should the team monitor during a pilot?</summary>

**After the blockers are resolved**, agree on limits, sample size and a review window before a pilot. The school runs these checks locally. Keep only approved aggregate counts and timings on the device. Exclude media, identities, raw events and session recordings.

| Signal | Who checks it and what happens |
| --- | --- |
| Unauthorized reveals, transfers or retained copies | Staff stop viewing on any confirmed incident. The team investigates before resuming. |
| Lost monitoring or missing observations | The pilot owner pauses expansion until coverage returns. Missing counts never mean zero incidents. |
| Preview time, memory and failed previews per attempt | Developers check the slowest supported device against agreed limits. Try manual selection if detection is too costly. |
| Understood incidents per eligible trial and false blocks per safe preview | Staff review both rates together. A privacy fix that hides the event needs redesign. |

The [rollout library](docs/rollout.md) evaluates supplied signals in local rehearsals. The plugin installs no monitoring, sends no alerts and changes no deployment.

</details>

#### 6 Learn

**You**

```text
Cropping hid the reflection, but now we can't tell what happened.
```

**AI**

```text
Try masking the reflection within the selected area. Repeat both
checks with fictional photos. Can staff still understand the incident?
Is anyone else identifiable? Keep viewing blocked until all checks pass
and the school approves the result.
```

**Behind the scenes** · Bring a sanitized [lesson](docs/incident.md) to the next `ots-plan` session. Add the reflection and a safe image to the regression tests. Track repeat leaks and unnecessary blocks. The plugin does not save the conversation as project memory.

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
| Node.js, Python, Go, Rust, Java and .NET | [Generate a Dev Container](docs/dev-container.md#consumer-projects) for one or more detected stacks. [See the example](#3-implement). |
| Other languages, databases and infrastructure | Use the planning and review skills. Supply native test, migration and performance results for claims about your system. |

### Architecture and design patterns

Use the assistant to [compare designs](docs/discovery.md) for a new product or [review changes](docs/review.md) against an existing system's constraints. Ask for alternatives, trade-offs and a way to test each important assumption.

| Area | Questions to answer before committing to a design |
| --- | --- |
| Boundaries and maintainability | Which parts change independently? Can the family viewer work without access to the original or staff controls? |
| Design patterns | Would an Adapter isolate a detector library? Would Strategy simplify switching between manual and automatic selection? Compare [GoF patterns](docs/inspirations.md#gang-of-four-design-patterns) with the simplest working design. |
| Scalability, performance and cost | What grows with image size, video length or concurrent users? Measure latency, memory, throughput and cost at expected and peak load. |
| Observability | Which metrics, logs and traces reveal slowdowns or failures? Who responds to alerts? Exclude incident data and test what happens when signals disappear. |
| Resilience and recovery | What happens on timeout, crash or loss of connectivity? Bound retries, prevent duplicate actions and test recovery with the image still protected. |
| Security and privacy | Where does data travel, who can see it and when is it removed? Compare browser, server and hybrid options against those constraints. |
| Compatibility and deployment | Can old and new clients coexist during a migration? Test contracts, staged rollout and rollback before replacing the current version. |

The team chooses the architecture. Validate these answers with project tests and [experiments](docs/experiment.md). A design review alone cannot establish production capacity or reliability.

## Harnesses and evals

A [harness](docs/harness.md) runs a controlled scenario and records effects. An eval judges the evidence against a rule. The core uses **deterministic** rules to score fixed evidence. Model responses, human judgments and device measurements can vary.

Suppose the [school app](#3-implement) reports that it blocked a photo upload. Did anything leave the device? The team's browser test checks the reason for the denial and independently counts calls, writes, reservations and disclosures. Here the reason matches the privacy rule in all three cases. The core scores the supplied evidence through the command line or the optional [`ots_check` tool](docs/install.md#optional-mcp-tools). Neither monitors the browser.

![The app reports a blocked upload. With the correct denial, zero side effects pass (CLI exit 0). One disclosure fails (exit 1). Clean results from an older build are unknown (exit 2).](docs/upload-evaluation.svg)

A disclosure is a critical failure. If the evidence is stale, rerun the test on the current build. The team decides how to respond and sets up its own [pilot monitoring](#5-deliver).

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

[Harness methods](docs/harness.md) · [AI evaluation](docs/quality.md) · [Compare agents](docs/benchmark.md) · [Experiments](docs/experiment.md) · [Gradual rollout](docs/rollout.md) · [Rollback](docs/cutover.md)

## Test inventory

<!-- capability results -->
**24 test groups · 681 registered cases.** [Case IDs](tests/cases.json) · [Coverage by group](contracts/capabilities.v1.json)

<details>
<summary>Full test inventory, case counts and platform limits</summary>

All registered cases passed locally on macOS with Node 24.21.0. Each case counts once, even when a group spans multiple files. Pilot observations are dated 2026-12-24.

| Runner and tests | Input | Cases | Constraint |
| --- | --- | ---: | --- |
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
