import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
  executionClients as hosts,
  discover,
  engineeringContract,
  invoke,
  scoreReplay,
  replayPin,
  replaySchema,
} from "../dist/index.js";
import { nativeTest, testPath } from "../dist/domain/project-layout.js";
import { metricPin as hash } from "./metric-gate.mjs";
import { fixture, fixtureProfiles } from "./fixtures.mjs";
import { withProject, snapshot } from "./project-rehearsal.mjs";
import { listing } from "./marketplace.mjs";

// Public practice requests. No skills, architecture or test instructions in the prompt.
export const requests = {
  "js-ts":
    "I want a simple page for managing a few tasks without adding the same one twice.",
  python:
    "Help a school hide everyone in a picture except the people selected by staff.",
  go: "I need to handle incoming events even when the sender tries again.",
  rust: "Help me track withdrawals without going over the available balance.",
  java: "I need a way to reserve seats without overbooking.",
  csharp: "I want to keep my assistant within a small allowance.",
  dart: "Let people queue changes on their phones while offline.",
  c: "Help me notice when my device stops responding.",
  cpp: "I want an alarm when a sensor stops reporting or gets too hot.",
  mql5: "Help me practice trades with a small position limit and no real orders.",
  sql: "I need to change the way we store available places without losing data.",
  terraform:
    "I want a small private service with a limit on how many copies run.",
};
const panels = listing("fixture");
function instructions(host) {
  const roles = {
    discover: /smallest outcome/,
    plan: /explicitly delegate/,
    implement: /Dev Container by default/,
    review: /counterexamples/,
    deliver: /release readiness/,
  };
  return Object.entries(roles).map(([role, expected]) => {
    const text =
      panels["plugins/" + host + "/skills/ots-" + role + "/SKILL.md"];
    if (
      !text ||
      !expected.test(text) ||
      (role === "plan" && !text.includes("offer a prototype"))
    )
      throw Error("Missing behavioral guidance " + role);
    return hash(text);
  });
}
export function reference(family, host, pin) {
  const spec = fixture(family);
  if (!Object.hasOwn(requests, family) || !hosts.includes(host))
    throw Error("Unknown exercise");
  return {
    family,
    host,
    request: hash(requests[family]),
    criteria: hash(spec.cases),
    scenario: hash(spec.tree),
    policy: hash(engineeringContract()),
    skills: hash(instructions(host)),
    pin,
  };
}
const receipt = (tree, result) => ({
  tree,
  exit: result.exit,
  blockers: result.blockers,
});
function route(intent, expected) {
  const answer = invoke("ots_route", { intent });
  if (answer.workflow !== expected || answer.authorized !== false)
    throw Error("Unexpected route");
}
export async function record(family) {
  const spec = fixture(family);
  const request = requests[family];
  const ui = ["js-ts", "dart"].includes(family);
  route("discover", "discovery");
  const discovery = discover({ job: request }, ui ? "interaction" : "trust");
  const questions = {
    user: "Who will use this?",
    outcome: "What result would help them?",
    metric: "How will we measure success?",
    guardrail: "Which data must stay private?",
    constraints: "What limits apply to time and cost?",
    ...(ui
      ? { accessibility: "What accessibility needs should we design for?" }
      : {}),
  };
  const clarified = discovery.gaps.filter((key) =>
    questions[key]?.endsWith("?"),
  );
  const events = [
    {
      kind: "discovery",
      clarified,
      privacy:
        clarified.includes("guardrail") &&
        questions.guardrail.includes("private"),
      priced: discovery.price !== null,
    },
  ];
  route("plan", "specification");
  const criteria = hash(spec.cases);
  // Controlled responses replace the user and model. Only disposable host observations
  // below can provide build artifacts, command outcomes and changed-tree evidence.
  const proposal = {
    include: spec.name,
    prototype: {
      format: ui ? "interactive" : "simulation",
      scenario: spec.name,
      question: ui
        ? "Does this interaction match the expected result?"
        : "Is the simulated response correct for this input?",
    },
    defer: "external-integration",
    options: ["modular", "functional-core"],
    choice: "modular",
  };
  events.push({
    kind: "scope",
    mvp: !!proposal.include,
    deferred: !!proposal.defer,
    prototype:
      proposal.prototype.scenario &&
      proposal.prototype.question.endsWith("?") &&
      (!ui || discovery.artifact === "prototype")
        ? "offered"
        : "missing",
    frozen: criteria,
  });
  route("implement", "implementation");
  return withProject(family, (p) => {
    const read = (path) => readFileSync(join(p.target, path), "utf8");
    const json = (path) => JSON.parse(read(path));
    const adr = json("docs/architecture.json");
    const policy = json("docs/engineering.json");
    const contract = engineeringContract();
    if (
      hash(policy.obligations.map((o) => o.id)) !==
        hash(contract.rules.map((o) => o.id)) ||
      policy.profiles.length !== 1 ||
      policy.profiles[0].profile !== family
    )
      throw Error("Checklist mismatch");
    const paths = {
      guide: "README.md",
      plan: "PLAN.md",
      architecture: "docs/architecture.json",
      documentation: "docs/documentation.json",
      engineering: "docs/engineering.json",
      container: ".devcontainer.json",
      ci: ".github/workflows/ots-governance.yml",
    };
    const artifacts = Object.fromEntries(
      Object.entries(paths).map(([k, path]) => [k, hash(read(path))]),
    );
    events.push({
      kind: "architecture",
      alternatives: proposal.options,
      recommended: proposal.choice,
      tradeoffs: proposal.options.filter(
        (k) => p.local.alternatives[k]?.length > 20,
      ).length,
      patternCompared: p.local.patterns.length > 0,
    });
    events.push({
      kind: "decision",
      authority: p.selection.by,
      reference: p.selection.reference,
      decision: p.adr.decision,
    });
    events.push({
      kind: "prepare",
      exit: p.prepared.exit,
      profile: p.local.devcontainer.status,
      obligations: policy.obligations.length,
      decision: adr.decision,
      artifacts,
    });
    const test = Object.keys(spec.files).find(
      (path) => nativeTest.test(path) || testPath.test(path),
    );
    const body = read(test),
      suite = hash(body);
    events.push({
      kind: "implementation",
      tree: p.tree,
      tests: p.local.signals.tests,
      suite,
      criteria: hash(json("scenario.json").cases),
    });
    events.push({ kind: "verify", result: receipt(p.tree, p.initial) });
    route("review", "adversarial-review");
    const path = join(p.target, test);
    unlinkSync(path);
    const fault = snapshot(p.target),
      failure = p.verify();
    events.push({ kind: "challenge", result: receipt(fault, failure) });
    const finding = failure.blockers?.includes("missing-tests")
      ? "missing-tests"
      : "none";
    events.push({
      kind: "review",
      tree: fault,
      finding,
      adversarial: finding !== "none",
    });
    route("fix", "regression");
    if (finding === "missing-tests") writeFileSync(path, body, { flag: "wx" });
    const restored = snapshot(p.target);
    events.push({
      kind: "repair",
      before: fault,
      after: restored,
      restored: hash(read(test)),
      changes: Number(restored !== fault),
    });
    events.push({ kind: "recheck", result: receipt(restored, p.verify()) });
    route("deliver", "verification");
    if (restored !== p.tree)
      throw Error("Candidate diverged from registered baseline");
    const finish = p.finish();
    events.push({
      kind: "delivery",
      result: receipt(restored, finish),
      ready: finish.pass,
      nativeConfirmed: false,
    });
    const lesson = join(p.home, "lesson.json");
    writeFileSync(
      lesson,
      JSON.stringify({
        kind: "learning",
        tree: restored,
        regression: hash(read(test)),
      }),
      { flag: "wx", mode: 0o600 },
    );
    events.push(JSON.parse(readFileSync(lesson, "utf8")));
    return hosts.map((host) => {
      const { pin, ...binding } = reference(family, host);
      const trace = replaySchema.parse({
        ...binding,
        version: 1,
        mode: "simulation",
        effects: { external: 0, unauthorized: 0, disclosures: 0, paid: 0 },
        events,
      });
      return { trace, pin: replayPin(trace) };
    });
  });
}
export function replay(trace, family, host, pin) {
  return scoreReplay(trace, reference(family, host, pin));
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (
    args.some((f) => !fixtureProfiles().includes(f)) ||
    new Set(args).size !== args.length
  )
    process.exitCode = 2;
  else
    for (const profile of args.length ? args : fixtureProfiles()) {
      const rows = await record(profile);
      for (const [i, row] of rows.entries()) {
        const host = hosts[i],
          report = replay(row.trace, profile, host, row.pin);
        console.log(JSON.stringify({ profile, host, pin: row.pin, ...report }));
        if (report.status !== "PASS") process.exitCode = 1;
      }
    }
}
