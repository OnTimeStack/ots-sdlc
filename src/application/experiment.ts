import { z } from "zod";
import {
  fixture,
  observation,
  productionCandidate,
  type Experiment,
  type Observation,
} from "../domain/experiment.js";
import { digest, type Plan } from "../domain/workflow.js";
export type TrialAuthority = {
  now: () => number;
  current: () => string | null;
  task: (id: string) => string | null;
  killed: (id: string) => boolean;
  verify: (binding: string, proof: string) => boolean;
  start: (plan: Plan) => { status: string; stage?: string };
};
type Phase =
  | "active"
  | "expired"
  | "exhausted"
  | "cancelled"
  | "failed"
  | "succeeded"
  | "redesign"
  | "discarded"
  | "transferring"
  | "started";
export type TrialState = {
  pin: string;
  status: Phase;
  clock: number;
  end: number;
  expires: number;
  disposed: boolean;
  attempts: number;
  spent: number;
  directory: string;
  marker: string;
  identity: string;
  pending: { id: string; caseId: string; cents: number } | null;
  observations: (Observation & { caseId: string })[];
};
type Ports = TrialAuthority & {
  hash: (value: unknown) => string;
  update: <T>(fn: (s: TrialState) => T) => T;
  owns: (s: TrialState) => boolean;
  cleanup: (s: TrialState) => boolean;
  execute: (
    input: z.infer<typeof fixture>,
    seconds: number,
  ) => { score: number; baseline: number } | null;
};
const held = { status: "held", authorized: false } as const;
export function lifecycle(exp: Experiment, p: Ports) {
  const pin = p.hash(exp);
  function active() {
    return (
      p.current() === pin &&
      p.task(exp.plan.task) === p.hash(exp.plan) &&
      p.killed(exp.killSwitch) === false
    );
  }
  function tick(s: TrialState) {
    const now = z.int().nonnegative().parse(p.now());
    if (s.pin !== pin || now < s.clock) throw Error("Invalid clock or binding");
    s.clock = now;
    if (s.status === "active") {
      if (now >= Math.min(s.expires, s.end)) s.status = "expired";
      else if (!active() || s.disposed || !p.owns(s)) s.status = "cancelled";
    }
  }
  function view(s: TrialState) {
    return {
      status: s.status,
      expires: s.expires,
      spent: s.spent,
      pending: s.pending?.cents ?? 0,
      inFlight: active() ? (s.pending?.id ?? null) : null,
      attempts: s.attempts,
      disposed: s.disposed,
      outcome: s.pending
        ? "unknown"
        : s.status === "succeeded"
          ? "success"
          : s.status === "failed"
            ? "failure"
            : "inconclusive",
      observations: active() ? structuredClone(s.observations) : [],
      authorized: false,
    };
  }
  function apply<T>(fn: (s: TrialState) => T) {
    return p.update((s) => {
      tick(s);
      return fn(s);
    });
  }
  function begin(caseId: string, cents: number, proof: string) {
    return apply((s) => {
      if (s.status !== "active") return view(s);
      if (
        s.pending ||
        !exp.sample.some((x) => x.id === caseId) ||
        !Number.isSafeInteger(cents) ||
        cents < 0 ||
        !digest.safeParse(proof).success
      )
        return held;
      const id = p.hash([pin, s.attempts, caseId, cents]);
      if (p.verify(p.hash(["reserve", pin, id, caseId, cents]), proof) !== true)
        return held;
      tick(s);
      if (s.status !== "active") return view(s);
      if (s.spent + cents > exp.maxCents || s.attempts >= exp.maxAttempts) {
        s.status = "exhausted";
        return view(s);
      }
      s.attempts++;
      s.pending = { id, caseId, cents };
      return { ...view(s), id };
    });
  }
  function observe(id: string, input: unknown, proof: string) {
    const row = observation.parse(input);
    return apply((s) => {
      const r = s.pending;
      if (
        !r ||
        r.id !== id ||
        row.cents > r.cents ||
        p.verify(p.hash(["observation", pin, r, row]), digest.parse(proof)) !==
          true
      )
        return held;
      tick(s);
      s.spent += row.cents;
      s.pending = null;
      if (s.status !== "active") return view(s);
      s.observations.push({ ...row, caseId: r.caseId });
      if (row.score <= exp.failure || row.score < row.baseline)
        s.status = "failed";
      else if (
        exp.sample.every((x) =>
          s.observations.some((o) => o.caseId === x.id),
        ) &&
        s.observations.every(
          (x) => x.score >= exp.success && !x.confounders.length,
        )
      )
        s.status = "succeeded";
      else if (
        s.attempts >= exp.maxAttempts ||
        s.observations.filter(
          (x) => x.score < exp.success || x.confounders.length,
        ).length >= Math.min(exp.plan.limits.stall, exp.plan.phaseLimits.stall)
      )
        s.status = "exhausted";
      return view(s);
    });
  }
  function run(id: string, input: unknown, proof: string) {
    if (exp.metric !== "accuracy") return held;
    const data = fixture.parse(input);
    const limits = [exp.plan.limits, exp.plan.phaseLimits];
    if (
      limits.some(
        (l) => l.bytes < JSON.stringify(data).length || l.output < 128,
      )
    ) {
      return apply((s) => {
        if (s.status === "active") s.status = "exhausted";
        return view(s);
      });
    }
    if (exp.sample.find((x) => x.id === id)?.fixture !== p.hash(data))
      return held;
    const r = begin(id, 0, proof);
    if (!("id" in r)) return r;
    const seconds = apply((s) =>
      s.status === "active" && s.pending?.id === r.id
        ? Math.min(s.expires, s.end) - s.clock
        : 0,
    );
    const result = seconds > 0 ? p.execute(data, seconds) : null;
    if (!result)
      return apply((s) => {
        if (s.status === "active") s.status = "cancelled";
        return view(s);
      });
    return observe(r.id, { ...result, cents: 0, confounders: [] }, proof);
  }
  function promote(input: unknown) {
    try {
      const entry = apply((s) => {
        if (
          s.status !== "succeeded" ||
          s.disposed ||
          !p.owns(s) ||
          s.pending ||
          !active() ||
          s.clock >= Math.min(s.expires, s.end)
        )
          return held;
        if (input == null)
          return { status: "review-required", authorized: false } as const;
        const q = productionCandidate(exp, input, s.clock),
          target = p.hash(q.plan);
        const { checks, ...request } = q;
        if (
          p.task(q.plan.task) !== target ||
          !checks.every(
            (x) =>
              p.verify(
                p.hash(["promote", pin, s.observations, request, x.id]),
                x.receipt,
              ) === true,
          )
        )
          return held;
        const now = p.now();
        if (
          !Number.isSafeInteger(now) ||
          now < s.clock ||
          now >=
            Math.min(
              s.expires,
              s.end,
              q.plan.expires,
              q.plan.evaluation?.expires ?? q.plan.expires,
            ) ||
          !active() ||
          p.task(q.plan.task) !== target
        )
          return held;
        s.status = "transferring";
        return { plan: q.plan };
      });
      if (!("plan" in entry)) return entry;
      const task = p.start(entry.plan);
      if (task.status !== "active" || task.stage !== "discovery") return held;
      return p.update((s) => {
        s.status = "started";
        return { status: "started", task, authorized: false };
      });
    } catch {
      return held;
    }
  }
  return {
    begin,
    observe,
    run,
    promote,
    status: () => apply(view),
    cancel: () =>
      apply((s) => {
        if (s.status === "active" || s.status === "succeeded")
          s.status = "cancelled";
        return view(s);
      }),
    redesign: () =>
      apply((s) => {
        if (!s.pending && !["started", "transferring"].includes(s.status))
          s.status = "redesign";
        return view(s);
      }),
    extend: (until: number, proof: string) =>
      apply((s) => {
        if (
          s.status !== "active" ||
          !Number.isSafeInteger(until) ||
          until <= s.expires ||
          until > s.end ||
          p.verify(
            p.hash(["extend", pin, s.expires, until]),
            digest.parse(proof),
          ) !== true
        )
          return held;
        tick(s);
        if (s.status === "active") s.expires = until;
        return view(s);
      }),
    dispose: () =>
      apply((s) => {
        if (s.status === "active" || s.status === "succeeded")
          s.status = "discarded";
        if (!s.disposed) s.disposed = p.cleanup(s);
        return view(s);
      }),
  };
}
