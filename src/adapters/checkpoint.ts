import { capabilities } from "../domain/host-protocol.js";
import { z } from "zod";
import { stages } from "../domain/workflow.js";
import {
  engineeringContract,
  engineeringScope,
} from "../domain/conformance.js";
import { evaluateConformance } from "./conformance.js";

// The protected caller selects the operation from the intercepted effect.
// A project cannot lower the required horizon by supplying a shorter plan.
const horizons = {
  plan: "discovery",
  prepare: "baseline",
  edit: "preparation",
  verify: "implementation",
  review: "verification",
  deliver: "delivery",
  close: "complete",
} as const;
export const operationSchema = z.enum(
  Object.keys(horizons) as (keyof typeof horizons)[],
);
const skills = {
  discovery: "ots-discover",
  specification: "ots-plan",
  baseline: "ots-plan",
  preparation: "ots-implement",
  implementation: "ots-implement",
  verification: "ots-implement",
  review: "ots-review",
  delivery: "ots-deliver",
  observation: "ots-deliver",
  learning: "ots-deliver",
  complete: null,
} as const;
export function checkpoint(
  operation: keyof typeof horizons,
  input: unknown,
  facts: unknown[],
  now: number,
  trust: Parameters<typeof evaluateConformance>[3] & {
    activation: (pin: string) => boolean;
  },
) {
  if (!Object.hasOwn(horizons, operation)) throw Error("Unknown transition");
  const through = horizons[operation];
  const scope = engineeringScope.parse(input);
  if (scope.through !== through) throw Error("Wrong horizon");
  const report = evaluateConformance(scope, facts, now, trust);
  let activated = false;
  try {
    activated = trust.activation(report.pin) === true;
  } catch {
    /* An unavailable observer never establishes discovery. */
  }
  const rules = engineeringContract().rules;
  const unresolved = new Set(
    report.results
      .filter((row) => row.status === "UNKNOWN" || row.status === "FAIL")
      .map((row) => row.rule),
  );
  const first = stages.find((stage) =>
    rules.some((r) => r.stage === stage && unresolved.has(r.id)),
  );
  const stage = !activated
    ? "discovery"
    : (first ?? stages[stages.indexOf(through) + 1] ?? "complete");
  return {
    ...report,
    operation,
    stage,
    skill: skills[stage],
    activated,
    status: !activated && report.status === "PASS" ? "UNKNOWN" : report.status,
    hold: !activated || report.status !== "PASS",
  };
}

// Trusted launchers can load instructions without sending a model request.
// Never pass project text or execute a project-selected command here.
type Skill = NonNullable<(typeof skills)[keyof typeof skills]>;
type Transition = Parameters<typeof checkpoint>[0];
type Ports = {
  observe: (operation: Transition) => {
    scope: unknown;
    facts: unknown[];
  };
  trust: Parameters<typeof checkpoint>[4];
  current: (pin: string) => boolean;
  load: (skill: Skill, pin: string) => boolean;
};
export function connectLifecycle(host: unknown, ports: Ports) {
  const adapter = capabilities(host);
  function intercept(operation: Transition) {
    const held = { hold: true, authorized: false, loaded: false } as const;
    try {
      operationSchema.parse(operation);
      if (!adapter.telemetry || adapter.simulated || !adapter.signals.length)
        return held;
      const observed = ports.observe(operation);
      const scope = engineeringScope.parse(observed.scope);
      const facts = observed.facts;
      const result = checkpoint(
        operation,
        scope,
        facts,
        Date.now(),
        ports.trust,
      );
      if (ports.current(result.pin) !== true) return held;
      if (result.skill && ports.load(result.skill, result.pin) !== true)
        return held;
      if (ports.current(result.pin) !== true || Date.now() >= scope.expires)
        return held;
      return { ...result, loaded: result.skill !== null };
    } catch {
      return held;
    }
  }
  return {
    mode: adapter.automatic ? "hook" : "launcher",
    start: () => intercept("plan"),
    intercept,
  };
}
