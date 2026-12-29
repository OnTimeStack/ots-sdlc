# Website discovery and acceptance

Apply this guide to new sites and changes affecting routes, content, rendering, navigation, metadata, localization or access. Include downstream pages affected by changes to an API, CMS or shared template. Keep the [UX/UI checks](ux-ui.md) and the existing 25 specialist assignments. The same specialists own the website checks within their respective phases.

## Discovery and planning

Inventory each affected page group and locale. Identify the audience, the question a visitor needs answered, the intended action and which information may leave the product. Record the expected exposure of every group before proposing optimization.

| Exposure | Required behavior |
| --- | --- |
| Indexable | Public, useful content intended for discovery. Confirm the preferred URL and the intended crawler policies. |
| Excluded | Public content intentionally excluded from search. Verify a [noindex directive](https://developers.google.com/search/docs/crawling-indexing/block-indexing) in the rendered page or response headers. Allow the intended crawler to read it. Omit the URL from search sitemaps. |
| Private | Enforce access control on the page and its data, files and APIs. An anonymous request must reveal no protected content. Keep private information out of public caches, previews, structured data and sitemaps. |
| Local | Keep local assets and user input on the device. Verify the serving boundary and absence of unintended outbound requests. Exclude local routes from public discovery artifacts. |

Treat unknown exposure as unresolved. For non-web work, record the reason and reviewed inventory showing that no website is affected. Preserve private access even on a site with a public landing page. Neither robots directives nor an obscure URL protects a secret.

During planning, offer a synthetic preview of the page, its answer and a likely search snippet. Include a negative example of information that must stay private. Freeze the page and locale inventory, acceptance criteria, crawler decisions, Lighthouse budgets and representative test data before implementation. A preview cannot predict the snippet a provider will display.

## Implementation and independent review

- **Technical SEO.** Technology plans the rendering and discovery strategy. Platform compares actual responses and rendered HTML with the plan. For indexable pages verify successful HTTP status, crawlable links, meaningful titles, headings and descriptions, canonical URLs, redirects, sitemap coverage and reciprocal language alternatives where applicable. Check error routes for misleading success responses. Follow [Google Search Essentials](https://developers.google.com/search/docs/essentials).
- **Answer engine optimization (AEO).** Product defines the questions and acceptable answers per locale. UX checks that visitors can find a direct, accurate answer in visible text, understand its limits and reach the next action. Test the question against the page without relying on a search provider.
- **Generative engine optimization (GEO).** Engineering plans how facts and sources survive rendering. Documentation verifies consistent names, claims, units, dates, scope and links to primary evidence. Check that a passage quoted outside its section retains essential qualifications. Where structured data is appropriate, verify that it matches visible content and follows [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies). Avoid invented endorsements and hidden content for bots.
- **Exposure and language.** Security verifies the access boundary and checks search crawling, user-initiated retrieval and model training permissions separately against the approved policy. Consult [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots) for provider-specific distinctions. Never expand permissions automatically. Internationalization checks local intent, terminology and equivalent answers across supported languages.

Apply discoverability checks to indexable groups. For excluded, private and local groups, verify the intended limits and any visible answers within their permitted context. Use [Google's AI features guidance](https://developers.google.com/search/docs/appearance/ai-features) when evaluating search eligibility. Ranking, indexing, generated answers and citations remain external outcomes. No special AI file or provider invocation is required to demonstrate local acceptance.

## Lighthouse and delivery

QA runs [Lighthouse](https://developer.chrome.com/docs/lighthouse/overview) locally on each scoped web page in each locale. Use a reproducible build, synthetic content and an isolated test session. Pin browser and audit versions, device profiles, throttling and cache conditions. For private pages verify that the authenticated test reached the intended content and test anonymous denial separately. Keep raw reports and sensitive URLs in protected storage.

1. Collect three independent mobile runs and three desktop runs per page. Retain every report. Keep failed or incomplete runs visible.
2. For each page, locale and device profile, compare median performance and the minimum accessibility and best-practices scores with the project's frozen thresholds. Gate the minimum SEO score only for indexable pages. Never average a failing profile away.
3. Review individual findings. A passing accessibility score still requires keyboard and real screen reader evidence. Document inherited debt separately and reject new regressions against agreed criteria.
4. After each implementation or repair, bind fresh observations to the candidate and approved plan. Integration checks all required reports, exposure boundaries and unresolved findings. Hold delivery on missing, stale or failed evidence. Report deployed behavior and provider observations separately when authorized and available.

## Acceptance examples

- Given a public Media Mask guide and a local editor, when examining public discovery artifacts, then only the guide is eligible and no user image, filename or download URL appears.
- Given a localized page that promises local processing, when checking its answer and structured data, then both match the observed data flow and disclose the same limitations.
- Given a passing desktop report, when a mobile run is missing or a private page redirects to sign-in during the audit, then QA withholds acceptance.

## Host integration

The UI [plan](../contracts/experience-plan.v1.json) includes a website object. For native-only work set kind to non-web and repeat the reviewed reason and inventory digest in the [report](../contracts/experience-report.v1.json). For a website set kind to website. Pin the inventory and policy digests, exact Lighthouse version and integer budgets from 1 to 100 for performance, accessibility, bestPractices and seo. Record one entry per representative page group and locale. Bind visibility and target (the SHA-256 of the exact canonical loopback test URL) to that entry. Review inventory coverage independently, including shared templates.

The report repeats the inventory, policy and ordered page identities. For each page supply exactly the [controls for its visibility](../src/domain/website.ts) as checks with a pass result and an artifact digest. For structuredData document the applicability decision even when no markup is appropriate. Include six runs. The trusted host must inspect the protected originals and recompute their digests before signing. The supervisor checks the submitted evidence structure, bindings and budgets. Digests alone cannot attest to a browser session or the truth of a claim.

Use the [trusted preview collector](collector.md) for supervised changes. The host sends the partial native observations and the observer supplies the runs and screen reader evidence. Review the [screen reader coverage](voiceover.md) and check remaining journeys independently. The standalone [report adapter](../scripts/lighthouse.mjs) can inspect a local report from standard input with a profile and exact loopback URL. Its projection alone cannot satisfy review.
