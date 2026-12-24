# Progressive release and product outcomes

The [booking rehearsal](../tests/rollout.test.mjs) starts at zero exposure and steps through 5%, 25% and 100%. A separate monitor reports task completion. At the deadline, 104 completions among 120 eligible attempts exceed the 80% target. A breached error limit still stops expansion immediately, even with only one attempt. All actions are local simulations. There is no deployment client.

## Before exposure

Freeze a [release definition](../contracts/rollout.v1.json) with the owner. Bind the artifact, revision, environment, tenant, flag, cohort, hypothesis and evidence of tested containment and recovery. Use a new release identity for any change. Preserve each funnel event or pin its approved replacement. Give operational changes a metric and a rationale. Record the comparator, denominator, acquisition method, direction, minimum sample, variance tolerance, decision window and one maximum extension. Use one integer clock unit for all times, including stage dwell, observation lag and heartbeat lifetime. Agree on latency and unit cost units in advance.

The host must verify the underlying receipts before accepting a plan. Require explicit consent and suppression of shadow effects. Rehearse independent isolation on loss of signal. For irreversible changes verify forward recovery. A declared boolean alone cannot demonstrate that a drill happened.

## Record evidence

1. Compute `rolloutPin(plan)`. Use `openRollout(root, plan, authority)` with an exclusive private directory outside Git. Supply a monotonic clock, the current approved pin and an independent proof verifier. Stop on an exception. The test verifier is a stub.
2. Pass `record(event, grant)` a unique event ID, operation, proof and [reading](../contracts/health.v1.json). The monitor authenticates the fingerprint of `[pin, plan.monitor, eventWithoutProof]`. Use the [store fingerprint](release.md#store-encoding) on parsed values. Report aggregate sample counts covering data through the watermark, observation time, artifact, stage and cohort. Send missing or conflicting signals explicitly. Use `observe` for regular readings.
3. For `advance`, `resume` and simulated rollback the owner independently authenticates `[pin, plan.owner, grantWithoutProof]`. Restrict the operation, environment, cohort, source stage, maximum exposure and validity interval. Advance one step per grant after dwell and fresh complete checks. Pause on conflict. Resume a recoverable pause with newer evidence and a fresh grant. A confirmed breach remains latched.
4. Check `status()` and `graph()` after each handoff. Close the store with `close()`. Reopen the same directory and plan to resume. Duplicate deliveries cannot repeat a transition. Review the aggregate history, baseline delta, attribution limits, decision owner and next discovery item. Observational deltas alone cannot establish causation. Keep raw events, identities and secrets out of this store. Define retention and access before collection.

## Decision order

| Evidence | Recommendation |
| --- | --- |
| Confirmed harm, even before the adoption sample fills | Freeze immediately. Recommend rollback only for a tested safe return. Otherwise escalate isolation and reviewed recovery with an inconclusive outcome. |
| Missing, stale or conflicting safety data, excessive variance or quality drift | Hold expansion. Reconcile with the monitor. |
| Healthy rollout before the deadline | Pending. Deployment alone leaves the hypothesis open. |
| Healthy but insufficient or delayed results at full exposure | Extend observation within the agreed cap once. Remain inconclusive if exhausted. |
| Sufficient complete evidence at the deadline | Keep on target or improve on a shortfall. A later favorable sample cannot replace a closed decision. Safety always takes priority. |

Use `decideOutcome` for one reading only. The durable workflow adds ordering, replay protection and stopping rules. Every response with an authorization field returns false. Real containment, recovery and post-action health verification remain the operator's responsibility.

## Estimate feedback carefully

Use `assessFeedback` with consented aggregates. Separate curated failures, prevented harm, false blocks among safe attempts and sampled outcomes. Complaints, incidents and disagreements are useful review queues. Only complete random samples and censuses with sufficient support get a population flag rate.

For independent, equally weighted binary families, estimate success using current sensitivity and specificity for failure detection. The deterministic 512-draw bootstrap resamples both calibration classes and the random target sample. A census holds its observed rate fixed. The central 95% range is exploratory. Over 20,000 resampled units per draw, over 5% invalid draws, poor separation, impossible estimates or unsupported assumptions withhold correction. Requalify on population shift, changed conditional errors, quality loss or delayed labels. Review correlated, weighted or repeated samples separately. These diagnostics never approve exposure.
