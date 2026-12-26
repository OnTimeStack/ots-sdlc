# Architecture governance

## P28 scope and acceptance

Identify evidence from a selected project across stacks, compare alternatives, capture an owner decision and detect drift without executing the project or rewriting it. Existing debt stays visible. A passing structural check never grants permission or certifies a design.

| Given | When | Then |
| --- | --- | --- |
| Browser modules, a next button and Node tests | Inspect source | Report browser evidence and separate test tooling. Leave formal architecture undecided. |
| A proposed decision | Evaluate before owner selection | Return unknown without accepting a design. |
| A reviewed module graph | Add a forbidden dependency or change an observed boundary | Identify drift and preserve the reviewed record. |
| Incomplete or unsafe inputs | Inspect or evaluate | Withhold a passing result and avoid disclosing source text. |

The CLI reads bounded project files, parses static evidence and compares it with a separately supplied architecture decision record (ADR). Scope covers the CLI, contracts, domain rules, adapter, editor guidance, local checks, package installation and documentation.

## Inspect, decide and verify

From a trusted installation, run the following in the chosen project. Use the trusted CLI on your PATH or Node with the absolute path to the built CLI. Discovery needs no project registration, network, model or project execution. The commands write only to standard output. The example redirect creates a draft at a new path you choose outside the checkout.

```sh
ots-sdlc architecture
(set -C; ots-sdlc architecture --propose > "${ADR_DRAFT:?Choose a new private file}")
```

1. Inspect the relative module names, dependencies, potential effects, cycles and separate framework signals. Treat these as local metadata. Review before sharing. Never send the report automatically to a model. Keep credentials and private project details out of names and records.
2. Compare keeping existing modules with a functional core, hexagonal, Clean or presentation/domain/data boundaries. Record the actual alternatives, context and trade-offs in the rationale. Pick only the isolation worth maintaining. No migration is automatic.
3. Review the [proposed record](../contracts/architecture.v1.json) separately. The owner chooses or explicitly delegates a scoped decision. The decision maker records the owner, rationale and consequences, assigns roles and explicitly changes status to accepted. The proposal starts undecided. A label alone proves nothing. Preserve a trusted copy independently of the change under review. Never accept a candidate branch's replacement baseline as evidence.
4. Supply that independent record to check the proposed implementation. Bind the check and reviewed record to the same change in the host. Revisit the decision when scope or dependencies change.

```sh
ots-sdlc architecture --check < "${ADR_BASELINE:?Choose the reviewed record}"
```

| Check exit | Meaning |
| --- | --- |
| 0 | Observed module inventory, direct edges and recognized effects satisfied the rules. No grant or architecture certification. |
| 1 | Drift or a forbidden boundary. Check new and missing modules, changed imports, new cycles and changed effects. Treat intentional removals as changes requiring review. |
| 2 | Unknown. Missing decision, malformed input, unsafe files, incomplete source resolution or unsupported scope. |

The CLI cannot authenticate an owner. Supply the record from a trusted base or protected review system. An unreviewed draft is not a baseline. Inspection or proposal exit 0 only means the operation completed.

### Rules and review

- **Modular** keeps the reviewed graph, including existing cycles. Review inherited debt separately. New cycles and edge changes are reported. The generic module role pins dependencies without asserting a formal layer.
- **Layered choices** require explicit roles and at least one domain module. Domain modules may depend only on domain modules. Application modules may use domain or application modules. Neither may use detected I/O or external imports. Adapters cannot depend on presentation. These conservative checks implement shared boundary rules. They cannot prove that all ports, dependency direction or substitution contracts are correct.
- **Human or agent review** should challenge responsibility boundaries (SRP), interchangeable behavior (LSP), extension, interface size and dependency direction. Test a real counterexample before proposing Adapter, Strategy or another pattern. Record latency, scaling, resilience, observability, cost and privacy constraints as separate measurable scenarios. The deterministic check covers structure only.

### Coverage and limits

The pinned TypeScript parser inspects JS, JSX, TS, TSX and their CommonJS and ESM variants. It reads static imports, re-exports, literal dynamic imports and direct require calls. For root, public and static HTML pages it also maps local script tags and references between classic scripts using an in-memory TypeScript program per page. It does not execute scripts, resolve aliases through project configuration, model dynamic globals, prove reachability or measure runtime data flows. Framework declarations in root package metadata and imports in application source are independent hints. Identifier signals such as document or fetch are approximate. Shadowing can cause false positives and indirect effects can be missed.

Hidden paths, node_modules, root build, dist and coverage directories, declarations and conventional test files are outside the production graph. Tests contribute tooling evidence. Modules in top-level assets and vendor stay in the graph but their signals are reported separately. Review these conventions before relying on the scope. Treat generated code, mixed stacks, aliases and dynamic loaders as requiring additional checks. Never claim a repository-wide pass from this slice.

Use a stable checkout. The scan is limited to 512 selected files, 512 KiB each, 8 MiB combined, depth 12 and 8,192 directory entries. Linked sources and unsupported names are rejected. Scripts in public/vendor and static/vendor are opaque dependencies pinned by digest. Their internals are outside the graph. The separate asset budget is 16 MiB per file and 64 MiB combined. The ADR input is limited to 1 MiB. The tool does not scan a checkout through MCP or install hooks.

### Real regression

Use an existing checkout of the [public example at 34beb0b](https://github.com/OnTimeStack/ots-privacy-lens/tree/34beb0bf67f522b63c6a3835b35f547b7b7efe76). From the built core, pass its path explicitly.

```sh
node examples/privacy-lens.mjs "${LENS_CHECKOUT:?Choose the example checkout}"
```

The [optional regression](../examples/privacy-lens.mjs) checks both editor graphs, the nested media library, the three independent calculation modules, Node test tooling, vendor signals and the absence of an automatic design choice. It uses no media. It does not modify the project, run its code or claim that a specific architecture was approved. The [portable suite](../tests/architecture.test.mjs) uses synthetic projects and does not require an adjacent checkout.

## Portable coverage

The [shared inventory](../src/domain/project-layout.ts) includes backend, mobile, web, scripting, SQL and infrastructure sources. The [portable inspector](../src/adapters/portable.ts) records files, recognizable test names, direct references and a small set of I/O signals. Mixed projects use the TypeScript parser for JS/TS and report other analyzed paths in the portable field. A simple import can reveal a forbidden dependency. Aliases, multiline imports, packages, macros and ambiguous names may be missed or misclassified. Use native builds, tests and dependency checks for the selected stack. Unknown files are outside parser coverage. A project with no supported modules cannot pass the architecture gate.
