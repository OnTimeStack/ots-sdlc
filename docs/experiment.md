# Experiments and production handoff

Use the [versioned definition](../contracts/experiment.v1.json) and [executable examples](../tests/experiment.test.mjs). This local API supports a short technical spike or a disposable prototype. Both use the same safety floor. An experiment cannot deploy or grant access to a production resource.

## Freeze before measuring

1. Record a [workflow plan](workflow.md) with a new task ID, no parent or effect grants and the experiment environment. Keep the task mode, graph, limits and policy under independent control. Record the hypothesis, comparator and baseline digest, metric, owner, sample IDs, prompt families, success and failure thresholds, attempt cap, maximum duration in seconds, maximum exposure in USD cents, expiry, kill switch and disposal rule. Supply all applicable workflow controls. Credentials, non-synthetic data and egress are forbidden.
2. Use the trusted host to approve the exact `experimentPin` and `planPin`. Bind the synthetic inputs with `fixturePin` before reviewing the sample. The ID of a family, prompt or hypothesis must identify its immutable private record. Related examples must be declared. Never store raw prompts or customer identifiers in this contract.
3. Call `openExperiment` with a canonical owner-only directory outside Git. The SQLite registry retains the definition digest, costs, counters, bounded observations and cleanup identity. The disposable directory receives a random marker. Reopen the same definition after a restart. A changed hypothesis, sample or threshold requires a new task. Protect the directory and its parents against concurrent untrusted writers and rollback.
4. The authority supplies an independent monotonic time source in whole seconds on a consistent epoch, current approved digests, cancellation status and proof verification. The effective stop is the earliest of expiry, plan expiry, evaluation expiry and the original absolute wall limit. Keep a supervisor outside the worker. A recheck prevents stale completion from counting. No host callback may take unbounded time.

## Run and stop

For `run`, the only built-in metric is accuracy. Supply equal-length synthetic arrays of expected values, predictions and comparator predictions. The fixed worker receives only bounded integers through stdin. It runs in the owned directory under the Node permission model, with an empty environment, bounded heap, output and timeout. It has no dynamic command, network client or user code path. The offline verification environment also denies network access independently. Run in a network-denied environment. This narrow tool cannot isolate arbitrary code. Keep other tools disabled.

Use `begin` and `observe` for independently attested synthetic observations. Verify each proof against the exact operation digest, including case and maximum exposure on reservation and the observed result and cost on settlement. A trusted verifier must resolve both bindings if using one reference with the built-in tool. Never accept a caller assertion as evidence. A task can have only one unresolved attempt. Link its ID to the separate [reservation ledger](commerce.md) before simulating any metered action. This API has no provider transport. Keep unresolved charges reserved until verified. A cancellation cannot recall a dispatched operation.

A score at or below the failure threshold or below the comparator stops the run. Success requires every sample to meet the threshold, no confounders and no regression in any observation. Exhaustion stops further attempts. The learning record includes observed costs and approved confounder references. These synthetic checks establish no production performance.

## Decisions

- Cancel or activate the independent kill switch. Late results can settle exposure but cannot establish success. Unknown attempts retain an ID for authorized reconciliation.
- Extend before expiry only with a fresh proof bound to the original and requested deadlines. Absolute time, attempt and spending caps remain unchanged.
- Redesign under a new definition or discard with `dispose`. Reopen abandoned records for cleanup. The adapter removes only its verified owner marker and the empty directory. Modified ownership, symlinks or unknown entries require investigation. Cleanup does not erase the independent ledger. Keep approved observations under the private retention policy.
- For promotion, first request review. Before disposal provide a new root plan in the production environment, strict profile, same tenant and work mode, fresh boundaries, code, scenarios and policy. Use a separate reviewer and new holdout families, prompts and lineage. Bind every required check to the candidate and trial observations. Verify dependency and license review, privacy, compatibility, migration, rollback, observability, behavior and all mandatory controls.

Only an authenticated workflow starter may receive a reviewed handoff. It must create a fresh task at discovery. The normal review and delivery gates still apply. A lost acknowledgment leaves the transition unresolved. Inspect the authoritative workflow record before any manual recovery. No retry may silently launch a second task. There is no deployment or release approval in this API.
