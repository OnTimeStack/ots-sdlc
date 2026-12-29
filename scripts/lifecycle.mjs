import {
  simulatedExperience,
  simulatedRefinement,
} from "./refinement-fixture.mjs";
import { milestone, simulatedReports } from "./rehearsal-evidence.mjs";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  engineeringContract,
  planConformance,
  openWorkflow,
  planPin,
  controls,
  trace,
  specialistPlan,
} from "../dist/index.js";
import { metricPin as hash } from "./metric-gate.mjs";
import { fixtureProfiles } from "./fixtures.mjs";
import { boundaryDefect } from "./probe-fixtures.mjs";
import { withProject, snapshot } from "./project-rehearsal.mjs";

const policy = engineeringContract();
const limits = {
  attempts: 4,
  stall: 2,
  deletions: 0,
  bytes: 65536,
  seconds: 100,
  output: 2048,
};
const kinds = [
  "problem",
  "hypothesis",
  "alternative",
  "metric",
  "guardrail",
  "requirement",
  "decision",
  "contract",
  "scenario",
  "code",
  "release",
  "observation",
];
const modes = {
  new: "feature",
  existing: "characterization",
  feature: "feature",
  fix: "fix",
  refactor: "characterization",
  dependency: "migration",
  incident: "fix",
  migration: "migration",
  "pull-request": "characterization",
  resume: "feature",
};

export function workflowScope(spec, work, through = "complete") {
  const { profile, tree } = spec;
  return {
    version: 1,
    tenant: "synthetic",
    task: profile + "-" + work,
    actor: "fixture",
    purpose: "rehearsal",
    expires: 1000,
    profiles: [profile],
    work,
    through,
    tree,
    policy: hash(policy),
    environment: hash(profile),
    toolchain: hash(["simulation", profile]),
    cases: hash(spec.cases),
    evaluator: hash("boundary-v1"),
    features: {
      ui: ["js-ts", "dart"].includes(profile),
      schemaChange: work === "migration" || profile === "sql",
      ai: profile === "csharp",
      personalData: profile === "python",
      deployment: !["existing", "pull-request"].includes(work),
    },
  };
}
function planFor(project, work) {
  const { spec, plan, adr } = project;
  const ctx = workflowScope({ ...spec, tree: project.tree }, work),
    { name, broken } = boundaryDefect(spec.files);
  ctx.cases = hash(simulatedReports(ctx, spec).manifest);
  const obligations = planConformance({ ...ctx, through: "verification" })
    .checks.filter((c) => c.active)
    .map((c) => c.rule);
  const artifacts = [];
  for (const kind of kinds) {
    const prior = artifacts.at(-1);
    const digest = hash([
      kind,
      work,
      spec.name,
      kind === "decision" ? adr : kind === "code" ? ctx.tree : plan,
    ]);
    artifacts.push({
      kind,
      id: kind,
      digest,
      depends: prior ? [{ id: prior.id, digest: prior.digest }] : [],
    });
  }
  const criterion = "requirement";
  const workflow = {
    version: 1,
    tenant: ctx.tenant,
    task: ctx.task,
    parent: null,
    revision: 1,
    spec: hash(plan),
    tree: ctx.tree,
    environment: "local",
    policy: ctx.policy,
    tools: ctx.toolchain,
    skill: hash(work),
    evaluator: ctx.evaluator,
    actor: ctx.actor,
    mode: modes[work],
    architecture: adr.decision,
    profile: "standard",
    obligations,
    invariants: ["behavior"],
    expires: ctx.expires,
    artifacts,
    evaluation: null,
    limits,
    phaseLimits: limits,
    grants: [work === "new" ? "create" : "edit", "test"].map((action) => ({
      stage: "implementation",
      action,
      path: name,
      criterion,
    })),
  };
  const range = {
    path: name,
    first: 1,
    last: spec.files[name].split("\n").length,
    criterion,
    scenario: "scenario",
    run: work,
    origin: "tool",
    witness: hash(spec.files[name]),
  };
  const tests = ["assertion", "pass", "pass"].map((outcome, i) => ({
    outcome,
    tree: i ? ctx.tree : hash({ ...spec.files, [name]: broken }),
    scenario: "scenario",
    assertion: ctx.cases,
  }));
  return { workflow, range, tests, ctx };
}

// Exercise the real state machine using a private journal and explicitly synthetic observations.
// Test evidence never leaves this directory or grants authority to a host.
export function replay(project, work, omit) {
  const { target, home, initial } = project;
  const { workflow, range, tests, ctx } = planFor(project, work);
  const task = workflow.task,
    pin = planPin(workflow);
  const directory = join(home, task);
  mkdirSync(directory, { mode: 0o700 });
  const proof = { signer: "simulation", receipt: hash([task, pin]) };
  const open = () =>
    openWorkflow({
      checkout: target,
      directory,
      now: () => 1,
      current: (id) => (id === task ? pin : null),
      verify: (b, p) =>
        b.pin === pin &&
        b.ticket.task === task &&
        p.receipt === proof.receipt &&
        p.signer === proof.signer,
      refinement: simulatedRefinement(),
      review: {
        // Synthetic evidence restricted to this local workflow simulation.
        specialists: (binding, stage) =>
          specialistPlan
            .slice(0, stage === "verification" ? -1 : undefined)
            .map(({ role }) => ({
              ...binding,
              role,
              ...simulatedExperience(role, binding.revision),
              reviewer: "simulated-" + role,
              context: hash([role, "context"]),
              receipt: hash([role, "receipt"]),
              output: hash([role, "output"]),
              start: role === "integration" ? 3 : 1,
              end: role === "integration" ? 4 : 2,
              result: "pass",
            })),
        attestSpecialist: (row) => row.reviewer === "simulated-" + row.role,
        snapshot: (binding) => ({
          ...binding,
          version: 1,
          scope: "task",
          base: null,
          context: pin,
          reviewer: null,
          total: 1,
          visited: 1,
          excluded: 0,
          unresolved: 0,
          required: ["delivery"],
          probes: [
            {
              kind: "delivery",
              limit: 0,
              observed: initial.blockers.length,
              scenario: "scenario",
              requirement: "requirement",
              location: "candidate",
              line: 1,
              evidence: hash(initial),
            },
          ],
          baseline: [],
          suggestions: [],
        }),
        attest: (s) => s.pin === pin && s.revision === ctx.tree,
      },
    });
  let w = open();
  const stages = [],
    identity = { host: "offline", run: work, model: null };
  try {
    if (w.start(workflow).status !== "active") throw Error("Rejected plan");
    let state = w.claim(task, identity, 60);
    for (const stage of policy.stages) {
      if (state.stage !== stage) throw Error("Missing stage " + stage);
      const decision = milestone(ctx, project.spec, stage, omit);
      stages.push(stage);
      if (decision.status !== "PASS")
        return { work, stages, held: stage, authorized: false };
      if (stage === "complete") break;
      const event = { type: "advance", proof };
      if (stage === "baseline" || stage === "review") event.choice = "skip";
      if (stage === "implementation") {
        if (work === "resume") {
          const prior = state.ticket;
          if (w.apply(prior, { type: "interrupt" }).status !== "interrupted")
            throw Error("Interruption failed");
          w.close();
          w = open();
          state = w.claim(task, { ...identity, run: "resumed" }, 60);
          if (
            state.stage !== stage ||
            state.ticket.lease <= prior.lease ||
            w.apply(prior, { type: "cancel" }).status !== "held"
          )
            throw Error("Lease replay");
        }
        const request = {
          attempt: "check",
          operation: "fixture",
          action: "test",
          path: range.path,
          criterion: range.criterion,
          bytes: 0,
          output: 1,
        };
        state = w.apply(state.ticket, { type: "reserve", request });
        if (state.pending !== "check") throw Error("Reservation failed");
        if (
          hash(readFileSync(join(target, range.path), "utf8")) !== range.witness
        )
          throw Error("Source drift");
        state = w.apply(state.ticket, {
          type: "settle",
          attempt: "check",
          proof,
          milestone: "behavior",
        });
        event.tests = tests;
        event.ranges = [range];
      }
      if (stage === "verification" && snapshot(target) !== ctx.tree)
        throw Error("Candidate drift");
      if (stage === "verification")
        event.checks = controls(workflow).filter((id) => id !== omit);
      if (stage === "observation" || stage === "learning") {
        state = w.apply(state.ticket, {
          type: "observe",
          note:
            stage === "observation" ? "fixture-result" : "retain-boundary-case",
          category: work,
        });
      }
      state = w.apply(state.ticket, event);
      if (state.status === "held")
        return { work, stages, held: stage, authorized: false };
    }
    return {
      work,
      stages,
      held: null,
      authorized: false,
      trace: trace(workflow.artifacts, "observation", "inputs"),
      live: project.local.pass ? "UNEXPECTED" : "UNKNOWN",
    };
  } finally {
    w.close();
  }
}

export function exercise(profile) {
  return withProject(profile, (p) => {
    const journeys = policy.work.map((work) => replay(p, work));
    if (journeys.some((r) => r.held || r.live !== "UNKNOWN"))
      throw Error("Incomplete rehearsal");
    return {
      profile,
      scope: "synthetic",
      structure: p.initial.pass,
      environment: p.local.devcontainer.status,
      deliveryBlockers: p.local.blockers,
      journeys,
      authorized: false,
    };
  });
}
if (import.meta.main) {
  const selection = process.argv.slice(2);
  if (selection.some((id) => !fixtureProfiles().includes(id)))
    process.exitCode = 2;
  else
    for (const profile of selection.length ? selection : fixtureProfiles())
      console.log(JSON.stringify(await exercise(profile)));
}
