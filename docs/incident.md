# Learning from incidents

An evaluation accepted an extra budget reservation after a refusal. The [synthetic regression](../tests/incident.test.mjs) reproduces a faulty comparator, verifies the correction with the original evaluator and checks a healthy refusal. A reviewed lesson selects that regression for the next budget task. The host must run the selected checks against the new task.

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
