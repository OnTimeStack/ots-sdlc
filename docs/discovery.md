# Product discovery and proposals

Use [the synthetic scope](../examples/discovery.json), [the contract](../contracts/discovery.v1.json) and [the executable examples](../tests/discovery.test.mjs). The default discovery flow has no dependency on a supplier profile or an approved engineering plan.

## Product and design

Call discover with the existing structured answers and the most consequential uncertainty. Ask for missing material answers only. Start with the smallest useful outcome. A proposed outcome enables the draft offer. Only a complete scope is ready for rendering. Choose one artifact that can change a decision, such as a wireframe for layout, a sequence for integration, an ERD for data, an ADR for a design choice or a threat model for a trust boundary.

Use recommend with a trusted inventory from the host. API-only work bypasses UI setup. For a UI, check a local grant, exact installed and approved versions, renderer, public exports, styles, tokens, stories, deprecations and compatibility. A conflict holds the recommendation for review. Prefer reuse, composition or a focused improvement. A catalog shows states. Tokens, components, accessibility rules and ownership still need explicit decisions.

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
