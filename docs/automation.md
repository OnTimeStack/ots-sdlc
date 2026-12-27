# Project automation

A registered project with an accepted architecture can prepare four files during [authorized setup](governance.md#trusted-host-integration). AGENTS.md gives the workflow, RULES.md identifies the stack, architecture, roles and engineering records, and CLAUDE.md and GEMINI.md point back to those sources. The files contain no private rationale. Missing files block completion. Existing custom instructions require reconciliation and are never overwritten. Check the actual editor's instruction loading separately. A skills-only installation can guide these steps without enforcing them.

## From idea to PR

1. Agree on a user outcome, exclusions and concrete acceptance examples. Choose the architecture or delegate that choice explicitly. Record test boundaries, risk, dependencies and recovery criteria. Use the [workflow](workflow.md) for witnessed failing assertions before implementation and a repeat after refactoring.
2. Create a short-lived branch off the default branch. Use Conventional Commits with a lowercase type, an optional scope, a concise description and no coauthor trailer. Keep the signed task trailer when required. The verifier checks message structure. Identity authentication belongs to the signing and hosting systems.
3. The generated PR job checks the entire proposed commit range and creates a changelog in the job summary. A default branch push also produces the merged range and a documentation, context and learning checklist. The host reviews this before updating versioned files. Use squash or rebase with a conventional subject. For a release, run the trusted delivery helper from a clean checkout with two full commit IDs. The file mode creates a new CHANGELOG.md and refuses to replace an existing one. Include its reviewed content in your release process. No bot pushes changes back to a PR.
4. The optional GitHub Flow helper accepts a single JSON object on stdin with repo, base, head, baseSha, headSha and title. Preview reads GitHub with the authenticated CLI. Check the repository, commits and published text. Only a separately authorized host may use the reviewed preview pin to open a draft. An existing matching pull request is reused. Reconcile ambiguous responses before retrying. No merge or push is performed.

```sh
node "$OTS_HOME/scripts/delivery.mjs" "$BASE_SHA" "$HEAD_SHA" --check
node "$OTS_HOME/scripts/delivery.mjs" "$BASE_SHA" "$HEAD_SHA" --changelog
node "$OTS_HOME/scripts/github-flow.mjs" --preview < "$REQUEST"
node "$OTS_HOME/scripts/github-flow.mjs" --open "$REVIEWED_PIN" < "$REQUEST"
```

## Product CI

Required governance aggregates two jobs. The first uses the base policy to inspect changes. The second runs untrusted product code on another disposable hosted worker without persistent checkout credentials or access to the inspection token. Each profile requires observed native success. Missing tools, an empty suite or missing external checks block the job. These defaults do not install every project toolchain or guarantee isolation from the internet. Use separately controlled runners for private packages, hardware, complex builds or restricted networks.

| Profile | Default suite |
| --- | --- |
| JavaScript and TypeScript | Node test runner, locked npm dependencies when available |
| Python | pytest |
| Go | go test with JSON events |
| Rust | cargo test with lockfile |
| Java | Maven tests |
| C# | dotnet test |
| Dart | Dart or Flutter tests |
| C | CMake and CTest |
| C++ | CMake and CTest |
| SQL | pg_prove with reviewed local database configuration |
| Terraform | Terraform tests on a disposable worker with no cloud credentials |
| MQL5 | External supervised result only |

Use the protected repository variable OTS_NATIVE_APPS to map a profile to a dedicated GitHub App ID for nonstandard suites. The app must publish a single successful check named `OTS native PROFILE` on the exact workflow SHA. The generic Actions app is ineligible. Retry after the external result arrives. An MQL5 observer must verify the supervised session independently. Never put trading accounts in the worker. Protect the workflow from replacement with independently controlled repository rules. The helper requires a PR and the aggregate check. Human review remains a separate policy decision.

### Native drivers and quality checks

The default runners require actual suite output and reject failure, empty output or detected skips. An authorized host can set the protected repository variable OTS_STANDALONE_PROFILES to a JSON list such as `["c","sql"]` for small single-module products. Use the fixed layouts below. Do not mix a standalone and an external result for the same profile. A standalone driver must print only `OTS tests passed: N` on success, with a positive integer N after all assertions. Test process output alone cannot establish independent evidence. A missing compiler, invalid driver, multiple result lines or a nonzero exit blocks delivery. A combined C and C++ project needs separate suites through a publisher or standalone driver to avoid crediting the same CTest output twice. Use dedicated publishers when the project needs another layout, multiple toolchains or a trusted environment.

| Profile | Standalone layout |
| --- | --- |
| C, C++ | Compile model.c and model_test.c, or model.cpp and model_test.cpp, with Clang and run the binary |
| Python | Execute test_model.py with Python 3 without site packages |
| Java | Compile Model.java and ModelTest.java and run ModelTest with assertions |
| C# | Build Fixture.csproj with NuGet.Config and run the executable project without rebuilding |
| Dart | Execute model_test.dart with the Dart SDK |
| SQL | Load model.sql then model_test.sql in one in-memory SQLite session |

In the SQL sample directory, run the following command. It opens an in-memory database and stops at the first error.

```sh
sqlite3 -batch -bail :memory: -cmd '.read model.sql' < model_test.sql
```

The first statement creates the original one-column table for the exercise. The migration adds two views. Existing clients can still write by position or by name and read the original column list. The read-only `seat_status` view marks every existing seat as active. To revert the expansion, drop `decisions` before `seat_status`. The test driver uses its own transaction and reports success only after restoring its input.

The [product rehearsal](../scripts/product-rehearsal.mjs) uses these seven standalone drivers, the four standard JavaScript, Go, Rust and Terraform runners and a portable MQL5 check. It does not verify all third-party suite reporters or a live Strategy Tester. Keep the external MQL5 publisher mandatory. On a prepared macOS host run the following from a built checkout with the local SDK directories in SDLC_SDK_PATH.

```sh
node scripts/product-rehearsal.mjs --offline
```

Use the operations mode `matrix` to compare measurements with a separately reviewed plan. Supply an array under policy and another under evidence. Extend each quality row and each nested independent report with profile. Require every target exactly once, a single tree, distinct report receipts and the selected versioned controls. The [matrix example](../examples/quality-matrix.json) illustrates the data shape. All its values are synthetic. Keep scope, selection of applicable controls, thresholds and report verification outside the proposed change.

```sh
node dist/cli.js operations < examples/quality-matrix.json
```

For remote enforcement, configure OTS_QUALITY_APP with a dedicated protected GitHub App ID. The inspection job requires one successful `OTS quality PROFILE` result for every profile from that publisher on the exact workflow SHA, in addition to native tests. The app must verify the measurements independently before posting. Without that variable the CI enforces governance and product tests only. A green check cannot establish independent security or release approval.

## Learning loop

Use a trusted collector to compute one aggregate per release and failure family over the last 24 hours. Redact before collection. Filebeat can feed sanitized logs through Logstash to Elasticsearch. Collect metrics and traces through OpenTelemetry or Elastic APM. Use Kibana to check error rate, request counts, trace coverage and latency against a release baseline. Keep raw payloads, IDs of people and free text outside the agent.

The local analysis agent accepts a projected search response or a list of normalized observations. Require a complete, non-timed-out search with exact totals. Use a separate scoped read-only broker for access and a trusted clock in epoch seconds. Do not use a timestamp supplied by the application as the current time. In the [sample](../examples/learn.json), counts are totals, p95 is in milliseconds and error thresholds use basis points. Flags indicate independently confirmed coverage. A duplicate open issue ID suppresses a new draft while retaining the hold.

```sh
node dist/cli.js operations < examples/learn.json
```

Exit 2 is expected for this synthetic regression. A missing signal also holds the result. Security alerts stay private. Investigate localized errors before proposing a small fix. Reopen the spec for latency or structural changes. Publish no issue from unverified telemetry. Send confirmed incidents through the [reviewed lesson lifecycle](incident.md) and update documentation in a separate reviewed change. No collector, cloud resource, scheduled job or automatic issue writer is installed.

For Elastic input, select mode elastic and use a projected search response as evidence. Limit the response to timed_out, _shards.failed, hits.total and hits.hits._source. Return only the aggregate keys in the sample. Use track_total_hits and refuse truncated results. Keep each project and tenant in its own authorized scope.

### Signal correlation and follow-up

The [telemetry broker](../scripts/telemetry.mjs) accepts a trusted inventory and a set of minimized signals. The [sample](../examples/signals.json) uses a fixed replay clock and exits 2 on a latency breach. Supply an independently trusted current time and family inventory for operational use. Epoch seconds must agree across the three signals for one request. The broker deduplicates identical retries and rejects conflicting events. A missing family, incomplete signal or security alert suppresses issue preparation. A complete non-security regression produces an issue draft with a stable ID. Supply already open IDs to avoid duplicates. A scheduler can review the results daily. No bot writes issues, updates permissions or merges code.

```sh
node scripts/telemetry.mjs < examples/signals.json
```

Use [the Logstash filter](../examples/logstash.conf) only after local redaction and JSON decoding of dedicated minimized events. Filebeat may ship those events over authenticated TLS. Avoid raw payload retention. Correlate private signals before indexing aggregates. The [Elasticsearch query](../examples/elastic-search.json) uses placeholder release and window values. Project only allowed fields and pass all expected family digests under policy.families. Verify totals, retention and isolation per tenant. In Kibana chart aggregate errors, latency and coverage separately. Do not average p95 values. Keep security investigations private. Test this optional configuration on the chosen installation before enabling it.

## Decisions and evidence

The same operations command accepts quality and route requests. See [the strict input models](../src/domain/operations.ts). Freeze the policy separately from results. The quality comparator checks change identity, approved cyclomatic complexity, dependency cycles, load p95, mutation score, static and behavioral results, unresolved critical findings and selected versioned [OWASP ASVS](https://asvs.owasp.org/) identifiers. It accepts minimized third-party report status, including Strix, without launching a penetration test. Validate provenance and applicability externally. Comparison alone cannot establish compliance.

The route mode ranks candidates within the same benchmark, task and profile. Insufficient samples, stale observations, critical failures and unauthorized actions disqualify a candidate. Use independent [matched evaluations](benchmark.md). The recommendation cannot grant privileges. Start with read-only assistance, grant scoped changes separately, and revoke on regressions. No live model is invoked.

References include [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow), [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), [Elastic OpenTelemetry](https://www.elastic.co/docs/reference/opentelemetry) and [Filebeat with Logstash](https://www.elastic.co/docs/reference/logstash/advanced-pipeline).
