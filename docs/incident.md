# Learning from incidents

An evaluation accepted an extra budget reservation after a refusal. The [synthetic regression](../tests/incident.test.mjs) reproduces a faulty comparator, verifies the correction with the original evaluator and checks a healthy refusal. A reviewed lesson selects that regression for the next budget task. The host must run the selected checks against the new task.

## Daily feedback

A [completed monitoring read](automation.md#daily-monitoring) can start a private incident. The [example](../examples/feedback.json) is an archived synthetic assessment. Preview it without writing files or posting to GitHub.

```sh
node dist/cli.js feedback preview < examples/feedback.json
```

Use one [feedback input](../contracts/feedback.v1.json) per finding. Keep security alerts in the private security process. Reject incomplete windows, replays and unknown families. Confirm the affected population and classify the change. An unconfirmed signal remains under investigation. A confirmed local error can become a scoped fix. Latency, severity 3 or 4 and structural changes return to specification.

1. Run feedbackPreview. Independently verify the authenticated monitor result, inventory, release, tenant, repository, privacy review and classification before signing its pin. The grant must cover the exact payload and route. A synthetic preview cannot certify an operational observation.
2. Use openFeedback in the private registry directory with the same tenant authority. Call record with the input, preview proof and separate recordPin proof within 24 hours. Replaying the identical alert is safe. A recurrence suspends previous lessons for the same monitored scope. Use the returned incident ID for the private review below.
3. Optional GitHub delivery uses publish with the input, preview proof, grant and an injected transport. The grant contains pin, consent, budget and expires. Sign issueApprovalPin over the tenant, exact request and grant. Require separate approval for each method, destination, text and budget. The transport must check permissions and reserve usage before dispatch, reject redirects and retries, and return the parsed [GitHub issue](https://docs.github.com/en/rest/issues/issues#create-an-issue) from the approved repository. Only fixed text and an opaque correlation marker leave the host. Neither the CLI nor monitoring posts issues.
4. A durable reservation precedes POST. After an ambiguous response, inspect GitHub and pass the known issue number as the final argument with separate GET consent. A matching receipt reconciles the reservation. Never retry a timed-out creation blindly. A returned existing number is historical and does not prove that the issue is open. Retain the private follow-up ledger for deduplication under the host retention policy.
5. Use incidents.review with a separately reviewed regression in the preview scope. Call context with the original input and regression target for the next task. It returns reviewed guidance for discovery and preparation and a required check per affected profile. Use incidents.verifyRegressions with independent evidence. A broken repair or a false block suspends the rule. Close the feedback handle after use. No issue, lesson or passing check grants release authority.

## Private workflow

1. Open `openIncidents(root, tenant, authority)` in an exclusive private directory outside Git. Bind the current tenant independently of the input. Use a trusted integer clock stable for one transaction. Close the store after use.
2. Use `record` with a minimized [observation](../contracts/incident.v1.json). Use opaque identifiers and approved evidence references. Never put customer identifiers, logs, payloads or credentials into these fields. Equivalent observations share release, impact and family. Retain each event and severity, count retries only once, and request paging for a new group, reopening, larger impact or increased severity. No page is sent.
3. Use `inspect` to obtain the sample snapshot. Relabel the same sessions under a versioned definition. Include each session once, even if there are multiple modes or none. Record suspected cause, alternatives, intervention, limits, harm, comparison exposure, neighboring checks and the failure on the old build. Missing controls or labels leave a hypothesis. The [review](../contracts/lesson.v1.json) requires an independent reviewer and a privacy decision covering the entire derivation.
4. Call `select("discovery", scope)` and then `select("prepare", scope)`. Regenerate the plan if the pin changes. Refuse to proceed on verification errors. Only scoped current lessons are returned. Resolve the references privately and rerun the regression. A new observation, stale review or failed control suspends selection.
5. Use `monitor` for disjoint batches. Measure recurrence per relevant exposure and false blocks per known safe attempt. A recurrence or exceeded cumulative false-block limit requires a refreshed review. Use `retire` to withdraw a lesson and quarantine descendants. Refresh all dependent plans and invalidate exports in the host.
6. Use `dataset` to exclude known families and derived example IDs from qualification. Supply stable family identities across transformations. The remaining candidates still require an independent lineage check. Keep regression fixtures apart from sealed qualification data.

## Trust and retention

The host verifies receipts over the store fingerprint of `[tenant, operation, data]`. Use parsed data in schema order. Bind record to the observation, review to `[groupId, latestReviewPin, lesson]` (initial pin null), monitor to `[groupId, reviewPin, batch]`, retire to the group ID and share to `[groupId, reviewPin, separateRecord]`. Verify current permissions, identities, scope, evidence and expiry before signing and on reuse. Test stubs have no authority.

Sharing requires a distinct reviewed sanitized artifact, recipient, privacy reference, expiry and grant. Only an opaque reference is returned. The host must inspect the referenced bytes independently before any transfer. No automatic cross-tenant access is available.

Expired rows are removed on successful access. Derived records cannot outlive their sources. Keep opaque family and example exclusions for the lifetime of the private corpus to prevent reuse. Set a separate destruction schedule for that corpus, SQLite journals and backups. Logical expiration alone cannot guarantee physical erasure.

## Replaying reviewed regressions

Use the private registry from a trusted host. A project cannot supply its own approval, decide which profiles apply or run arbitrary commands from an incident.

1. Compare the discovery and preparation selections. A new review invalidates the selection even when its rule text is unchanged. Build the [target](../contracts/regression-target.v1.json) from the current scope, task, tree, evaluator, all affected profiles, a fresh attempt digest and an expiration time.
2. Call `regressionPlan(target)`. Resolve each active regression privately. Verify the exact reviewed example and rule before execution. A pending review blocks reuse. An empty selection is not a passing run. Keep all other engineering obligations in force.
3. Reproduce the intended defect, verify the repair and exercise a distinct healthy case. Use approved deterministic runners. If a runner is unavailable or a result is unknown, withhold the batch. Never turn an infrastructure failure into an observed product defect.
4. Supply one independently observed receipt per check in the [batch](../contracts/regression-batch.v1.json). The authority verifies the target, current plan and observations before signing the store fingerprint of `[tenant, "regressions", batch]` in parsed schema order. Call `verifyRegressions(target, batch, proof)`. Exceptions leave the check unverified. Require a current result before crediting this part of LEARN-01.
5. Replaying the identical accepted batch is idempotent. Use a fresh attempt for a new run even on unchanged code. Each check counts one regression exposure and one safe neighbor. A missed defect, broken repair or false block suspends the lesson for review. The private store updates the batch atomically. Do not submit the same exposures again through `monitor`.

Keep the original incident, derived data and receipts private. Approved sanitized derivatives are excluded from independent evaluation in this registry. For a public regression, write a new synthetic reproduction, review it separately and add it to the [permanent suite](conformance.md#p47-continuous-learning). No incident payload is copied automatically.
