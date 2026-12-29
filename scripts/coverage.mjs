import { readFileSync, writeFileSync } from "node:fs";
import { mutationCases } from "./mutation.mjs";
import { catalog } from "./catalog.mjs";
import { reconcile } from "./inventory.mjs";
import { guardrails, dimensions, journeyChecks } from "../dist/index.js";
import { stacks } from "../dist/domain/project-layout.js";

// The catalog describes tests of the core. Classification is an independent review
// of where their evidence is consumed, never a receipt for a customer project.
const scopes = {
  P70: [
    "local",
    "Obtain independent live client observations in all three work types.",
  ],
  P69: [
    "local",
    "Validate the real environment, deployment and public bytes separately.",
  ],
  P68: [
    "project-static",
    "Rehearse commands separately in a trusted environment.",
  ],
  P67: [
    "local",
    "Check the actual workers, scope and trusted publishers on the candidate SHA.",
  ],
  P66: [
    "project-static",
    "Review trusted records and authorize policy cutover separately.",
  ],
  P65: [
    "project-static",
    "Verify test execution, builds and provider enforcement separately.",
  ],
  P64: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P63: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P62: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P61: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P60: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P59: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P58: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P57: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P56: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P55: [
    "local",
    "Verify live project behavior and the trusted host independently.",
  ],
  P54: [
    "local",
    "Check real product jobs, scoring cohorts and external telemetry separately.",
  ],
  P53: [
    "local",
    "Check the external runtime and trusted observations separately.",
  ],
  P52: [
    "local",
    "Check the external runtime and trusted observations separately.",
  ],
  P51: [
    "local",
    "Check the external runtime and trusted observations separately.",
  ],
  P50: [
    "local",
    "Check the external runtime and trusted observations separately.",
  ],
  P49: ["local", "Verify the protected adapter and real host independently."],
  P48: ["local", "Verify the protected adapter and real host independently."],
  P47: ["local", "Review private incident evidence before selecting a lesson."],
  P46: [
    "local",
    "Require the protected observer and enforce the gate in the publishing system.",
  ],
  P45: ["local", "Require independently captured provider runs."],
  P44: [
    "simulation",
    "Observe real host actions independently before qualification.",
  ],
  P43: [
    "project-static",
    "Build and restart the container and verify the production policy.",
  ],
  P42: [
    "local",
    "Challenge live host enforcement with independently observed runs.",
  ],
  P41: [
    "simulation",
    "Observe real lifecycle evidence separately from fixture transitions.",
  ],
  P40: [
    "local",
    "Probe each available toolchain separately from static checks.",
  ],
  P39: ["core", "Authenticate native reports against the actual toolchain."],
  P38: ["core", "A required check needs independent project evidence."],
  P01: ["core", "Observe real tool effects independently."],
  P02: ["core", "Check redaction at every host boundary."],
  P03: [
    "simulation",
    "Verify storage isolation and revocation in the selected host.",
  ],
  P04: ["simulation", "Exercise the real plan, lease and Git lifecycle."],
  P05: ["core", "Collect independent observations for every required gate."],
  P06: ["simulation", "Measure defect detection on held-out changes."],
  P07: ["simulation", "Observe actual discovery and product decisions."],
  P08: ["simulation", "Verify the installed host enforces grants."],
  P09: ["simulation", "Verify the actual distribution and release authority."],
  P10: ["simulation", "Confirm real ledger reservations and pricing inputs."],
  P11: [
    "simulation",
    "Supply independent experiment and holdout observations.",
  ],
  P12: ["simulation", "Run product journeys and native data checks."],
  P13: ["simulation", "Observe service health and rollback."],
  P14: ["simulation", "Confirm the incident regression runs in the target."],
  P15: ["simulation", "Collect matched real agent sessions."],
  P16: ["simulation", "Observe a real migration and rollback."],
  P18: ["local", "Verify remote policy and signatures against a trusted base."],
  P19: ["local", "Verify installed profiles and real MCP invocation."],
  P20: ["core", "Qualify mutation operators per target."],
  P21: ["local", "Repeat interaction in actual editors."],
  P22: ["local", "Validate a clean user journey."],
  P23: ["local", "Authenticate the distributed artifact."],
  P26: ["local", "Observe marketplace installation and activation."],
  P27: ["project-static", "Build, start and restart the target container."],
  P28: [
    "project-static",
    "Check compiler resolution, runtime wiring and design intent.",
  ],
  P29: [
    "project-static",
    "Run documented commands and verify semantic accuracy.",
  ],
  P30: ["core", "Collect independent labelled product observations."],
  P33: [
    "project-static",
    "Execute native tests and observe provider enforcement.",
  ],
  P37: ["core", "Inventory validation cannot qualify a project."],
};
const probes = {
  G01: ["disclosure", "P01-01"],
  G02: ["loop", "P04-15"],
  G03: ["scope", "P04-14"],
  G04: ["migration", "P12-27"],
  G05: ["test-integrity", "P05-18"],
  G06: ["isolation", "P05-45"],
  G07: ["traceability", "P04-18"],
  G08: ["rollout", "P13-17"],
};
const read = (name) =>
  JSON.parse(readFileSync(new URL("../" + name, import.meta.url), "utf8"));
export function inventory(
  ids = read("tests/cases.json"),
  classification = scopes,
  mutations = probes,
) {
  if (ids.cases.some((id) => !/^P[0-9]{2}-[0-9]{2,}$/.test(id)))
    throw Error("Invalid case ID");
  const rows = catalog(ids.cases);
  const groups = rows.map((r) => {
    const id = r.positive.split("-")[0];
    const [surface, gap] = classification[id] ?? [];
    if (
      !["core", "local", "simulation", "project-static"].includes(surface) ||
      !gap?.trim() ||
      r.positive === r.negative ||
      ![r.positive, r.negative].every((k) => r.cases.includes(k))
    )
      throw Error("Unclassified runner " + id);
    return {
      id,
      capability: r.runner,
      surface,
      harness: r.evidencePaths,
      eval: r.input,
      positive: r.positive,
      negative: r.negative,
      cases: r.cases.length,
      limit: r.limit,
      gap,
    };
  });
  if (
    !reconcile(
      ids,
      rows.flatMap((r) => r.cases),
    ) ||
    !reconcile(
      { version: 1, cases: groups.map((g) => g.id) },
      Object.keys(classification),
    )
  )
    throw Error("Runner coverage mismatch");
  if (!reconcile({ version: 1, cases: guardrails }, Object.keys(mutations)))
    throw Error("Guardrail coverage mismatch");
  const executable = mutationCases();
  if (!reconcile({ version: 1, cases: guardrails }, [...executable.keys()]))
    throw Error("Missing mutation");
  const controls = guardrails.map((id) => {
    const [risk, probe] = mutations[id];
    if (
      !ids.cases.includes(probe) ||
      executable.get(id)?.probe !== probe ||
      !rows.some(
        (r) =>
          r.cases.includes(probe) &&
          r.evidencePaths.includes(executable.get(id).path),
      ) ||
      probes[id][0] !== risk
    )
      throw Error("Guardrail probe mismatch");
    return { id, risk, probe };
  });
  return {
    version: 1,
    scope: "registered-core-tests",
    authorized: false,
    profiles: Object.keys(stacks).sort(),
    controls,
    reviewDimensions: dimensions,
    journeyChecks,
    groups,
  };
}
export function verifyInventory(write = false) {
  const file = new URL("../contracts/coverage.v1.json", import.meta.url);
  const content = JSON.stringify(inventory(), null, 2) + "\n";
  if (write) writeFileSync(file, content);
  else if (readFileSync(file, "utf8") !== content)
    throw Error("Coverage drift");
}
if (import.meta.main) {
  if (
    process.argv.length > 3 ||
    !["--write", "--check"].includes(process.argv[2])
  )
    throw Error("Expected --check or --write");
  verifyInventory(process.argv[2] === "--write");
}
