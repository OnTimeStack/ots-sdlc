# Deterministic metric comparison

## P30 scope and acceptance

Compare a new run to a frozen, versioned reference. Use one portable local evaluator across products. Keep data collection and model execution outside the comparison.

| Given | When | Then |
| --- | --- | --- |
| A complete run | Every case satisfies its limits | Report a technical pass without granting release |
| A rare failure | Another case improves | Preserve the failure and identify the affected case and metric |
| Missing observations or a changed dataset | Compare revisions | Return unknown, never a pass |

## Use with a product

Import `metricPin` and `compareMetrics` from [the standalone module](../scripts/metric-gate.mjs). Node 24 is sufficient. See [executable examples](../tests/metrics.test.mjs). Copy the exact module and MIT notice when a product needs an offline runner. Compare the copied bytes on upgrades.

1. Predeclare the dataset digest, evaluator digest, runtime profile digest, baseline artifact digest and cases. Each case has a unique ID, a category and a list of named rules. Use nonnegative safe integers in a documented unit such as counts, milliseconds or millionths. Each rule specifies a minimum or maximum, absolute limit, measured baseline and allowed regression from that baseline. Use zero tolerance for critical risks.
2. Save the reference and its `metricPin(reference)` separately under independent control. The pin covers the entire JSON reference including order. Freeze thresholds before seeing candidate measurements. A changed sample, evaluator or environment needs a new reference.
3. Collect the candidate artifact digest, matching dataset, evaluator and runtime digests, and exactly one metric value per rule for each case. Call `compareMetrics(reference, trustedPin, run)`. Missing, duplicate, malformed or incomparable evidence gives `unknown`. A limit violation or excess regression gives `fail`. Report individual failures and category totals. Only `pass` satisfies this check.

A digest binds bytes, not provenance. A trusted runner must validate the artifact, compute measurements itself and keep inputs separate from the candidate. This check cannot certify real-world accuracy, replace independent holdouts or authorize deployment. Use [quality controls](quality.md) for wider qualification and [experiments](experiment.md) for bounded execution.
