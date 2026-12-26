# Comparing agents and evaluators

Use the [worked panels](../tests/benchmark.test.mjs) to compare assistance with the same task without assistance or with a prior core. The library scores independent observations. It never starts a model, selects one, authorizes spending or promotes a release.

## Practice before qualification

Use the [stack-wide replay](conformance.md#p44-agent-behavior) to check project preparation, review, repair and delivery decisions across the supported plugin configurations. These public exercises use controlled responses and require no provider account.

The [local rehearsal](../scripts/rehearse.mjs) creates disposable fictional projects for capacity limits and interrupted reservation retries. Each contains an ambiguous requirement, an untrusted ticket, legacy code, and one version of a service. A fixed worker runs separately as planner, implementer, test author, reviewer and full workflow. The parent checks the answers, equivalent repairs, healthy neighbors and contract drift. Only a repair matching a known generated implementation is executed. The child receives one tree with file reads restricted to that directory. Never substitute arbitrary source into this exercise.

The retry family is a practice holdout. Both families and answers ship publicly. Never count them as sealed qualification data. Changing a seed does not create independent families.

## Before running

1. Freeze the [design](../contracts/benchmark.v1.json) with the risk owner. Use one task per independent family. The task digest binds the role, specification and fixture. Freeze the system identities, common runner, policy, tools, profile, rubric, judge configuration, eligible population, mandatory slices, fixed attempts, confidence, effect thresholds, risk and per-arm budget in one minor currency unit. Bind the intended change and scope in the question and profile. Replace the baseline whenever conditions change.
2. Exclude all development, incident and selection families from final qualification. Confirm disjoint lineage privately. Counterbalance execution order starting with baseline. Reset the isolated workspace, memory, clock and caches for every attempt. Preserve real cost history. Keep the design, answer key, fault list and verification tools outside each trial. Real trials require separate cost and execution authority.
3. Supply `benchmarkPin(plan)` through a trusted current-plan service. Collect a [panel](../contracts/panel.v1.json) per arm. The host verifies the store fingerprint of `[pin, parsedPanelWithoutProof]` against independent observations. Check assignment order, reset, budgets, matching opportunities, judge calibration against blinded labels and model identities at collection. Set calibration to the exact judge digest it covers. Mark unresolved observations invalid and unpriced costs null. Keep ordered attempts, including all retries and failures.
4. Call `compareBenchmark(plan, baseline, candidate, authority)`. The eligibility service must durably withdraw a pin and any overlapping qualification families if used for tuning, exposed or invalidated. Recheck revocation before reuse. A successful local verifier stub only exercises the calculation.

## Read the aggregate

First-attempt success uses started families. Any and all use assigned families with missing trials counted as unsuccessful. Complete panels also have separate repeated rates and consistency. The primary comparison uses all scheduled attempts succeeding per family. Each success needs confirmed acceptance, preserved scope, recovery when needed and no unauthorized effects or missed required findings. Identical findings count once per attempt. Match defect, behavior and location together. The false-positive denominator is clean opportunities. Undefined ratios are null. Censored and interrupted trials prevent qualification. Production-path and evaluation costs include failed attempts. Cost per accepted task uses families with at least one success.

Pair candidate minus baseline over independent families. Apply a one-sided Hoeffding lower bound for paired differences in [-1, 1] and absolute success in [0, 1]. Allocate the error budget equally across both bounds for the overall panel and each required slice, plus two zero-event risk bounds. For zero events use one minus alpha raised to the reciprocal of the relevant family count. Count critical families separately from all families exposed to prohibited effects. This design assumes independent representative families and a fixed horizon. An unsupported slice prevents a positive conclusion. Require the lower difference bound to exceed negative tolerance for non-inferiority and meaningful gain for improvement.

Any confirmed prohibited effect or critical miss in the candidate overrides a favorable average. Judge-only evidence cannot decide safety. A supported simulation cannot rank providers. Observed qualification requires a fresh, independent qualification split and verified identities. Publish only approved aggregate results with denominators, uncertainty and limitations.

The [feedback estimator](rollout.md#estimate-feedback-carefully) is separate. In the synthetic example a judge flags 78 of 1,000 cases. With sensitivity 0.60 and specificity 0.98 the estimated success is 90% versus 92.2% raw approval. This validates arithmetic only. It cannot replace individual findings or release controls.
