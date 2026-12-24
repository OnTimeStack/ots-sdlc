import {
  eligible,
  eventSchema,
  grantSchema,
  outcome,
  type Rollout,
  type Reading,
} from "../domain/rollout.js";
export type ObservationAuthority = {
  current: () => string | null;
  now: () => number;
  verify: (binding: string, proof: string) => boolean;
};
type Decision = ReturnType<typeof outcome>["decision"];
export type RolloutState = {
  pin: string;
  stage: number;
  entered: number;
  clock: number;
  last: number;
  paused: boolean;
  breach: boolean;
  decision: Decision;
  closed: boolean;
  extended: boolean;
  transition: number;
  escalate: boolean;
  signal: string | null;
  latest: Reading | null;
  events: Record<string, string>;
  history: {
    decision: Decision;
    sample: number;
    successes: number;
    at: number;
    stage: number;
  }[];
};
type Ports = ObservationAuthority & {
  hash: (v: unknown) => string;
  update: <T>(fn: (state: RolloutState) => T) => T;
};
export function progress(p: Rollout, ports: Ports) {
  const pin = ports.hash(p);
  function check(s: RolloutState) {
    const now = ports.now();
    if (
      !Number.isSafeInteger(now) ||
      s.pin !== pin ||
      now < s.clock ||
      ports.current() !== pin
    )
      throw Error("Stale authority");
    s.clock = now;
    return now;
  }
  function view(s: RolloutState, status: string) {
    const overdue = s.clock >= p.deadline + (s.extended ? p.extension : 0);
    const lost = !s.latest || s.clock - s.last > p.ttl;
    const undecided =
      overdue && ["pending", "extend-observation"].includes(s.decision);
    const freeze = s.breach || s.paused || lost || undecided;
    const decision = s.breach
      ? s.decision
      : (lost && overdue) || undecided
        ? "inconclusive"
        : s.decision;
    return {
      status,
      decision,
      stage: s.stage,
      freeze,
      extended: s.extended,
      escalate: s.escalate,
      transitions: s.transition,
      authorized: false,
      simulated: true,
    };
  }
  function record(raw: unknown, permission?: unknown) {
    const { proof, ...event } = eventSchema.parse(raw),
      r = event.reading;
    return ports.update((s) => {
      check(s);
      const code = ports.hash(event.id),
        binding = ports.hash([pin, p.monitor, event]);
      const response = (status: string) => view(s, status);
      if (s.events[code] === binding) return response("duplicate");
      try {
        if (ports.verify(binding, proof) !== true) return response("held");
      } catch {
        return response("held");
      }
      const at = check(s);
      const result = outcome(p, r, pin, at, s.extended);
      if (!result.matched || s.breach) return response("held");
      if (!result.breach) {
        if (
          s.events[code] ||
          (r.stage === s.stage &&
            r.at === s.last &&
            s.signal !== null &&
            s.signal !== ports.hash(r))
        ) {
          s.paused = true;
          s.decision = "inconclusive";
          return response("conflict");
        }
        if (Object.keys(s.events).length >= 4096) {
          s.paused = true;
          s.decision = "inconclusive";
          return response("held");
        }
        if (r.stage !== s.stage || r.at < s.entered || r.at < s.last)
          return response("held");
      }
      const allowed = (kind: string, limit: number) => {
        try {
          const parsed = grantSchema.safeParse(permission);
          if (!parsed.success) return false;
          const { proof, ...grant } = parsed.data;
          return (
            grant.kind === kind &&
            grant.pin === pin &&
            grant.environment === p.environment &&
            grant.cohort === p.cohort &&
            grant.from === s.stage &&
            grant.maxExposure >= limit &&
            grant.fromTime <= at &&
            at < grant.expires &&
            ports.verify(ports.hash([pin, p.owner, grant]), proof) === true &&
            check(s) < grant.expires &&
            s.clock - r.at <= p.ttl &&
            (kind !== "advance" || s.clock < p.deadline)
          );
        } catch {
          return false;
        }
      };
      function remember() {
        s.events[code] = binding;
        s.last = Math.max(s.last, r.at);
        s.latest = r;
        s.signal = ports.hash(r);
        s.history.push({
          decision: result.decision,
          sample: r.sample,
          successes: r.successes,
          at: r.at,
          stage: r.stage,
        });
      }
      if (result.breach) {
        remember();
        s.breach = s.paused = true;
        s.decision = result.decision;
        s.escalate = result.escalate;
        if (!s.escalate && s.stage > 0 && allowed("rollback", s.stage)) {
          s.stage = 0;
          s.transition++;
          return response("simulated-rollback");
        }
        return response("contained");
      }
      if (!eligible(p) || result.freeze || event.type === "pause") {
        remember();
        s.paused = true;
        s.decision = result.decision === "pending" ? "pending" : "inconclusive";
        return response("held");
      }
      if (s.closed) return response("held");
      if (event.type === "resume") {
        if (!s.paused || r.at <= s.last || !allowed("resume", s.stage))
          return response("held");
        remember();
        s.paused = false;
        s.entered = at;
        s.transition++;
        s.decision = "pending";
        return response("resumed");
      }
      if (s.paused) return response("held");
      if (event.type === "advance") {
        const next = p.stages[p.stages.indexOf(s.stage) + 1];
        if (
          next === undefined ||
          r.at - s.entered < p.dwell ||
          r.through < s.entered ||
          at >= p.deadline ||
          !r.complete ||
          r.variance === null ||
          !allowed("advance", next)
        )
          return response("held");
        remember();
        s.stage = next;
        s.entered = s.clock;
        s.latest = null;
        s.signal = null;
        s.transition++;
        return response("advanced");
      }
      remember();
      s.decision = result.decision;
      s.closed = result.decision === "keep" || result.decision === "improve";
      if (result.decision === "extend-observation") s.extended = true;
      return response("recorded");
    });
  }
  function graph() {
    return ports.update((s) => {
      check(s);
      const state = view(s, "report");
      const hypothesis = {
        id: "hypothesis",
        kind: "hypothesis",
        digest: p.hypothesisPin,
        depends: [],
      };
      const release = {
        id: "release",
        kind: "release",
        digest: pin,
        depends: [{ id: hypothesis.id, digest: hypothesis.digest }],
      };
      const observation = {
        id: "observation",
        kind: "observation",
        digest: ports.hash([pin, s.history, state.decision]),
        depends: [{ id: release.id, digest: pin }],
      };
      const latest = s.latest;
      const value =
        latest && latest.sample > 0 && latest.successes <= latest.sample
          ? latest.successes / latest.sample
          : null;
      return {
        owner: p.owner,
        hypothesis: p.hypothesis,
        attribution: p.attribution,
        next: p.next,
        decision: state.decision,
        reopen: state.decision !== "keep",
        history: structuredClone(s.history),
        nodes: [hypothesis, release, observation],
        metric: p.metric,
        denominator: p.denominator,
        baseline: p.baseline,
        target: p.target,
        comparator: p.comparator,
        value,
        delta: value === null ? null : value - p.baseline,
        deadline: p.deadline + (s.extended ? p.extension : 0),
        freeze: state.freeze,
        escalate: state.escalate,
        authorized: false,
      };
    });
  }
  return {
    record,
    graph,
    status: () =>
      ports.update((s) => {
        check(s);
        return view(s, "report");
      }),
  };
}
