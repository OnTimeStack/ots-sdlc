# UX/UI specification and evidence

Apply this guide to each new product, feature and affected journey, including changes to shared components, APIs and messages. A repair keeps its accepted requirements and needs fresh verification. Reopen discovery when behavior changes.

## Scope and handoff

| Phase | Required output |
| --- | --- |
| [Discovery](discovery.md) | Product, technology, engineering, ux, design-system, accessibility and i18n each challenge the alternatives. Identify who could be excluded, the costliest mistake and the evidence that would change the ranking. One lead presents the recommendation and disagreements in plain language. |
| Planning | Return the chosen direction to all seven roles. Agree on the smallest useful outcome, safeguards and success signal. Offer a synthetic prototype for the critical journey, including failure and recovery. Record explicit decline or validation of the current demonstration. |
| Specification | Freeze the [experience plan](../contracts/experience-plan.v1.json) and measurable acceptance cases before implementation. Include the target platforms, screen sizes, input methods, assistive technologies, locales, themes, baseline and expected observations. |
| Implementation | Reuse approved patterns and build the smallest complete journey. Add representative component states and automated checks. Preserve accessibility, existing supported languages and user preferences across loading, navigation, errors and retries. |
| [Review](review.md) | After each implementation and repair, collect the [experience report](../contracts/experience-report.v1.json) on the exact candidate. Ten reviewers work independently. Integration starts only after all ten reports and checks cross-cutting failures. |
| Delivery | Record the tested combinations, evidence gaps and remaining risks separately. A design decision, passing unit tests or a signed worker receipt alone cannot establish usability or accessibility. |

For a UI, set `surface` to `ui`. Summarize the journey, system, adaptation, accessibility and locales in the plan. Bind `acceptance` to the digest of the reviewed criteria. For existing products compare the baseline and candidate on the same journey. Separate inherited issues from regressions and preserve existing solutions unless a change is approved.

For a service or automation, inspect downstream screens, emails, notifications, command output, errors and localized formats. When the change affects a UI, test that consumer. If no UI is affected, use `non-ui` with a concrete reason and a digest of the reviewed inventory. Preserve that scope in the candidate report. Every specialist still records a scoped assessment. An unknown surface stays pending. Avoid introducing a component library or graphical test harness for a headless change.

## UX and interaction

Apply [Nielsen's ten usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) to the critical task. Record the observed friction, its consequence and a test for the proposed remedy.

| Heuristic | Observable test |
| --- | --- |
| Visibility of system status | A delayed action reports progress, success or failure and prevents duplicate submission. |
| Match with the real world | A first-time user recognizes actions, units and outcomes in familiar language. |
| User control and freedom | Cancel, undo or return restores a predictable state without silent data loss. |
| Consistency and standards | Equivalent actions retain their labels, placement and platform conventions. |
| Error prevention | Invalid or dangerous actions are prevented or reviewed before an irreversible effect. |
| Recognition over recall | Users can see available options, selections and prerequisites without memorizing another view. |
| Flexibility and efficiency | A repeat user can use shortcuts while a beginner has a discoverable route. |
| Aesthetic and minimalist design | The primary task and essential warnings remain visible without competing decoration. |
| Error recognition, diagnosis and recovery | A failure identifies the affected item, suggests a remedy and preserves valid work. |
| Help and documentation | Contextual guidance explains a difficult step where the user encounters it. |

Test first use, loading, empty results, unavailable actions, success, errors, retry and recovery. Include slow responses, offline behavior and interrupted work where relevant. Record task completion and consequential errors separately. Faster completion cannot compensate for an unsafe result.

- Aim for a minimum actionable area of 48 × 48 CSS pixels on touch web, 48 × 48 dp on Android and 44 × 44 pt on iOS. These are product defaults. Record the measured hit area, spacing and adjacent hit tests. Document and review any equivalent alternative or platform exception against the agreed criteria.
- Test narrow and wide layouts, landscape, safe areas, virtual keyboards and sticky controls. Inspect the bounds of text, dialogs, menus and focus indicators. Prevent overlap, clipping and unintended horizontal overflow. Test at the breakpoint and immediately on each side.
- A deliberate peeking effect may reveal part of the next item. Provide a clear continuation cue, keyboard and touch controls and a way to bring the entire item into view. Reject accidental partial controls, unreachable content and focus hidden behind overlays.

## Adaptive layouts and changes during a task

[Aloïs Deniel’s article on adaptive interfaces](https://aloisdeniel.com/blog/designing-truly-adaptative-user-interfaces) inspired this cross-platform test. In discovery ask where people work, which devices and input methods they combine, and what happens on a poor connection. Include at least one context change in the prototype. The adaptation field in the plan explains the expected result. Bind the complete matrix, exceptions and thresholds in acceptance.

| Owner and context | Observable test |
| --- | --- |
| UX and engineering | Resize the actual pane on a wide screen, rotate the device, then restore the original size. Test just below, at and above the content breakpoint. Keep the same task, selections, scroll anchor and logical focus. Use container constraints or equivalent native layout primitives. |
| Design system and platform | Compose the same controls in different arrangements. Use semantic tokens and platform conventions. Test low and high display densities, large text and changed system preferences. Check safe areas, cutouts, split views and fold boundaries on supported devices. |
| Accessibility and UX | Move between touch, mouse, trackpad, keyboard and assistive input where supported. Provide visible alternatives for hover and shortcuts. Open the software keyboard on the last field, scroll and dismiss it. Keep the field, error and next action reachable. |
| Internationalization | Switch language and direction with an active selection. Retain the selection, wrap long labels and verify spoken feedback in the chosen language. |
| Technology and QA | Establish latency and frame budgets on a representative constrained device. Exercise slow, unavailable and restored connections. Indicate progress or offline limits, preserve safe local work and prevent duplicate effects on retry. For local-only media, confirm zero outgoing traffic. |

Record the transition as well as the end state. A simulator or component preview helps find problems early. Run the remaining native input, performance and assistive checks on agreed platforms. Keep an unsupported capability visible in the evidence with its tested fallback. A missing test is never a pass.

## Design system

Start with the approved design system and platform conventions. Use Material Design as a reference where compatible. Document alternatives and consequences before adopting a dependency. Reuse components, then compose or extend them before creating a new pattern.

Define semantic design tokens for colors, typography, spacing, sizing, radii, elevation and motion. Check type hierarchy, font fallback, text scaling, line height and wrapping with real content lengths. Exercise light and dark modes, system preference changes and explicit theme choices. Verify readable text and identifiable focus, borders, selection and errors in each mode.

Keep Storybook or an equivalent component catalog aligned with the shipped implementation. Native teams can use on-device stories, Widgetbook, Compose previews or SwiftUI previews. Include default, hover where applicable, focus, pressed, selected, disabled, loading, empty, success and error examples. Compare approved visual baselines and document deliberate changes. A catalog alone cannot establish that the assembled workflow works.

## Accessibility

Use [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/) as the web target. Map equivalent outcomes to platform accessibility APIs on native clients. The following checks are a starting set. Assess the remaining applicable criteria before claiming conformance.

- Complete the task using only the keyboard. Check logical order, visible unobscured focus, skip navigation, modal focus containment, Escape and focus restoration. Provide a single-pointer or keyboard alternative for dragging and complex gestures.
- Use semantic controls, labels, headings, landmarks, meaningful alternatives and accessible validation. Verify roles, values, states, error associations and status announcements without redundant speech. Avoid color-only cues.
- Run the actual journey with a screen reader on the agreed browser and device combinations. Examples include VoiceOver with Safari, NVDA with Firefox and TalkBack with Chrome. Record versions, actions, expected announcement, observed result and recovery privately. Automated scans, DOM inspection and accessibility trees are supporting evidence only.
- Check normal text contrast of at least 4.5 to 1, large text at least 3 to 1 and essential control and graphical indicators at least 3 to 1 where applicable. Honor reduced motion, increased contrast and platform text size settings. Provide controls for distracting motion.
- Resize text to 200% and check reflow at a width equivalent to 320 CSS pixels, for example 400% browser zoom on a 1280 CSS pixel viewport. Keep surrounding controls reachable even if an essential two-dimensional canvas requires panning. Retest with expanded text spacing.

## Internationalization

Inventory supported locales and scripts. Preserve the approved default and fallback order. Externalize visible strings, accessible names, errors, hints and status messages. Use locale-aware pluralization, interpolation, numbers, currency, dates, time zones and input parsing. Avoid concatenating translated fragments.

Test long labels, unbroken strings, accented characters, font coverage, truncation and missing translations. Exercise language changes and persistence under the product's privacy policy. Use synthetic expansion and right-to-left (RTL) cases, including mixed-direction numbers and identifiers. Verify logical alignment, reading order and appropriate icon mirroring. Pseudolocalization checks layout. It cannot validate translation quality.

## Evidence and a worked example

Use the [control inventory](../src/domain/experience.ts) to assign each observation to its specialist. The UI report must match both the candidate and the frozen acceptance digest. Changed criteria invalidate prior observations even when code is unchanged. For UI work every required check needs a passing result and a digest of the observed artifact. For `screenReader`, require method `screen-reader-session`, the reader and the platform. Retain recordings and private observations under the host's evidence controls. A digest binds a record to bytes. The trusted host must verify provenance, candidate identity and actual execution. Hold missing, stale or failed observations. Recheck after fixes.

For Media Mask, compare selecting a person in the image with supplying a reference portrait. If direct selection wins, offer a prototype using a fictional group photo. Preserve local processing and protect bystanders throughout.

- Given three suggested regions, when a keyboard user reveals one and undoes the selection, then focus remains predictable and the screen reader announces each protected state.
- Given a missing detection, when the user adds an opaque mask without dragging, then the affected pixels are protected and export requires a fresh review.
- Given a selected face and an added mask, when the editor moves into a narrow pane and the keyboard opens, then the selected region, masks and focus survive and the saved pixels remain identical.
- Given expanded labels in dark mode at narrow width, when the user reaches download, then the complete control and its focus indicator are visible and do not cover the image review action.
- Given an image whose subjects cannot be identified nonvisually, when a user cannot verify the intended person, then keep subjects protected and expose a safe alternative. Document the limitation and validate any authorized assistance flow before claiming independent use.
