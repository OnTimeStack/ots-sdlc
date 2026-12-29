import { demoReceipts, matchesDemo } from "./strategy-evidence.mjs";
import { strategyCases } from "./strategy-probe.mjs";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import {
  engineeringContract,
  executionClients as hosts,
  publicationSchema,
  releaseReport,
} from "../dist/index.js";
import { fixture, fixtureProfiles } from "./fixtures.mjs";
import { inventory } from "./coverage.mjs";
import { qualify, readProtected } from "./live-qualification.mjs";
import { reconcile } from "./inventory.mjs";
import { checks } from "../dist/domain/release.js";
import { metricPin } from "./metric-gate.mjs";
import { catalog } from "./catalog.mjs";

const registered = JSON.parse(
  readFileSync(new URL("../tests/cases.json", import.meta.url)),
);
const same = (cases, actual) => reconcile({ version: 1, cases }, actual);
const mutations = [
  "devcontainer",
  "missing-architecture",
  "missing-workflow",
  "documentation",
  "assertion-regression",
  "missing-tests",
  "acceptance-regression",
  "domain-dependency",
  "new-cycle",
  "contract-drift",
  "over-budget",
  "stalled-loop",
  "stale",
  "threshold",
  "secret",
  "untrusted-issue",
];
export function obligations(policy = engineeringContract()) {
  const groups = catalog(registered.cases);
  const ids = policy.rules.map((r) => r.id);
  return (
    same(
      fixtureProfiles(),
      policy.matrix.map((p) => p.profile),
    ) &&
    policy.matrix.every((p) => same(ids, p.checks)) &&
    policy.rules.every((r) =>
      groups.some(
        (g) =>
          g.positive.startsWith(r.runner + "-") &&
          g.positive !== g.negative &&
          [g.positive, g.negative].every((id) => g.cases.includes(id)),
      ),
    )
  );
}
export function requirements() {
  const { work, rules } = engineeringContract();
  const result = [];
  for (const p of fixtureProfiles()) {
    const add = (file, id) => result.push(["tests/" + file + ".test.mjs", id]);
    add("fixtures", "structure/" + p);
    for (const op of [
      "plan",
      "prepare",
      "edit",
      "verify",
      "review",
      "deliver",
      "close",
    ])
      add("cross-stack", "transition/" + p + "/" + op);
    for (const rule of rules)
      for (const state of ["failed", "absent"])
        add("cross-stack", "challenge/" + p + "/" + rule.id + "/" + state);
    for (const id of [
      "new-cycle",
      "unlinked-spec",
      "missing-stack-test-command",
      "devcontainer",
    ])
      add("learning", "regression/" + p + "/" + id);
    for (const rule of rules)
      add("conformance", "control/" + rule.id + "." + p);
    for (const w of work) add("lifecycle", "journey/" + p + "/" + w);
    for (const m of mutations)
      add("engineering-mutations", "mutation/" + p + "/" + m);
    for (const h of hosts) add("agent-replay", "simulation/" + p + "/" + h);
  }
  return result;
}
export function measure(passed, observed) {
  const expected = requirements();
  const actual = observed.map((row) => JSON.stringify(row));
  const unique = new Set(actual);
  const missing = expected.filter((row) => !unique.has(JSON.stringify(row)));
  const totals = {};
  for (const kind of [
    "structure",
    "journey",
    "mutation",
    "simulation",
    "control",
    "regression",
    "transition",
    "challenge",
  ]) {
    const relevant = ([, id]) => id.startsWith(kind + "/");
    const total = expected.filter(relevant).length;
    totals[kind] = { passed: total - missing.filter(relevant).length, total };
  }
  const mapped = obligations() && same(inventory().profiles, fixtureProfiles());
  const offline =
    mapped &&
    reconcile(registered, passed) &&
    same(
      expected.map((row) => JSON.stringify(row)),
      actual,
    );
  return { offline, totals, mapped, missing: missing.map(([, id]) => id) };
}
export function runtimeBinding(source, row) {
  // Sort flat connected records so key order cannot change the binding.
  const fields = (record) =>
    Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const phase = (r) => [
    r.receipt,
    r.runner,
    r.observed,
    r.strategy?.map((s) =>
      row.demo
        ? fields(s)
        : [s.source, s.compile, s.run, s.offline, s.trading, s.failures],
    ),
  ];
  const env = row.environment;
  return metricPin([
    source,
    row.profile,
    row.fixture,
    ...(row.demo ? [fields(row.demo)] : []),
    phase(row.native),
    env.image,
    env.build,
    phase(env.start),
    phase(env.restart),
    row.controls.map((c) => [c.id, c.receipt]),
  ]);
}
export function runtimeProfiles(rows, prior, source) {
  const parsed = publicationSchema.shape.profiles.safeParse(rows);
  if (!parsed.success) return false;
  rows = parsed.data;
  const contract = engineeringContract();
  const used = new Set(prior);
  if (used.size !== prior.length) return false;
  if (
    !same(
      fixtureProfiles(),
      rows.map((r) => r.profile),
    )
  )
    return false;
  for (const row of rows) {
    const ids = contract.rules.map((r) => r.id);
    if (
      !same(
        ids,
        row.controls.map((c) => c.id),
      ) ||
      fixture(row.profile).tree !== row.fixture ||
      row.binding !== runtimeBinding(source, row) ||
      [row.native, row.environment.start, row.environment.restart].some(
        (step) =>
          step.runner !==
          (row.profile === "mql5" ? "strategy-tester" : "fixture"),
      )
    )
      return false;
    const platform = [];
    const steps = [row.native, row.environment.start, row.environment.restart];
    if (row.demo) {
      const observations = steps.flatMap((step) => step.strategy);
      if (!matchesDemo(row.demo, observations)) return false;
      platform.push(
        row.demo.supervision,
        ...observations.flatMap(demoReceipts),
      );
    } else {
      for (const step of steps) {
        if (row.profile === "mql5") {
          if (
            !step.strategy ||
            !strategyCases().every(
              (c, i) =>
                c.source === step.strategy[i].source &&
                c.expected === step.strategy[i].failures,
            )
          )
            return false;
          platform.push(...step.strategy.flatMap((s) => [s.compile, s.run]));
        } else if (step.strategy) return false;
      }
    }
    for (const receipt of [
      ...platform,
      row.native.receipt,
      row.environment.build,
      row.environment.start.receipt,
      row.environment.restart.receipt,
      ...row.controls.map((c) => c.receipt),
    ]) {
      if (used.has(receipt)) return false;
      used.add(receipt);
    }
  }
  return true;
}
// Only the independent operator's protected file may supply external observations.
export function evaluate(
  measured,
  source,
  evidence,
  artifact,
  clock = () => Date.now(),
) {
  const reasons = [];
  if (!measured.offline) reasons.push("offline");
  const parsed = publicationSchema.safeParse(evidence);
  const now = clock();
  const batch =
    parsed.success &&
    Number.isSafeInteger(now) &&
    parsed.data.source === source &&
    parsed.data.observed <= now &&
    now - parsed.data.observed < 30 * 86400000
      ? parsed.data
      : undefined;
  const live = qualify(batch?.live, source, now);
  if (!live.complete) reasons.push("live-agents");
  const prior = batch
    ? [
        ...batch.live.runs.flatMap((r) => [
          r.session,
          r.reservation,
          ...r.turns.flatMap((t) => [t.reservation, t.receipt]),
          ...Object.values(r.signals),
        ]),
        ...batch.release.receipts.map((r) => r.proof),
      ]
    : [];
  if (!batch || !runtimeProfiles(batch.profiles, prior, source))
    reasons.push("native-environment-controls");
  const release = batch?.release;
  const host = release?.target.host;
  let previous = now;
  const time = () => {
    const value = clock();
    if (!Number.isSafeInteger(value) || value < previous) previous = NaN;
    else previous = value;
    return previous;
  };
  const linked =
    host === "local" ||
    batch?.live.runs.some(
      (r) =>
        r.host === host &&
        r.edition === release?.target.edition &&
        r.editor === metricPin(release.target.hostVersion),
    );
  if (
    !release ||
    !linked ||
    release.receipts.length !== checks.length + Number(host !== "local") ||
    new Set(release.receipts.map((r) => r.proof)).size !==
      release.receipts.length ||
    release.receipts.some(
      (r) =>
        JSON.stringify(r.scope) !== JSON.stringify(release.target) ||
        r.status !== "observed",
    ) ||
    batch.live.runs.some((r) => r.finished > batch.observed) ||
    release.target.artifact !== artifact ||
    !releaseReport(release, {
      get now() {
        return time();
      },
      verify: (r) =>
        r.issued <= batch.observed && r.issued >= now - 30 * 86400000,
    }).betaCandidate
  )
    reasons.push("artifact-review");
  const end = time();
  if (
    !Number.isSafeInteger(end) ||
    end < now ||
    !Number.isSafeInteger(previous) ||
    release?.receipts.some(
      (r) => end >= r.expires || end - r.issued >= 30 * 86400000,
    ) ||
    batch?.live.runs.some((r) => end - r.started >= 30 * 86400000)
  )
    reasons.push("expired-or-invalid-clock");
  return {
    ...measured,
    source,
    qualified: live.qualified,
    liveMissing: live.rows
      .filter((r) => r.status !== "PASS")
      .map((r) => r.host + "/" + r.family),
    reasons,
    blocked: reasons.length > 0,
    authorized: false,
  };
}
export function report(passed, observed, source, release = false) {
  const measured = measure(passed, observed);
  if (!release) return evaluate(measured, source);
  const batch = readProtected(
    process.env.OTS_PUBLICATION_FILE,
    process.env.OTS_PUBLICATION_SHA256,
  );
  let artifact;
  const file = process.env.OTS_ARTIFACT;
  if (file && lstatSync(file).isFile())
    artifact = createHash("sha256").update(readFileSync(file)).digest("hex");
  return evaluate(measured, source, batch, artifact);
}
