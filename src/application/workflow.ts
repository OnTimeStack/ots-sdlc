import { beforeDelivery, type ReviewPort } from "./review.js";
import { z } from "zod";
import {
  workflowSchema,
  validateGraph,
  stages,
  controls,
  behavioralRed,
  covered,
  cycle,
  key,
  digest,
  effect,
  permitsEffect,
  range,
  lineage,
  type Stage,
  type Plan,
  type Effect,
} from "../domain/workflow.js";
const proof = z.strictObject({ signer: key, receipt: digest });
const events = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("advance"),
    proof,
    choice: z.enum(["approved", "skip"]).optional(),
    checks: z.array(key).optional(),
    tests: cycle.optional(),
    additional: z.array(cycle).max(127).optional(),
    ranges: z.array(range).optional(),
  }),
  z.strictObject({ type: z.enum(["interrupt", "cancel"]) }),
  z.strictObject({ type: z.enum(["reject", "ambiguous"]), proof }),
  z.strictObject({
    type: z.literal("observe"),
    note: key,
    category: key.optional(),
  }),
  z.strictObject({ type: z.literal("reserve"), request: effect }),
  z.strictObject({
    type: z.literal("settle"),
    attempt: key,
    proof,
    milestone: key.nullable(),
  }),
  z.strictObject({
    type: z.literal("reconcile"),
    attempt: key,
    proof,
    milestone: key.nullable(),
    outcome: z.enum(["confirmed", "absent"]),
  }),
]);
type Event = z.infer<typeof events>;
const hostSchema = z.strictObject({
  host: key,
  run: key,
  model: key.nullable(),
});
type Host = z.infer<typeof hostSchema>;
const ticket = z.strictObject({
  task: key,
  sequence: z.int().positive(),
  run: key,
  lease: z.int().positive(),
});
type Ticket = z.infer<typeof ticket>;
type Status = "active" | "interrupted" | "rejected" | "cancelled" | "expired";
type State = {
  plan: Plan;
  pin: string;
  stage: Stage;
  status: Status;
  review: "pending" | "approved" | "skip";
  sequence: number;
  lease: number;
  until: number;
  host: Host | null;
  started: number;
};
type Counts = {
  attempts: number;
  stall: number;
  deletions: number;
  bytes: number;
  output: number;
  started: number;
};
type Pool = {
  total: Counts;
  phases: Record<string, Counts>;
  pending: null | { task: string; attempt: string; lease: number };
  seen: string[];
  progress: string[];
};
export type Journal = {
  transaction<T>(fn: () => T): T;
  state(task: string): State | undefined;
  pool(task: string): Pool | undefined;
  append(state: State, root: string, pool: Pool, entry: unknown): void;
  history(task: string): unknown[];
  close(): void;
};
export type Authority = {
  review?: ReviewPort | undefined;
  now(): number;
  current(task: string): string | null;
  verify(binding: unknown, proof: { signer: string; receipt: string }): boolean;
};
type Ports = Authority & {
  hash(value: unknown): string;
  safe(e: Effect): boolean;
  journal: Journal;
};
function counts(now: number): Counts {
  return {
    attempts: 0,
    stall: 0,
    deletions: 0,
    bytes: 0,
    output: 0,
    started: now,
  };
}
function charge(c: Counts, limit: Plan["limits"], e: Effect, now: number) {
  c.attempts++;
  c.bytes += e.bytes;
  c.output += e.output;
  if (e.action === "delete") c.deletions++;
  if (
    c.attempts > limit.attempts ||
    c.deletions > limit.deletions ||
    c.stall >= limit.stall ||
    c.bytes > limit.bytes ||
    c.output > limit.output ||
    now - c.started >= limit.seconds
  )
    throw Error();
  c.stall++;
}
const held = { status: "held" } as const;
export function workflow(ports: Ports) {
  const j = ports.journal;
  function guard<T>(fn: (now: number) => T) {
    try {
      return j.transaction(() => fn(z.int().nonnegative().parse(ports.now())));
    } catch {
      return held;
    }
  }
  function load(task: string) {
    const state = j.state(key.parse(task));
    if (!state) throw Error();
    return state;
  }
  function check(s: State, now: number) {
    if (
      s.pin !== ports.current(s.plan.task) ||
      s.pin !== ports.hash(s.plan) ||
      now < s.started ||
      now >= s.plan.expires ||
      (s.plan.evaluation && now >= s.plan.evaluation.expires)
    )
      throw Error();
  }
  function root(s: State, now: number) {
    if (!s.plan.parent) return s;
    const p = load(s.plan.parent);
    check(p, now);
    if (
      p.plan.parent ||
      p.status !== "active" ||
      p.stage !== s.stage ||
      p.plan.tenant !== s.plan.tenant ||
      p.plan.policy !== s.plan.policy ||
      p.plan.tree !== s.plan.tree
    )
      throw Error();
    return p;
  }
  function save(s: State, p: State, pool: Pool, entry: unknown) {
    s.sequence++;
    j.append(s, p.plan.task, pool, entry);
    return {
      status: s.status,
      stage: s.stage,
      review: s.review,
      pending: pool.pending?.attempt ?? null,
      ticket: {
        task: s.plan.task,
        sequence: s.sequence,
        lease: s.lease,
        run: s.host?.run ?? "none",
      },
    };
  }
  function start(input: unknown) {
    return guard((now) => {
      const plan = workflowSchema.parse(input);
      validateGraph(plan.artifacts);
      const old = j.state(plan.task);
      if (
        old &&
        (["cancelled", "complete"].includes(old.status) ||
          plan.revision <= old.plan.revision ||
          plan.tenant !== old.plan.tenant ||
          plan.parent !== old.plan.parent)
      )
        throw Error();
      const s: State = {
        plan,
        pin: ports.hash(plan),
        status: "active",
        stage: "discovery",
        sequence: old?.sequence ?? 0,
        lease: old?.lease ?? 0,
        host: null,
        started: now,
        until: 0,
        review: "pending",
      };
      check(s, now);
      const p = plan.parent ? load(plan.parent) : s;
      if (plan.parent) {
        check(p, now);
        if (
          p.plan.parent ||
          p.plan.tenant !== plan.tenant ||
          p.status !== "active" ||
          p.plan.policy !== plan.policy ||
          p.plan.tree !== plan.tree
        )
          throw Error();
      }
      const pool = j.pool(p.plan.task) ?? {
        total: counts(now),
        phases: {},
        pending: null,
        seen: [],
        progress: [],
      };
      if (pool.pending) throw Error();
      return save(s, p, pool, { type: "start", at: now });
    });
  }
  // A superseded or expired task cannot issue a new action. Only an independently
  // witnessed resolution can close its last unknown attempt.
  function recover(
    task: string,
    attempt: string,
    outcome: "confirmed" | "absent",
    receipt: unknown,
  ) {
    return guard((now) => {
      const s = load(task),
        p = s.plan.parent ? load(s.plan.parent) : s;
      const pool = j.pool(p.plan.task)!;
      const current = digest.parse(ports.current(task));
      if (
        current === s.pin &&
        now < s.plan.expires &&
        (!s.plan.evaluation || now < s.plan.evaluation.expires)
      )
        throw Error();
      if (
        !pool.pending ||
        pool.pending.task !== task ||
        pool.pending.attempt !== attempt
      )
        throw Error();
      const witness = proof.parse(receipt);
      const facts = {
        type: "recover",
        attempt,
        outcome: z.enum(["confirmed", "absent"]).parse(outcome),
        task,
        sequence: s.sequence,
        pin: s.pin,
        current,
      };
      if (
        witness.signer === s.plan.actor ||
        ports.verify({ ...facts }, { ...witness }) !== true ||
        ports.current(task) !== current
      )
        throw Error();
      pool.pending = null;
      s.until = 0;
      s.status = "rejected";
      s.review = "pending";
      return save(s, p, pool, { ...facts, proof: witness, at: now });
    });
  }
  function claim(task: string, identity: unknown, seconds: number) {
    return guard((now) => {
      const s = load(task);
      const host = hostSchema.parse(identity);
      if (
        !Number.isSafeInteger(seconds) ||
        seconds <= 0 ||
        !Number.isSafeInteger(now + seconds) ||
        !["active", "interrupted"].includes(s.status) ||
        s.until > now ||
        s.stage === "complete"
      )
        throw Error();
      const p = s.plan.parent ? load(s.plan.parent) : s;
      const pool = j.pool(p.plan.task)!;
      if (
        now >= s.plan.expires ||
        (s.plan.evaluation && now >= s.plan.evaluation.expires)
      ) {
        s.status = "expired";
        return save(s, p, pool, { type: "expiry", at: now });
      }
      check(s, now);
      s.status = "active";
      s.host = host;
      s.lease++;
      s.until = Math.min(now + seconds, s.plan.expires);
      return save(s, p, pool, { type: "claim", at: now });
    });
  }
  function apply(token: Ticket, input: unknown) {
    return guard((now) => {
      const t = ticket.parse(token),
        event = events.parse(input);
      const s = load(t.task);
      if (
        !s.host ||
        s.sequence !== t.sequence ||
        s.host.run !== t.run ||
        s.status !== "active" ||
        s.lease !== t.lease ||
        s.until <= now ||
        s.stage === "complete"
      )
        throw Error();
      check(s, now);
      const p = s.plan.parent ? load(s.plan.parent) : s;
      const pool = j.pool(p.plan.task)!;
      if (event.type === "advance" && event.ranges)
        event.ranges = event.ranges.map(lineage);
      const phase = s.plan.task + "/" + s.stage;
      const counter = (pool.phases[phase] ??= counts(now));
      const snapshot =
        event.type === "advance" && s.stage === "review"
          ? beforeDelivery(
              {
                task: s.plan.task,
                revision: s.plan.tree,
                pin: s.pin,
                author: s.plan.actor,
              },
              ports.review,
              event.choice === "skip",
              event.proof.signer,
            )
          : undefined;
      const reviewDigest = snapshot ? ports.hash(snapshot) : undefined;
      if ("proof" in event) {
        const { proof, ...facts } = event;
        if (
          ports.verify(
            structuredClone({
              pin: s.pin,
              ticket: t,
              facts,
              ...(reviewDigest ? { reviewDigest } : {}),
            }),
            structuredClone(proof),
          ) !== true
        )
          throw Error();
      }
      if (event.type === "interrupt") {
        s.status = "interrupted";
        s.until = 0;
      } else if (event.type === "settle" || event.type === "reconcile") {
        const pending = pool.pending;
        if (
          !pending ||
          pending.task !== t.task ||
          pending.attempt !== event.attempt ||
          (event.type === "settle" && pending.lease !== s.lease)
        )
          throw Error();
        pool.pending = null;
        if (
          event.milestone &&
          s.plan.invariants.includes(event.milestone) &&
          !pool.progress.includes(event.milestone)
        ) {
          pool.progress.push(event.milestone);
          counter.stall = 0;
          pool.total.stall = 0;
          for (const key of [
            p.plan.task + "/" + p.stage,
            s.plan.task + "/total",
          ])
            if (pool.phases[key]) pool.phases[key].stall = 0;
        }
      } else {
        if (pool.pending) throw Error();
        if (event.type === "cancel") s.status = "cancelled";
        if (event.type === "ambiguous" || event.type === "reject") {
          s.status = "rejected";
          s.stage = "specification";
          s.review = "pending";
          s.until = 0;
        }
        if (event.type === "reserve") {
          const e = event.request;
          root(s, now);
          if (
            pool.seen.includes(e.attempt) ||
            !permitsEffect(s.plan, s.stage, e) ||
            !permitsEffect(p.plan, p.stage, e) ||
            !ports.safe(e)
          )
            throw Error();
          charge(pool.total, p.plan.limits, e, now);
          if (p !== s) {
            const parentPhase = (pool.phases[p.plan.task + "/" + p.stage] ??=
              counts(now));
            charge(parentPhase, p.plan.phaseLimits, e, now);
            const child = (pool.phases[s.plan.task + "/total"] ??= counts(
              s.started,
            ));
            charge(child, s.plan.limits, e, now);
          }
          charge(counter, s.plan.phaseLimits, e, now);
          pool.seen.push(e.attempt);
          pool.pending = { task: t.task, attempt: e.attempt, lease: s.lease };
        }
        if (event.type === "advance") {
          advance(s, event);
        }
      }
      const end = z.int().min(now).parse(ports.now());
      check(s, end);
      if (end >= s.until && s.status === "active") throw Error();
      if (event.type === "reserve") {
        root(s, end);
        if (!ports.safe(event.request)) throw Error();
      }
      return save(s, p, pool, {
        ...event,
        ...(reviewDigest ? { reviewDigest } : {}),
        at: now,
      });
    });
  }
  return {
    start,
    claim,
    apply,
    recover,
    history: (task: string) => j.history(key.parse(task)),
    close: () => j.close(),
  };
}
function advance(s: State, e: Extract<Event, { type: "advance" }>) {
  if (s.stage === "baseline" || s.stage === "review") {
    if (!e.choice || e.proof.signer === s.plan.actor) throw Error();
    if (s.stage === "review") s.review = e.choice;
  } else if (e.choice) throw Error();
  if (s.stage === "implementation") {
    if (!e.tests || !e.ranges?.length || !covered(s.plan, e.ranges))
      throw Error();
    const evidence = [e.tests, ...(e.additional ?? [])];
    if (
      evidence.some((t) => !behavioralRed(t) || t[2].tree !== s.plan.tree) ||
      e.ranges.some((r) => !evidence.some((t) => t[0].scenario === r.scenario))
    )
      throw Error();
  }
  if (
    s.stage === "verification" &&
    !controls(s.plan).every((c) => e.checks?.includes(c))
  )
    throw Error();
  if (
    s.stage === "delivery" &&
    (s.review === "pending" || s.plan.profile === "advisory")
  )
    throw Error();
  s.stage = stages[stages.indexOf(s.stage) + 1]!;
}
