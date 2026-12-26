# Documentation governance

## P29 acceptance and scope

Help readers understand a product before installing it. Keep the first contact short and link to operational details, decisions, limitations and evidence. Document observable behavior as it changes. Do not prescribe a stack or require unrelated sections.

| Given | When | Then |
| --- | --- | --- |
| A small guide with no software | Inspect it | Check the introduction and navigation without imposing application setup |
| A browser project with several entry points | Audit the guide | Check access to each entry, setup, limitations, privacy where files are selected and verification |
| A changed implementation and a trusted earlier inventory | Compare documentation | Identify changes that need review without silently treating unrelated edits as evidence |
| Untrusted project files | Check links or examples | Stay inside the project, avoid executing examples and withhold a pass on incomplete inputs |

Implementation scope includes a local Markdown reader, documentation rules, a snapshot contract, CLI, shared editor guidance, package checks and an opt-in regression against a public example.

## Use it in a project

From the project root, run the trusted CLI against a stable local checkout. No account, model or network is needed.

```sh
ots-sdlc documentation
```

1. **Discover** who will read the guide, what they need to accomplish and what could go wrong. Check the baseline before changing code.
2. **Plan** which instructions, decisions, examples and acceptance criteria will change. Agree on manual checks for claims such as privacy, performance or browser support.
3. **Implement** the smallest useful update beside the behavior. Link details from the README. Link modules from the relevant guide to make the relationship explicit.
4. **Review** the structural report and the diff. Try the documented workflow in a clean, isolated environment after inspecting the commands. Check diagrams against imports and data flow, constraints against code and release claims against actual results. Explain any decision to leave documentation unchanged.
5. **Deliver and learn** with known gaps visible. Turn recurring reader mistakes into clearer instructions and regression cases.

## Compare revisions

After reviewing the baseline, set DOC_SNAPSHOT to a new private file outside the checkout. Store it separately from changes under review. Keep it only on successful exit. On the candidate revision, read the same file from standard input.

```sh
(umask 077; set -C; ots-sdlc documentation --snapshot > "${DOC_SNAPSHOT:?Choose a private path}")
ots-sdlc documentation --check < "${DOC_SNAPSHOT:?Choose the reviewed snapshot}"
```

The [snapshot](../contracts/documentation.v1.json) contains relative paths, file kinds and SHA-256 digests. Treat it as sensitive. It has no signature or repository identity. Verify its provenance separately. A plain audit makes no comparison.

| Exit | Meaning | Next step |
| --- | --- | --- |
| 0 | Structural checks passed | Review meaning and test claims separately |
| 1 | Findings include a rule and file path | Fix the gap or review the rule's applicability |
| 2 | Incomplete scan, invalid reference or pending change | Check the input or review each pending path |

A changed module needs an edit to a reachable guide linking it. For unmapped sources or manifests the fallback is the README, for tests a verification section and for root HTML pages the README. Removing a file also requires checking links. Comment and whitespace changes alone normally leave review pending. A change elsewhere in the same guide can still satisfy this heuristic. No result grants approval.

## What the rules recognize

- English Markdown with a single first-level README title and a purpose paragraph of at least 24 characters. Local links and common heading fragments are checked offline. Images do not count as navigation. Remote availability is unverified.
- For detected software, look for a first-use section, setup and command examples. With tests, require a verification section and a recognized test command. Check common npm script references against the root package. With two or more source files, look for architecture and layout sections in reachable guides.
- For HTML pages in the root, public or static directory, look for README links and limits. File inputs trigger a privacy section. Static markup cannot reveal every runtime input or prove how a host routes requests.
- For PLAN.md, SPEC.md and specifications named like FEATURE-01.md, check navigation, Given/When/Then prose or tables and verification guidance. Browser projects with tests should distinguish automated evidence from manual checks. Mermaid diagram counts indicate presence only.
- The file classifier in `src/domain/documentation.ts` covers common source extensions and root manifests. Hidden entries, node_modules and top-level build, dist and coverage trees are skipped. The scan is bounded to 512 selected files, 512 KiB per file and 8 MiB total. Assets in public/vendor and static/vendor use a separate bounded digest inventory (16 MiB each, 64 MiB total). A direct test such as video-test.cjs needs its own Node command. The heading Local use and a documented Python server with a start URL are supported. Use a smaller project root for larger trees. Symlinks or unreadable selected files can prevent a result.

## Replay the public example

From the built OTS SDLC source checkout, point LENS_CHECKOUT at the revised Privacy Lens tree and LENS_ORIGINAL at an optional clean export of public revision 34beb0bf67f522b63c6a3835b35f547b7b7efe76.

```sh
node examples/privacy-lens-docs.mjs "${LENS_CHECKOUT:?Choose a checkout}" "${LENS_ORIGINAL:-}"
```

The [regression](../examples/privacy-lens-docs.mjs) checks the original gaps when supplied, then both revised editor routes, both specifications, a diagram and a simulated tracking change. It changes only an in-memory digest. Neither the public checkout nor its media are included in the synthetic test suite.
