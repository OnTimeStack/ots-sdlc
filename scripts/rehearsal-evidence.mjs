import { planConformance } from "../dist/index.js";
import { nativePlan, evaluateNative } from "./native.mjs";
import { metricPin as hash } from "./metric-gate.mjs";

// Independent expectations prevent an omitted policy row from silently removing its own test.
const due = {
  discovery: "DISC-01 SEC-01 COST-01 G01 G02 G06",
  specification: "SPEC-01 EVAL-01 PRIV-01 UX-01",
  baseline: "ARCH-01 PATTERN-01",
  preparation: "ENV-01 G03",
  implementation: "LANG-01 DOC-01 G07",
  verification: "BUILD-01 EVAL-02 QA-01 COVER-01 MUT-01 G04 G05 AI-01",
  review: "SOLID-01 REV-01",
  delivery: "CI-01 OBS-01 REL-01",
  observation: "G08",
  learning: "LEARN-01",
  complete: "",
};
const conditions = {
  "PRIV-01": "personalData",
  "UX-01": "ui",
  G04: "schemaChange",
  "AI-01": "ai",
  "OBS-01": "deployment",
  G08: "deployment",
};
export function simulatedReports(ctx, spec) {
  const common = {
    version: 1,
    runtime: ctx.toolchain,
    evaluator: ctx.evaluator,
    dataset: hash(spec.cases),
  };
  const reference = {
    ...common,
    artifact: hash("control"),
    cases: spec.cases.map(([id]) => ({
      id,
      category: "boundary",
      rules: [
        {
          name: "errors",
          direction: "max",
          limit: 0,
          baseline: 0,
          tolerance: 0,
        },
      ],
    })),
  };
  const run = {
    ...common,
    artifact: ctx.tree,
    cases: spec.cases.map(([id, n, ok]) => ({
      id,
      values: {
        errors: Number(
          (n >= 0 && n <= spec.cases.find((c) => c[0] === "boundary")[1]) !==
            ok,
        ),
      },
    })),
  };
  const tests = spec.cases.map(([id]) => id);
  const manifest = [
    {
      profile: spec.profile,
      tests,
      coverage: 10000,
      mutation: 10000,
      coverageUnits: tests.length,
      mutationUnits: 1,
      reference: hash(reference),
    },
  ];
  const data = {
    build: { exit: 0, artifact: ctx.tree },
    test: { exit: 0, cases: tests.map((id) => ({ id, status: "pass" })) },
    coverage: { hit: tests.length, total: tests.length },
    mutation: { hit: 1, total: 1 },
    metrics: { reference, run },
  };
  return { manifest, data };
}
export function milestone(ctx, spec, through, omit) {
  const { manifest, data } = simulatedReports(ctx, spec);
  const input = { ...ctx, through, cases: hash(manifest) };
  const session = planConformance(input).sessions[0];
  const active = [];
  for (const [stage, rules] of Object.entries(due)) {
    for (const rule of rules.split(" ").filter(Boolean)) {
      if (!conditions[rule] || ctx.features[conditions[rule]])
        active.push(rule + "." + spec.profile);
    }
    if (stage === through) break;
  }
  if (
    session.protocol.base
      .map((r) => r.id)
      .sort()
      .join() !== active.sort().join()
  )
    throw Error("Unexpected stage obligations");
  const native = nativePlan(input, manifest);
  const exclude = omit + "." + spec.profile;
  const reports = native
    .filter((r) => r.id !== exclude)
    .map(({ id, tool, binding, kind }) => ({
      id,
      tool,
      binding,
      data: data[kind],
    }));
  const shared = session.protocol.base
    .filter((g) => g.id !== exclude && !native.some((r) => g.id === r.id))
    .map(({ id, observer }) => ({
      id,
      observer,
      binding: session.binding,
      outcome: "pass",
      critical: true,
      disputed: false,
      receipt: hash([session.binding, id]),
    }));
  const synthetic = () => true;
  return evaluateNative(input, manifest, reports, shared, 1, {
    scope: synthetic,
    report: synthetic,
    fact: synthetic,
  });
}
