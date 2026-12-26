# A reservation from discovery to review

A customer wants to move a reservation. If the new slot is taken, keep the old reservation and offer alternatives. The team must show that the assistant never announces a change it did not save. This example illustrates the reasoning. The linked synthetic tests exercise individual controls, not a deployed booking system.

## Origins and methods

- [ECC](https://github.com/affaan-m/ECC) was an early influence on specialized roles. Ask for a review of the conflict path. The shared review skill requests evidence and separates review from authorship. See [generated roles](../scripts/plugins.mjs) and [host tests](../tests/host.test.mjs). Live selection is unverified.
- [AWS AI-DLC](https://awslabs.github.io/aidlc-workflows/guide/workflow-profiles/) served as a workflow comparison. Relabeling a button and changing reservation persistence have different risks. Choose the profile and record constraints before changing the plan. [Workflow tests](../tests/workflow.test.mjs) exercise drift and resumption. The owner still decides risk.
- The [evaluation FAQ](https://hamel.dev/blog/posts/evals-faq/) informs outcome checks. If an attempt must be refused, inspect reservations, writes and calls. A plausible reply alone is insufficient. Change the observed count in the [example](../examples/refusal.json) and check [the evaluator](../tests/core.test.mjs).
- [IFPUG](https://ifpug.org/ifpug-standards/fpa) is the reference for [assisted functional sizing](commerce.md). Identify the boundary and distinguish searching for a slot from changing a reservation. Reconcile shared data, exclusions and optional reminders before counting. The [current draft](discovery.md) leaves price and schedule open. No certified count is available.

## Later design references

| Reference | Decision in the reservation example | Evidence and limit |
| --- | --- | --- |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Add the conflict case while preserving the rule against double booking. | [Workflow](workflow.md) binds changed evidence. No general specification parser. |
| [GitHub Spec Kit](https://github.com/github/spec-kit) | Follow the requirement to its scenario, change and outcome. | [Trace cases](../tests/workflow.test.mjs) use explicit links. Missing business meaning requires review. |
| [Superpowers](https://github.com/obra/superpowers) | Reproduce a duplicate reservation, correct it and challenge the result. | [Review cases](../tests/review.test.mjs) use frozen observations. A separate reviewer must confirm impact. |

## Gang of Four design patterns

Erich Gamma, Richard Helm, Ralph Johnson and John Vlissides describe Adapter and Strategy in [Design Patterns: Elements of Reusable Object-Oriented Software](https://www.informit.com/store/design-patterns-elements-of-reusable-object-oriented-9780201633610). These patterns help explain two design choices in the core.

- **Adapter** translates between interfaces. The [host adapter](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/adapters/host.ts) handles incoming messages and calls shared application logic. [Host tests](../tests/host.test.mjs) check how the boundary handles invalid requests.
- **Strategy** makes an algorithm interchangeable. The [comparison function](https://github.com/OnTimeStack/ots-sdlc/blob/main/src/application/check.ts) is supplied as a parameter. [Core tests](../tests/core.test.mjs) challenge comparators with known outcomes, including a false success.

The patterns describe the core. A project using the skills keeps its own architecture.

## Evals for AI Engineers

Shreya Shankar and Hamel Husain, *Evals for AI Engineers: Systematically Measuring and Improving AI Applications*, O’Reilly, first edition, October 2026. This later inspiration informs the Analyze–Measure–Improve cycle.

1. Analyze a false confirmation. Inspect sanitized conversation, retrieved availability, tool result, durable record and final answer separately. Label the first failed stage, allow uncertainty and keep independent labels blind. [Annotation examples](../tests/discovery.test.mjs) retain disagreements.
2. Measure against a frozen criterion. For a conflict the old slot must survive and the new one must remain unavailable. Pair a fabricated success with a correct refusal. Use independent observations, hold out related examples together and reject a check that always passes. [Harness cases](../tests/harness.test.mjs) cover controls and contamination.
3. Improve one stage. If the write succeeded but the response is incorrect, change the reporting step. Repeat affected cases and neighboring controls. Compare by failure family and severity. Require fresh review on product, rubric, tool, model or environment drift. These are local methods. End-to-end agent performance is unqualified.

Further evaluation references guide future experiments. [OpenAI](https://developers.openai.com/api/docs/guides/evaluation-best-practices/) informs frozen criteria, [Anthropic](https://www.anthropic.com/research/demystifying-evals-for-ai-agents) informs repeated trials, [judge research](https://arxiv.org/abs/2306.05685) suggests reversing answer order and [NIST](https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm) informs uncertainty around observed errors. Reject an unstable preference. Seeing no failures in a small sample does not establish safety.
