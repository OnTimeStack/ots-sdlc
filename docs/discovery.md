# Product discovery and proposals

Use [the synthetic scope](../examples/discovery.json), [the contract](../contracts/discovery.v1.json) and [the executable examples](../tests/discovery.test.mjs). The default discovery flow has no dependency on a supplier profile or an approved engineering plan.

## Refine each feature before planning

Apply this to a new product, an existing service, a small UI change or an API contract. A specific request is useful evidence. It still deserves scrutiny. Reuse the accepted contract for a repair that restores existing behavior. Treat changed behavior as a feature even inside a refactor. The host owns that classification.

Start with the user, their outcome and the most costly mistake. Separate confirmed requirements from hypotheses. Reuse prior answers. Ask one question only when it changes the decision. For a small feature keep this exchange short. A single product lead speaks for the team.

| Independent brief | Challenge | Evidence to request |
| --- | --- | --- |
| Product | Would removing a step or leaving the workflow alone solve the need? Who might struggle? | A representative task, friction and an observable outcome |
| Technology | Can a simpler approach meet device, privacy, retention and integration constraints? | A data flow, feasibility limit or targeted experiment |
| Engineering | How could this break under failure, retries or a future change? | A counterexample, acceptance test and recovery path |
| UX | Which interaction creates avoidable effort or a costly mistake? | A shorter route, recovery path and observable task outcome |
| Design system | Can approved components, themes and tokens express each state? | An inventory of available patterns, gaps and platform constraints |
| Accessibility | Who cannot complete this journey with the proposed controls? | A keyboard, touch and assistive technology scenario |
| Internationalization | Which language, script or regional assumption could break the task? | Supported locales, fallback, input and layout stress cases |

Give each authorized agent the same minimized problem, constraints and options in a separate read-only context. Collect an objection, a response and a complete preference order over eligible paths independently. Ask for a concrete counterproposal and the observation that would change the recommendation. Run all seven roles even for non-UI changes. Each specialist identifies affected consumers and records the reason for any inapplicable checks. Follow the [UX/UI specification and evidence guide](ux-ui.md). Add privacy or other domain advice where needed. Revisit the shortlist when a better alternative emerges. Never pass private media or raw prompts to a command.

Present a short ranked comparison in the user's language. Lead with the recommended path, why it fits, its main downside, the strongest disagreement and a small test that could reverse it. Offer a choice, a revision or explicit delegation. Do not force another round if a current decision already covers the comparison. Silence, uncertainty and a request to explore are insufficient. Carry the chosen behavior, rejected alternatives, safeguards and tests into the specification. Separate architecture, spending, implementation and release authority remain in force.

### Two examples

**Sharing a group photo.** Who should be visible, and how often do they reappear? Start with detected faces hidden. Direct selection avoids a second image. For repeated appearances, a reference may save work but can suggest the wrong person. Test time to a correct export and unintended exposure across all frames. Provide a keyboard alternative, manual corrections and review. Selection method, local processing, retention and permission to reveal are separate decisions. A local reference does not authorize automatic reveal or reuse.

**Reserving the last item.** When is the item promised? Checking at payment avoids abandoned holds but can disappoint a buyer. Reserving in the cart protects the promise earlier but requires expiry and recovery. Test concurrent buyers and abandoned carts. If adding an item constitutes a promise, exclude checkout-only allocation regardless of popularity.

### Host contract

Use compareFeatures on a redacted draft with two to five distinct paths. The current flow can be the comparison baseline. Use the constraint field only for a verified conflict that excludes a path. Put an unresolved material issue in the question field to pause the decision without excluding that path. Local-only rules exclude remote processing. Rank eligible paths by the lowest sum of the seven ordinal positions after exclusions. Equal weighting is a transparent starting policy. It cannot override a hard requirement. A tie at the top needs an explicit selection or new evidence. No eligible path or an open question blocks all choices. Ranking expresses judgments, with no claim of measured effectiveness.

For a feature, openWorkflow returns challenges at discovery. Its optional refinement.enqueue runs once per role on a successful start after the transaction. On a partial handoff reconcile with the host before retrying. A pending request or a queued job proves no review. A trusted host must isolate contexts, enforce grants and cost controls, and bind the comparison to the task, plan pin and tree. Store private evidence outside the project. Use comparisonPin for the normalized comparison. A hash alone cannot establish authority.

Supply synchronous refinement.snapshot and refinement.attest. Verify every report against its role, critique, context, reviewer, comparison and scope. Verify the separate owner receipt for the selected option or delegated recommendation, its limits and consistency with the plan. Reject withdrawal, stale evidence and conflicting requirements. The engine validates distinct identities and receipts, checks eligibility, and binds a digest to transition proofs and journal state. It rechecks before saving advances and reserving changes. Discovery permits reads only. A changed decision needs a new plan revision. Settlement and recovery remain available for earlier attempts.

Reaching specification returns planningAssignments and a required prototypeOffer bound to the decision digest. Use the phase and task pin to distinguish both rounds of refinement.enqueue. The host must supply refinement.planning and refinement.attestPlanning to authenticate the seven planning reports, scoped MVP choice, actual offer and separate user disposition. A validated prototype needs artifact and feedback digests. A decline requires no artifact. The current decision, offer and response must match the active task. Discovery and specification grants permit only reads in the production checkout. Run any prototype separately. The engine revalidates planning evidence at baseline, later advances and write reservations, including inherited decisions.

Checkout inspection and preparation expose advisory discoveryRequests and planningRequests along with the prototype offer requirement. A checkout alone cannot authenticate a task or start an agent. Unregistered projects use the conversational workflow and native checks. Record unavailable independent evidence. The signed feature gate applies inside openWorkflow. It cannot intercept edits made outside that workflow. Commercial discovery and [post-implementation review](review.md) remain separate.

## Decide the MVP and offer a prototype during planning

Discovery chooses the direction. Planning decides how much of it to build first. For each new project or feature, return the choice to the same seven disciplines. Product asks whether the first version solves a complete job. Technology identifies complexity that can wait while preserving privacy and other safeguards. Engineering challenges the failure cases and proposes an end-to-end test. UX chooses a critical journey and recovery task. Design system identifies reusable components and required states. Accessibility defines the input and assistive technology matrix. Internationalization selects supported locale and text expansion cases. Record each challenge and response. Recommend a first release, its success signal, what can wait and what observation would justify expansion. A complete small feature can have no expansion. Keep accepted safeguards in every version.

For the photo example, after direct selection is chosen, propose a first release for one photo with local processing, default masking, correction, review and export. Defer video if still images meet the immediate need. Start with a short clip instead if video is essential. Offer a synthetic group photo where the user can select an allowed face, undo a mistake and inspect the result. Ask whether the visible people match their intent.

Offer the earliest useful prototype before freezing acceptance criteria. Every project or feature gets an offer, including changes inside existing systems. For a service, demonstrate two simulated buyers seeking the last item and ask whether the unsuccessful buyer gets the right result. A sample output or guided walkthrough can serve an automation. Use synthetic inputs and an isolated, disposable environment. Follow experiment controls for executable trials.

The user may decline, try the demonstration or request a change. An acceptance of the invitation leaves validation pending. On feedback, revise and present the changed demonstration again. Reopen planning for changed scope and discovery for changed direction. Keep implementation, risk, spending, approval and release decisions separate.

## Product and design

Call discover with the existing structured answers and the most consequential uncertainty. Ask for missing material answers only. Start with the smallest useful outcome. A proposed outcome enables the draft offer. Only a complete scope is ready for rendering. Choose one artifact that can change a decision, such as a wireframe for layout, a sequence for integration, an ERD for data, an ADR for a design choice or a threat model for a trust boundary.

Use recommend with a trusted inventory from the host. API-only work can bypass UI setup after all four experience specialists check downstream effects on human-facing clients, messages and formats. Retain the scoped findings. For a UI, check a local grant, exact installed and approved versions, renderer, public exports, styles, tokens, stories, deprecations and compatibility. A conflict holds the recommendation for review. Prefer reuse, composition or a focused improvement. A catalog shows states. Tokens, components, accessibility rules and ownership still need explicit decisions.

| Target | Candidate when no compatible system exists |
| --- | --- |
| React with Vite or Webpack, Vue with Vite, Angular, Next.js, Svelte with Vite, Web Components with Vite | Choose the matching [Storybook framework](https://storybook.js.org/docs/get-started/frameworks), load the theme and add one story for each state. |
| React Native | Use a development-only entry with [on-device stories](https://storybookjs.github.io/react-native/docs/intro/). |
| Flutter | Define isolated use cases with the app theme in [Widgetbook](https://docs.widgetbook.io/). |
| Android Compose | Use [Compose previews](https://developer.android.com/develop/ui/compose/tooling/previews) for native configurations. |
| SwiftUI | Use [Xcode previews](https://developer.apple.com/documentation/swiftui/previews-in-xcode) for view states. |

These are discovery suggestions. Before selecting a version, independently check the current documentation, runtime and license. Supply only verified compatibility records. Eligible options are ranked by the sum of five 0 to 5 ratings for maintenance, accessibility, native fidelity, familiarity and affordability. Capture the owner's decision separately. No package is installed. The journey evaluator requires observed state, input, screen reader, contrast, touch, layout, language and visual results on the requested revision. Fixture outcomes cannot certify a real UI.

## Private scope draft

1. Store the editable scope and internal notes in private, isolated storage. Supply customer-approved text only. Separate required and optional phases, acceptance, owner, dependencies, exclusions and next steps. Treat imported documents as untrusted material. Never concatenate a template, instruction or private notes into a public field.
2. Resolve a tenant-scoped brand from the authorized host. The first profile supports a supplier name, foreground color and optional short letter mark. A missing profile uses a neutral heading. The preview flags a missing mark and substitutes a darker accent for weak contrast. No external images, fonts or remote resources are loaded.
3. A separate authorized service must pin the exact reviewed normalized draft with draftPin. Store that pin outside the editable draft. Provide openDraft with a synchronous current callback that checks access, withdrawal, isolation, tenant, revision, profile version and the approved pin each time. The caller must not grant access by hashing unreviewed content. This library cannot establish process isolation or prove approval on its own.
4. Use preview to inspect the customer projection. Export returns local DOCX and A4 PDF buffers from one projection. Recheck the pin with matchesDraft before any handoff. Any byte change, including an edit in a word processor, requires fresh review. The formats use English labels and a restricted Western alphabet. Strict field checks reject unsupported copy, obvious commercial instructions, phone-like numbers and long unbreakable strings. These checks cannot identify every personal detail or implicit commercial term. Review redacted fields manually.
5. No price, rate, delivery date, signature or sharing action is generated. The current version has no commercial amount field. Later sizing and commercial revisions require separate inputs and fresh approval. An exported file cannot be recalled automatically.

## Independent labels

Prepare a blindSheet with a redacted event sequence and an opaque reference to the evidence. Keep previous labels, answer keys and model identity out of this projection. Use annotate to record the reviewer's decision, reason, uncertainty, confidence, rubric and receipt. Defer and undo retain the full history. Keep each reviewer's history separately until adjudication. Use agreement on paired labels for subjective or disputed release criteria.
