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

[Replay Media Mask](school-case.md#replay-the-regression) to check the browser graph, shared scripts, bundled assets, Node tooling and the separation of pure decisions from browser effects. The regression reads a selected checkout without executing its code. Use the [synthetic suite](../tests/architecture.test.mjs) without an adjacent checkout.

## Portable coverage

The source profiles in `src/domain/project-layout.ts` define the scope for local inspection, documentation, environment detection and generated CI. Framework recommendations and infrastructure hints do not add languages. An unrelated extension cannot satisfy a missing profile. An entirely unsupported project has no verifiable source graph.

| Profile | Static inspection | Separate project evidence |
| --- | --- | --- |
| JavaScript and TypeScript, including Node, JSX, TSX and Vue scripts | TypeScript syntax, local imports, re-exports, selected globals and I/O | Type checking, component and service tests |
| Python, Go, Rust, Java, C# and Dart | Language grammars, imports and selected I/O | Compiler or analyzer results and native tests, including Flutter widget tests where applicable |
| C and C++ including Arduino | Includes, system calls and module boundaries | Host tests and target builds for the board |
| MQL5 | C++-compatible syntax, includes, file and network calls | MetaEditor compilation and local Strategy Tester evidence, offline or [supervised demo](conformance.md#connected-demo-policy). No trading, remote agents or paid services |
| SQL | Object references and storage effects | Dialect-specific tests and migration rollback on disposable data |
| Terraform | Module sources and provider or resource use | Offline validation and tests with controlled inputs |
| HTML, CSS, SCSS, Sass and Less | Syntax, browser entry points and static script references | Browser behavior, accessibility and responsive layout |

The [boundary regression](../tests/architecture.test.mjs) checks imports and I/O against the same role restrictions. Styles and markup are presentation resources. A separate [mixed-project test](../tests/governance.test.mjs) checks every test family locally and with the generated verifier. A recognized assertion in a test and a documented command are structural signals. Neither proves execution or correctness. Keep build and behavioral results for each target.

Parsers run in a bounded worker without executing project scripts. Detected syntax errors, ambiguity, missing relative targets and exhausted budgets withhold approval. File-based resolution can miss compiler aliases, macros, generated bindings, runtime dispatch or dialect-specific features. The MQL5 adapter cannot validate the full language. Review ambiguous headers and use the actual target toolchain.
