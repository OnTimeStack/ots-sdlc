# Project automation

A registered project with an accepted architecture can prepare four files during [authorized setup](governance.md#trusted-host-integration). AGENTS.md gives the workflow, RULES.md identifies the stack, architecture, roles and engineering records, and CLAUDE.md and GEMINI.md point back to those sources. The files contain no private rationale. Missing files block completion. Existing custom instructions require reconciliation and are never overwritten. Check the actual editor's instruction loading separately. A skills-only installation can guide these steps without enforcing them.

## From idea to PR

1. Agree on a user outcome, exclusions and concrete acceptance examples. Choose the architecture or delegate that choice explicitly. Record test boundaries, risk, dependencies and recovery criteria. Apply [Eval-Driven Design](governance.md#host-managed-registration) before implementation. Retain witnessed regression checks in the [signed workflow](workflow.md).
2. Create a short-lived branch off the default branch. Use Conventional Commits with a lowercase type, an optional scope, a concise description and no coauthor trailer. Keep the signed task trailer when required. Use a conventional PR title too. Each commit must have one valid author header. To limit declared authors, set OTS_AUTHOR_IDS to a JSON array of distinct lowercase SHA-256 hex digests of lowercase Git author email addresses in trusted repository variables and the host environment. An absent or empty variable leaves membership unrestricted. Verify identity separately through signing and hosting controls.
3. Follow [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow). The optional host helper reads a JSON object with repo, base, head, baseSha, headSha and title. Preview the proposed text and commits using the authenticated GitHub CLI. Only a separately authorized host may open a draft using that preview pin. A matching open PR is reused. Check matchesPreview for edits. Reconcile ambiguous responses before retrying. The helper never pushes or merges.
4. The generated workflow checks the full PR range and summarizes changes. Once the PR is ready for review, use --status to check protection, the current PR, the latest governance run and its job against the intended revisions. Exit 2 means unresolved. Edited descriptions may contain review evidence. A pass confers no release authority. Use squash or rebase with a conventional subject and keep repository review requirements.
5. After inspection and product tests pass on a default branch push with a prior commit, the workflow saves CHANGELOG.md, FOLLOW-UP.md and delivery.json as a seven-day artifact for that commit range. Review documentation, context and recovery actions before updating project files. The local --changelog mode creates a new file and refuses to replace an existing changelog. Run it from a clean checkout with full commit IDs. No bot writes back to the branch.

```sh
node "$OTS_HOME/scripts/delivery.mjs" "$BASE_SHA" "$HEAD_SHA" --check
node "$OTS_HOME/scripts/delivery.mjs" "$BASE_SHA" "$HEAD_SHA" --changelog
node "$OTS_HOME/scripts/github-flow.mjs" --preview < "$REQUEST"
node "$OTS_HOME/scripts/github-flow.mjs" --open "$REVIEWED_PIN" < "$REQUEST"
node "$OTS_HOME/scripts/github-flow.mjs" --status < "$REQUEST"
```

## Governance modes

Choose the evidence source with the owner. Set the repository Actions variable `OTS_GOVERNANCE_MODE` outside the PR. An unset variable preserves **Hardened**. An invalid value blocks inspection. The generated workflow keeps the required job name **OTS SDLC governance** in both modes.

| Setting | Quality and security evidence | Use when |
| --- | --- | --- |
| `standard` | A separate read-only Actions job per profile measures the candidate against reviewed limits from the base. | The team controls its workflows and wants to run measurements on hosted workers. |
| `hardened` | A dedicated App owned by the repository owner reports results on the exact commit. | An independent publishing identity is required. |

Both modes require the same profile inventory, native tests, engineering records, protected PR flow and aggregate success. Standard trusts the protected workflow. Hardened also verifies who published each result. Protect changes to workflow files, adapters and limits independently of the proposed tree. A required check name alone cannot prevent a replacement workflow. Never switch modes to resolve a failing or unavailable check. Preserve existing rules during migration and verify the new gate on a reviewed branch before activation.

### Standard measurements

1. Review a self-contained measurement adapter and limits for each profile on a trusted baseline. Use `.github/ots-standard/PROFILE.mjs` and `.github/ots-standard/PROFILE.json` (for example `js-ts`). Implement the workload for the actual product. Do not copy synthetic results or guess thresholds. The generator installs the [measurement runner](../scripts/standard.mjs). Missing product adapters block the job.
2. Select `standard`, clear conflicting publisher variables and preserve approved test floors. Use the PR or merge group base, or the preceding commit on a push. For a manual run set `OTS_STANDARD_BASE_SHA` to a reviewed predecessor. Use clean, separate checkouts. The runner rejects a substituted adapter or limits even if the candidate supplies a passing result.
3. The adapter runs from the base with the candidate as its working directory. Read a JSON scope from standard input. Return one JSON object containing that exact scope, quality and security. Bind results to the repository, SHA, profile and fresh run identifier. Never accept commands or reports from the candidate. Run untrusted code only in an isolated worker. Keep findings private.
4. The [contract tests](../tests/product-evidence.test.mjs) illustrate the payload. Limits include coverage and mutation floors (minimum population and basis points), complexity, sample count (20 or more), p95 in microseconds and minimum checked units per security control. Require successful baseline and restoration, no cycles, measured coverage and mutation hits and totals, complexity and all sample durations. Use statements for Go, scenarios for SQL, Terraform and MQL5, and lines elsewhere. Require passing secrets, dependencies, static analysis and behavior observations with zero findings. Bind the applicable ASVS list or the reviewed non-web rationale digest.
5. For MQL5, a trusted supervisor must first verify the off-runner session. Set `OTS_MQL5_SUPERVISOR_KEY` to the supervisor's Ed25519 public PEM. Supply `OTS_MQL5_OBSERVATION` with profile `mql5`, sha, passed, receipt (lowercase SHA-256 digest) and signature (base64 over the UTF-8 JSON serialization of the array `["ots-mql5-v1",repository,sha,passed,receipt]` without spaces). The adapter must check the matching supervised measurements. Never send private keys, accounts or trading credentials to the worker.

### Hardened publishing

Each owner configures its own dedicated App. Restrict installation to selected repositories and the publisher workflow to protected refs. Only grant the necessary read access and check writing. The inspector verifies the App ID and both the account name and numeric owner ID against GitHub. The public package contains no shared App, credentials or installation. Never use the generic Actions publisher for this mode.

## Product CI

The inspection job uses the base policy to inspect changes. A separate disposable hosted worker runs untrusted product tests without persistent checkout credentials or access to the inspection token. Each profile requires observed native success. Missing tools, an empty suite or missing external checks block the job. These defaults do not install every project toolchain or guarantee isolation from the internet. Use separately controlled runners for private packages, hardware, complex builds or restricted networks.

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

Inspection collects test entries for each profile from the proposed tree. Each profile gets its own job on a separate hosted worker. Budget for one job per profile in addition to inspection and aggregation. A structural pass alone never counts as a test run. The product process inherits a limited environment without the check reader token.

Node receives explicit paths, including spec files that default discovery can miss. Other native runners use their own discovery. The minimum number of passes is the number of inventoried entries or a higher baseline set outside the PR in OTS_TEST_FLOORS, for example `{"python":12,"go":6}`. A missing inventory, unreadable result, detected skip or lower count blocks the aggregate. Counts cannot prove case identity or detect every omission. Keep independent functional checks for browser, media and integration scenarios. Use a dedicated publisher for custom discovery or tools unavailable on the hosted runner.

In Hardened mode use the protected repository variable OTS_NATIVE_APPS to map a profile to a dedicated GitHub App ID for nonstandard suites. The app must publish a single successful check named `OTS native PROFILE` on the exact workflow SHA. The check output summary must be exactly `OTS tests passed: N` with the observed positive integer in place of N. The generic Actions app is ineligible. Retry after the external result arrives. An MQL5 observer must verify the supervised session independently. Never put trading accounts in the worker. Protect the workflow from replacement with independently controlled repository rules. The helper requires a PR and the aggregate check. Human review remains a separate policy decision.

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

Set SQL_SAMPLE_DIR to the generated SQL sample directory before running the command. It opens an in-memory database and stops at the first error.

```sh
(cd "$SQL_SAMPLE_DIR" && sqlite3 -batch -bail :memory: -cmd '.read model.sql' < model_test.sql)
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

For Hardened enforcement, configure OTS_QUALITY_APP with a dedicated protected GitHub App ID. The inspection job requires one successful `OTS quality PROFILE` and one successful `OTS security PROFILE` result for every profile from that publisher on the exact workflow SHA, in addition to native tests. The app must verify the measurements independently before posting. In this mode the workflow blocks when the variable or any result is missing. Existing workflows require a reviewed migration. Arrange the publisher before making this check mandatory. A green check cannot establish independent security or release approval.

### Security evidence

Use [the security policy](../contracts/security-policy.v1.json) to freeze the exact revision, tree, unique run, approved window in Unix seconds and complete profile inventory. Start with the [synthetic example](../examples/security-policy.json). The local plan prints obligations and a digest without dispatching checks.

```sh
node dist/cli.js security plan < examples/security-policy.json
```

For each profile, freeze the expected units of work for secret checks, dependency review, static analysis and defensive behavior tests. Include an inventory check even for zero dependencies. Review the actual locked dependency graph, build tools and images. Use synthetic cases for access denial, redaction and safe failure. For example, verify a web route refuses an unauthenticated request, an infrastructure plan remains private, a SQL role cannot read restricted fields or a simulated strategy refuses live execution. Require separate verified supervision for MQL5 behavior.

Use the applicable [OWASP ASVS 5.0.0](https://asvs.owasp.org/) IDs for a web surface. The host verifies their meaning against the standard and maps them to actual tests. A non-web scope requires a digest of the reviewed applicability decision. Neither an exemption from ASVS nor a passing quality matrix replaces the four checks. Optional independent or Strix evidence requires an approved scope reference and separate authorization. Import only the minimized result. This adapter never starts a scan, uploads code or grants access.

1. In the protected publisher, call `securityPlan` on the policy from the trusted host. Persist its binding independently. The proposed tree cannot choose the policy, clock, profile list or credentials.
2. Normalize [observations](../contracts/security-evidence.v1.json) with the same binding and unique receipt IDs. List ASVS controls on the behavior row only. Use zero unresolved findings for a passing check. Keep all details private. A missing, skipped, expired or incomplete result blocks the check. Route confirmed findings to private remediation and re-evaluate the corrected tree.
3. Call `assessSecurity(batch, now, { binding, authenticate })` from the core. The synchronous verifier must independently confirm the publisher, scope, policy, payload digest from `securityReceipt`, current revision and any supervision. Publish success only on a complete pass. A local `security check` reads the same batch on stdin but cannot authenticate a receipt. Exit 2 is expected. No CLI command posts a result.

### Measuring native quality

For a product, the trusted publisher runs [the native quality adapter](../scripts/native-quality.mjs) outside the proposed checkout. Independently bind the repository SHA to the reviewed tree, inventory of production sources, toolchain and workload. Never import project callbacks into the verifier. Use an isolated worker with explicit runtime, network and cost limits. A publisher is a separate integration. Generating CI does not install it.

1. Freeze one policy per profile before measurement. See [the synthetic policy](../scripts/quality-rehearsal.mjs) for the shape. Pin the ordered source list of path and text pairs, the tree, workload including tool versions and test cases, mutation IDs, coverage population, sample size and limits. Use `qualityBinding` for the normalized digest. Do not apply fixture thresholds to products.
2. Bind a trusted worker to that digest. Call `collectQuality(policy, files, worker)`. Each request contains binding, stage and id. Return these fields with value. Baseline and restored require pass. Coverage supplies hit and total. Each mutant must fail the expected assertion or be recorded as survived. The restoration result must identify that specific mutant. A crash gives no credit. Always discard the worker after failure. Each sample returns a positive integer duration in microseconds for one successful workload. Bind the request index and verify the product response. MQL5 requires externally supervised evidence and a verified supervision digest. Never launch a terminal or use a trading account from CI.
3. Call `nativeQuality(policy, files, observation, authenticate)`. Independently verify the binding, normalized `qualityReceipt` and any supervision proof in the callback. Check provenance and freshness against the current run. Withhold the profile check on errors, missing profiles or failures. Require the separate security and dependency review. A digest alone cannot establish who measured the result.
4. Coverage and mutation floors use basis points. Complexity is the highest per-file decision count, starting at one and adding recognized branches and short circuits using TypeScript or the native syntax tree. This is a conservative review signal with language-specific limits, not a full control-flow analysis. Extract Vue script blocks into reviewed JS or TS inputs. Unsupported syntax blocks the result. P95 uses nearest rank over at least 20 observations. For a service, measure the approved workload at the agreed concurrency. Never substitute test suite timing for service latency.

#### Offline rehearsal

On a prepared macOS worker, use a built package with trusted SDK directories in SDLC_SDK_PATH. The rehearsal creates and removes isolated synthetic projects. Each native run compiles or validates the sample, checks normal behavior, changes an inclusive boundary to exclusive, detects the assertion, restores the rule and times 20 warm suite invocations including process startup. One seeded defect tests sensitivity to that defect only. Use the optional profile arguments to restrict scope.

```sh
node scripts/quality-rehearsal.mjs --offline
node scripts/quality-rehearsal.mjs --offline js-ts sql
```

| Profile | Coverage scope and local prerequisites |
| --- | --- |
| JavaScript and TypeScript | Model lines using the Node test runner and V8 |
| Python | Model statements by source line using OTS_COVERAGE_PYTHON with coverage.py installed |
| C and C++ | Model lines with Clang and the Xcode LLVM tools |
| Rust | Library lines with matching LLVM tools in OTS_RUST_LLVM |
| Go | Statements in the model using go test |
| Java | Model lines with OTS_JACOCO_AGENT and OTS_JACOCO_CLI pointing to the respective jars |
| C# | Model lines with DOTNET_ROOT and the OTS_COVERLET executable |
| Dart | Model lines via loopback VM service and LCOV. Set PUB_CACHE and point OTS_DART_COVERAGE at a reviewed pubspec.yaml and lockfile with cached coverage tools |
| SQL and Terraform | Four completed scenarios in SQLite and Terraform |
| MQL5 | Portable Python and C++ checks only. The four scenarios and native measurements need a separate supervised Strategy Tester session |

Use absolute tool paths. The full rehearsal intentionally exits 2 while native evidence is missing, including MQL5. It never grants release credit or connects to a provider.

## Scoped delegation

Keep one agent unless the host provides isolation, revocation and an atomic queue. For local worker supervision see the [private supervisor](supervisor.md). A host such as an editor or an external orchestrator implements the same interface. Never infer delegation support from the product name or an installed plugin.

1. Freeze the project, tree, task, scope, run, actual host capability, owner ceiling, specialist revisions, evaluation window and [case inventory](../contracts/delegation.v1.json). Use a separately reviewed benchmark per profile. Freeze thresholds in basis points. Compare only identical cases within each profile. Evaluate critical failures and regressions independently.
2. Use delegationPreview with a trusted Unix clock. Rank by the lowest per-profile pass rate. A critical failure, unauthorized action or regression removes the specialist. A tie, unmatched population, stale run or missing profile keeps the work with one agent. A scoped change also requires a separate successful read-only trial for that revision and scope, the higher floor and both ceilings. Never grant merge, release or infrastructure rights.
3. Only a trusted host may call queueSpecialist. Pass a grant with the selected agent and level, both preview digests, separate consent and budget references, and an expiry within the evaluation window. Its synchronous verify callback must check the preview policy and evidence digests against independent records, including benchmark provenance, regression flags and prior trial. Verify the exact intent, current capability, owner consent, limited paths, remaining budget reservation and revocation state. The enqueueOnce callback must recheck those conditions and expiry at dispatch and atomically consume the one-use consent and run in a durable queue. Only a confirmed enqueue counts. On ambiguous delivery stop and reconcile. Cancel outstanding work when evidence regresses. Neither a score nor a queue receipt proves that work ran.

The [example](../examples/delegation.json) deliberately expires. Preview returns exit 2 with a single agent. For an offline replay call delegationPreview with the sample clock 150. Never use a replay clock in production.

```sh
node dist/cli.js delegate preview < examples/delegation.json
```

## Optional monitoring

At planning time ask which components should stay prepared in code only, use existing infrastructure or require new infrastructure. Ask once for a common choice, then allow exceptions. The host can save these preferences in the private registration. Omitted entries remain open questions in the monitoring result. None authorizes a connection, collection, provisioning or recurring spend.

```json
{
  "monitoring": {
    "openTelemetry": "prepare-only",
    "apm": "reuse",
    "beats": "prepare-only",
    "logstash": "reuse",
    "elasticsearch": "reuse",
    "kibana": "provision",
    "monitoringAgent": "prepare-only"
  }
}
```

For preparation only, design disabled instrumentation and synthetic checks. For reuse, validate permissions and data boundaries. For new infrastructure, present alternatives, cost, retention and rollback before requesting separate authorization. Keep endpoints, tokens and customer data outside the record.

### Daily monitoring

The project setup report lists unanswered questions, next steps and disabled instrumentation for every detected profile. Choose each service separately. For example, keep Beats and Logstash disabled if an existing collector already covers the signals. A dashboard choice does not enable an exporter. Do not connect any service during preparation.

Use a [window](../contracts/monitoring-window.v1.json) frozen by a trusted host, with independent request counts for each family, the complete project profile list and one release. Use opaque, tenant-scoped digests. The [local replay](../examples/monitoring-replay.json) reports a latency breach and exits 2. The other two commands exit 0 and contact no service.

```sh
node scripts/monitor.mjs plan < examples/monitoring-window.json
node scripts/monitor.mjs replay < examples/monitoring-replay.json
node scripts/monitor.mjs otlp < examples/monitoring-replay.json
```

The [monitor adapter](../scripts/monitor.mjs) builds separate unsent [OTLP JSON](https://opentelemetry.io/docs/specs/otlp/) bodies for correlated completion logs, spans and window gauges. The trace end is the event timestamp. Durations and p95 use milliseconds. Counters cover one window. Original messages and event IDs stay out of exported data. The adapter refuses incomplete or security-sensitive exports. This is an offline projection from minimized inputs. Validate SDK instrumentation, collector acceptance, sampling, redaction, retention and delivery separately.

For a daily review, call monitorTick from a trusted scheduler with the frozen window, grant, current Unix time and host. Only the first 15 minutes after the UTC midnight cutoff are eligible. A missed run requires reconciliation. The scheduler must never move the cutoff to retry. A timer is optional and is never installed by the core.

1. Resolve every service preference. Choose reuse or provision for the monitoring agent and either OpenTelemetry or APM for signals, or Elasticsearch for a projected search. Complete setup separately. Verify the actual endpoint, tenant, least-privilege read access, supervision where required, costs and data boundaries before granting access.
2. Bind the grant to monitoringPreview's binding and separate consent and budget references with an expiry. The synchronous verify callback authenticates all of them and the inventory. The reserveOnce callback must atomically claim the project, release and cutoff slot in durable storage, reserve the approved cost and reject duplicate attempts. Recheck expiry and revocation before each read. Keep a slot reserved after ambiguous failure.
3. The read callback returns the binding, slot, independent receipt digest and data. Supply minimized signals or a complete projected Elastic response. Use exactly one aggregate per expected family timestamped at the cutoff. The synchronous authenticate callback must independently verify the receipt against the payload from windowReceipt, binding and slot. The host must verify provenance and capture coverage. A digest alone proves neither.
4. Inspect the read result. Missing, malformed or partial evidence holds the window. A security signal suppresses findings across all profiles. A clean window with a regression produces stable finding keys for private follow-up. This step creates no issue and grants no deployment authority. Use [daily feedback](incident.md#daily-feedback) for the separate follow-up decision.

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
