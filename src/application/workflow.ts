import {
  requireRefinement,
  requirePlanning,
  type RefinementPort,
} from "./refinement.js";
import { challengers, planners } from "../domain/refinement.js";
import {
  attestedSpecialists,
  beforeDelivery,
  type ReviewPort,
} from "./review.js";
import { specialistPlan } from "../domain/review.js";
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
  parentPin?: string;
  decisionPin?: string;
  refinement?: string;
  planningDecision?: string;
  experiencePin?: string;
  integrationInputs?: string;
  reviewed?: { digest: string; signer: string };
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
  append(
    state: State,
    root: string,
    pool: Pool,
    entry: unknown,
    blind: boolean,
  ): void;
  history(task: string): unknown[];
  close(): void;
};
export type Authority = {
  continuity?:
    | {
        matches(checkout: string): boolean;
        decisions(binding: { tenant: string; task: string; pin: string }):
          | { status: "held" }
          | {
              status: "allowed";
              items: {
                record: string;
                sourceTask: string;
                confirmed: number;
                value: string;
              }[];
            };
      }
    | undefined;
  refinement?: RefinementPort | undefined;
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
  function root(s: State, now: number, requireSameStage = true) {
    if (!s.plan.parent) return s;
    const p = load(s.plan.parent);
    check(p, now);
    if (
      p.plan.parent ||
      p.status !== "active" ||
      s.parentPin !== p.pin ||
      (requireSameStage && p.stage !== s.stage) ||
      p.plan.tenant !== s.plan.tenant ||
      p.plan.policy !== s.plan.policy ||
      p.plan.tree !== s.plan.tree
    )
      throw Error();
    return p;
  }
  function featureDigest(s: State) {
    if (s.plan.mode !== "feature") return;
    const current = requireRefinement(
      { task: s.plan.task, pin: s.pin, revision: s.plan.tree },
      s.plan.actor,
      ports.refinement,
      ports.hash,
    );
    if (s.stage !== "discovery" && current !== s.refinement)
      throw Error("Changed feature decision");
    return current;
  }
  function planningDigest(s: State) {
    if (s.plan.mode !== "feature") return;
    if (!s.refinement) throw Error("Missing feature choice");
    const current = requirePlanning(
      {
        task: s.plan.task,
        pin: s.pin,
        revision: s.plan.tree,
        decision: s.refinement,
      },
      s.plan.actor,
      ports.refinement,
      ports.hash,
    );
    if (s.stage === "specification") s.experiencePin = current.experience;
    else if (
      current.decision !== s.planningDecision ||
      current.experience !== s.experiencePin
    )
      throw Error("Changed prototype decision");
    return current.decision;
  }
  function checkParent(s: State, p: State, now: number) {
    if (s === p) return;
    check(p, now);
    if (
      s.parentPin !== p.pin ||
      p.status !== "active" ||
      (p.plan.mode === "feature" && !p.planningDecision)
    )
      throw Error("Stale parent");
    featureDigest(p);
    planningDigest(p);
  }
  function reviewBinding(s: State) {
    return {
      task: s.plan.task,
      revision: s.plan.tree,
      pin: s.pin,
      author: s.plan.actor,
    };
  }
  function integrationInputs(s: State) {
    const rows = attestedSpecialists(reviewBinding(s), ports.review);
    if (
      s.plan.mode === "feature" &&
      ports.hash(rows.find((row) => row.role === "ux")?.experience?.plan) !==
        s.experiencePin
    )
      throw Error("Experience plan drift");
    return ports.hash(rows);
  }
  function currentStage(job: { task: string; pin: string }, stage: Stage) {
    const s = load(job.task);
    const now = z.int().nonnegative().parse(ports.now());
    check(s, now);
    if (s.status !== "active" || s.stage !== stage || s.pin !== job.pin)
      return false;
    if (s.plan.parent) checkParent(s, load(s.plan.parent), now);
    if (stage !== "discovery") featureDigest(s);
    if (stage === "verification" || stage === "review") planningDigest(s);
    if (stage === "review" && s.integrationInputs !== integrationInputs(s))
      return false;
    return true;
  }
  // A partial handoff cannot undo a committed transition. Reconcile uncertain sends before retrying.
  function handoff<T extends { task: string; pin: string }>(
    jobs: T[],
    stage: Stage,
    enqueue: ((job: T) => boolean) | undefined,
  ) {
    if (!enqueue) return "pending";
    for (const job of jobs) {
      try {
        if (
          !currentStage(job, stage) ||
          enqueue({ ...job }) !== true ||
          !currentStage(job, stage)
        )
          return "reconcile";
      } catch {
        return "reconcile";
      }
    }
    return "queued";
  }
  function save(
    s: State,
    p: State,
    pool: Pool,
    entry: unknown,
    inputs?: string,
  ) {
    s.sequence++;
    j.append(s, p.plan.task, pool, entry, Boolean(p.plan.evaluation));
    return {
      status: s.status,
      stage: s.stage,
      ...(s.stage === "discovery" &&
      s.status === "active" &&
      s.plan.mode === "feature"
        ? {
            challenges: challengers.map((c) => ({
              ...c,
              phase: "discovery" as const,
              task: s.plan.task,
              pin: s.pin,
              revision: s.plan.tree,
              access: "read-only" as const,
            })),
          }
        : {}),
      ...(s.stage === "specification" &&
      s.status === "active" &&
      s.plan.mode === "feature" &&
      s.refinement
        ? {
            planningAssignments: planners.map((c) => ({
              ...c,
              phase: "specification" as const,
              decision: s.refinement!,
              task: s.plan.task,
              pin: s.pin,
              revision: s.plan.tree,
              access: "read-only" as const,
            })),
            prototypeOffer: {
              required: true,
              decision: s.refinement,
              task: s.plan.task,
              revision: s.plan.tree,
              pin: s.pin,
            },
          }
        : {}),
      ...((s.stage === "verification" || (s.stage === "review" && inputs)) &&
      s.status === "active"
        ? {
            assignments: specialistPlan
              .filter(
                (item) =>
                  (item.role === "integration") === (s.stage === "review"),
              )
              .map((item) => ({
                ...item,
                ...(inputs ? { inputs } : {}),
                task: s.plan.task,
                revision: s.plan.tree,
                pin: s.pin,
                access: "read-only" as const,
              })),
          }
        : {}),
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
    const state = guard((now) => {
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
        s.parentPin = p.pin;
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
    if (!("challenges" in state) || !state.challenges) return state;
    return {
      ...state,
      discoveryHandoff: handoff(
        state.challenges,
        "discovery",
        ports.refinement?.enqueue?.bind(ports.refinement),
      ),
    };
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
  function readDecisions(s: State, parent: State) {
    const binding = { tenant: s.plan.tenant, task: s.plan.task, pin: s.pin };
    const shared =
      !parent.plan.evaluation && !s.plan.evaluation && ports.continuity
        ? ports.continuity.decisions(binding)
        : undefined;
    if (shared?.status === "held") throw Error();
    const items = shared?.items ?? [];
    if (s.decisionPin && s.decisionPin !== ports.hash(items))
      throw Error("Replan changed decisions");
    return items;
  }
  function projection(s: State, now: number) {
    check(s, now);
    const parent = root(s, now, false);
    const pool = j.pool(parent.plan.task);
    if (
      !pool ||
      !["active", "interrupted"].includes(s.status) ||
      s.stage === "complete"
    )
      throw Error();
    const items = readDecisions(s, parent);
    const end = z.int().min(now).parse(ports.now());
    check(s, end);
    root(s, end, false);
    return {
      authorized: false as const,
      stage: s.stage,
      revision: s.plan.revision,
      sequence: s.sequence,
      decisions: items,
      next: pool.pending
        ? pool.pending.task === s.plan.task
          ? "reconcile"
          : "wait"
        : s.until > end
          ? "wait"
          : "claim",
    };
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
      const summary =
        ports.continuity || s.decisionPin ? projection(s, now) : undefined;
      if (summary?.decisions.length)
        s.decisionPin = ports.hash(summary.decisions);
      if (summary) {
        now = z.int().min(now).parse(ports.now());
        check(s, now);
        if (!Number.isSafeInteger(now + seconds)) throw Error();
      }
      s.status = "active";
      s.host = host;
      s.lease++;
      s.until = Math.min(now + seconds, s.plan.expires);
      const result = save(s, p, pool, { type: "claim", at: now });
      return summary
        ? {
            ...result,
            continuity: {
              ...summary,
              sequence: s.sequence,
              next: summary.next === "claim" ? "continue" : summary.next,
            },
          }
        : result;
    });
  }
  function apply(token: Ticket, input: unknown) {
    let reviewStage: "verification" | "review" | undefined,
      discovered = false;
    const state = guard((now) => {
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
      discovered = event.type === "advance" && s.stage === "discovery";
      if (event.type === "advance") {
        if (s.stage === "implementation") reviewStage = "verification";
        if (s.stage === "verification") reviewStage = "review";
      }
      const writing =
        event.type === "reserve" && event.request.action !== "read";
      const validate = event.type === "advance" || writing;
      const requireCurrentDecisions =
        event.type === "reserve" || event.type === "advance";
      if (requireCurrentDecisions && s.decisionPin) readDecisions(s, p);
      const refinement = validate ? featureDigest(s) : undefined;
      if (refinement) s.refinement = refinement;
      const planningDecision =
        validate && s.stage !== "discovery" ? planningDigest(s) : undefined;
      if (planningDecision) s.planningDecision = planningDecision;
      if (validate) checkParent(s, p, now);
      const inputs =
        reviewStage === "review" ? integrationInputs(s) : undefined;
      if (inputs) s.integrationInputs = inputs;
      const delivering =
        validate && ["delivery", "observation", "learning"].includes(s.stage);
      if (delivering && !s.reviewed)
        throw Error("Missing prior specialist evidence");
      const decision = delivering
        ? { skip: s.review === "skip", signer: s.reviewed!.signer }
        : event.type === "advance" && s.stage === "review"
          ? { skip: event.choice === "skip", signer: event.proof.signer }
          : undefined;
      const readReview = () => {
        if (!decision) return;
        const reviewed = beforeDelivery(
          reviewBinding(s),
          ports.review,
          decision.skip,
          decision.signer,
        );
        if (
          ports.hash(reviewed.specialists.slice(0, -1)) !== s.integrationInputs
        )
          throw Error("Changed integration inputs");
        return ports.hash(reviewed);
      };
      const reviewDigest = readReview();
      if (delivering && s.reviewed?.digest !== reviewDigest)
        throw Error("Changed specialist evidence");
      if ("proof" in event) {
        if (!delivering && reviewDigest)
          s.reviewed = { digest: reviewDigest, signer: event.proof.signer };
        const { proof, ...facts } = event;
        if (
          ports.verify(
            structuredClone({
              pin: s.pin,
              ticket: t,
              facts,
              ...(refinement ? { refinement } : {}),
              ...(planningDecision ? { planningDecision } : {}),
              ...(inputs ? { integrationInputs: inputs } : {}),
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
          delete s.reviewed;
          delete s.integrationInputs;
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
      if (planningDecision && planningDecision !== planningDigest(s))
        throw Error("Prototype evidence changed");
      if (validate && refinement !== featureDigest(s))
        throw Error("Feature evidence changed");
      if (requireCurrentDecisions && s.decisionPin) readDecisions(s, p);
      const end = z.int().min(now).parse(ports.now());
      if (validate) checkParent(s, p, end);
      check(s, end);
      if (end >= s.until && s.status === "active") throw Error();
      if (event.type === "reserve") root(s, end);
      // The last authority check can revoke a receipt. Keep physical path validation last.
      if (
        (inputs && inputs !== integrationInputs(s)) ||
        readReview() !== reviewDigest
      )
        throw Error("Specialist evidence changed during verification");
      if (event.type === "reserve" && !ports.safe(event.request)) throw Error();
      return save(
        s,
        p,
        pool,
        {
          ...event,
          ...(planningDecision ? { planningDecision } : {}),
          ...(inputs ? { integrationInputs: inputs } : {}),
          ...(refinement ? { refinement } : {}),
          ...(reviewDigest ? { reviewDigest } : {}),
          at: now,
        },
        inputs,
      );
    });
    if (
      discovered &&
      "planningAssignments" in state &&
      state.planningAssignments
    )
      return {
        ...state,
        planningHandoff: handoff(
          state.planningAssignments,
          "specification",
          ports.refinement?.enqueue?.bind(ports.refinement),
        ),
      };
    if (!reviewStage || !("assignments" in state) || !state.assignments)
      return state;
    return {
      ...state,
      handoff: handoff(
        state.assignments,
        reviewStage,
        ports.review?.enqueue?.bind(ports.review),
      ),
    };
  }
  return {
    start,
    claim,
    apply,
    recover,
    resume: (task: string) => guard((now) => projection(load(task), now)),
    history: (task: string) => j.history(key.parse(task)),
    close: () => j.close(),
  };
}
function advance(s: State, e: Extract<Event, { type: "advance" }>) {
  if (s.stage === "baseline" || s.stage === "review") {
    if (
      !e.choice ||
      e.proof.signer.toLowerCase() === s.plan.actor.toLowerCase()
    )
      throw Error();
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
