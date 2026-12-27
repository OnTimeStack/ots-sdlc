import {
  regressionTarget,
  regressionBatch,
  type RegressionTarget,
} from "../domain/regression.js";
import { z } from "zod";
import { key, digest } from "../domain/workflow.js";
import {
  incidentSchema,
  lessonSchema,
  sharingSchema,
  feedbackSchema,
  classify,
  metrics,
  type Signal,
  type Lesson,
} from "../domain/incident.js";

type Review = {
  runs?: Record<
    string,
    { pin: string; receipt: string; attempt?: string; plan?: string }
  >;
  held: boolean;
  lesson: Lesson;
  proof: string;
  pin: string;
  rows: z.infer<typeof feedbackSchema>[];
};
type Group = {
  latest: string | null;
  signals: Signal[];
  reviews: Review[];
  closed: boolean;
  revoked: boolean;
};
export type Registry = {
  clock: number;
  groups: Record<string, Group>;
  excluded: string[];
  derivatives?: string[];
};
export type IncidentAuthority = {
  current: () => string | null;
  now: () => number;
  verify: (binding: string, proof: string) => boolean;
};
type Ports = IncidentAuthority & {
  hash: (value: unknown) => string;
  update: <T>(fn: (s: Registry) => T) => T;
};
export function registry(tenant: string, p: Ports) {
  const hash = p.hash;
  function run<T>(fn: (s: Registry, now: number) => T) {
    return p.update((s) => {
      const now = p.now();
      if (p.current() !== tenant || !Number.isSafeInteger(now) || now < s.clock)
        throw Error("Stale incident authority");
      s.clock = now;
      for (const [id, g] of Object.entries(s.groups)) {
        g.signals = g.signals.filter((r) => r.retainUntil > now);
        if (!g.signals.length) delete s.groups[id];
        else g.reviews = g.reviews.filter((r) => r.lesson.expires > now);
      }
      const result = fn(s, now);
      if (p.current() !== tenant || p.now() !== now)
        throw Error("Changed incident authority");
      return result;
    });
  }
  function authorize(op: string, data: unknown, proof: string) {
    const pin = hash([tenant, op, data]);
    if (p.verify(pin, digest.parse(proof)) !== true)
      throw Error("Missing approval");
    return pin;
  }
  function group(s: Registry, id: string) {
    const g = s.groups[digest.parse(id)];
    if (!g) throw Error("Unknown incident");
    return g;
  }
  const snapshot = (g: Group) => hash(g.signals);
  function active(g: Group, now: number) {
    const review = g.reviews.at(-1);
    if (!review || review.pin !== g.latest || review.held || g.revoked) return;
    const { lesson: l, rows } = review;
    if (
      l.snapshot !== snapshot(g) ||
      l.recheck <= now ||
      l.expires <= now ||
      !classify(g.signals, l).supported
    )
      return;
    const m = metrics(rows);
    if ((m.falseRate ?? 0) > l.maxFalseRate || (m.recurrence ?? 0) > 0) return;
    if (p.verify(review.pin, review.proof) !== true) return;
    return review;
  }
  function record(raw: unknown, proof: string) {
    const r = incidentSchema.parse(raw);
    return run((s, now) => {
      authorize("record", r, proof);
      if (r.at > now || r.retainUntil <= now) throw Error("Expired evidence");
      const id = hash([r.release, r.impact, r.family]);
      for (const g of Object.values(s.groups)) {
        const prev = g.signals.find((a) => a.id === r.id);
        if (prev) {
          if (hash(prev) !== hash(r)) throw Error("Conflicting signal");
          return { id, page: false, duplicate: true };
        }
      }
      // A later release can invalidate a lesson from the same monitored scope.
      if (r.stage === "learn" && r.source === "alert") {
        for (const prior of Object.values(s.groups)) {
          if (
            prior.signals.some(
              (a) =>
                a.stage === "learn" &&
                a.family === r.family &&
                a.impact === r.impact &&
                a.release !== r.release,
            )
          ) {
            for (const review of prior.reviews) review.held = true;
            prior.closed = false;
          }
        }
      }
      const g: Group = (s.groups[id] ??= {
        latest: null,
        signals: [],
        reviews: [],
        closed: false,
        revoked: false,
      });
      if (
        g.signals.some((a) => a.owner !== r.owner) ||
        g.signals.length >= 2048
      )
        throw Error("Review grouping");
      const page =
        g.closed ||
        !g.signals.length ||
        r.severity > Math.max(...g.signals.map((a) => a.severity)) ||
        r.affected > Math.max(...g.signals.map((a) => a.affected));
      g.closed = false;
      for (const prior of g.reviews) prior.held = true;
      g.signals.push(r);
      if (!s.excluded.includes(r.family)) s.excluded.push(r.family);
      return { id, page, duplicate: false };
    });
  }
  function hasSignal(raw: unknown) {
    const r = incidentSchema.parse(raw);
    return run(
      (s) =>
        s.groups[hash([r.release, r.impact, r.family])]?.signals.some(
          (a) => hash(a) === hash(r),
        ) === true,
    );
  }
  function inspect(id: string) {
    return run((s, now) => {
      const g = group(s, id),
        last = g.reviews.at(-1);
      return {
        latest: g.latest,
        snapshot: snapshot(g),
        count: g.signals.length,
        history: g.signals.map(({ severity, affected, at, source }) => ({
          severity,
          affected,
          at,
          source,
        })),
        owner: g.signals[0]!.owner,
        active: !!active(g, now),
        closed: g.closed,
        revoked: g.revoked,
        versions: g.reviews.map((r) => r.lesson.definition),
        monitor: metrics(last?.rows ?? []),
      };
    });
  }
  function review(id: string, raw: unknown, proof: string) {
    const l = lessonSchema.parse(raw);
    return run((s, now) => {
      const g = group(s, id);
      if (
        g.revoked ||
        l.snapshot !== snapshot(g) ||
        l.recheck <= now ||
        l.recheck > l.expires ||
        g.signals.some(
          (r) => r.owner === l.reviewer || l.expires > r.retainUntil,
        )
      )
        throw Error("Invalid lesson");
      const pin = authorize("review", [id, g.latest, l], proof);
      if (g.reviews.some((r) => r.pin === pin))
        throw Error("Review already recorded");
      const result = classify(g.signals, l);
      g.latest = pin;
      g.reviews.push({ held: false, lesson: l, pin, proof, rows: [] });
      if (!s.excluded.includes(l.example)) s.excluded.push(l.example);
      g.closed = result.supported;
      return { ...result, pin };
    });
  }
  function monitor(id: string, pin: string, raw: unknown, proof: string) {
    const row = feedbackSchema.parse(raw);
    return run((s, now) => {
      const g = group(s, id),
        r = g.reviews.at(-1);
      if (
        !r ||
        pin !== g.latest ||
        r.pin !== pin ||
        g.revoked ||
        row.recurrence > row.exposure ||
        row.safe > row.exposure ||
        row.falseBlocks > row.safe
      )
        throw Error("Invalid observation");
      authorize("monitor", [id, pin, row], proof);
      return feedback(g, r, row, now);
    });
  }
  function feedback(
    g: Group,
    r: Review,
    row: z.infer<typeof feedbackSchema>,
    now: number,
  ) {
    const previous = r.rows.find((x) => x.id === row.id);
    if (previous && hash(previous) !== hash(row))
      throw Error("Conflicting observation");
    const wasClosed = g.closed;
    if (!previous) r.rows.push(row);
    const aggregate = metrics(r.rows);
    if (
      (aggregate.falseRate ?? 0) > r.lesson.maxFalseRate ||
      (aggregate.recurrence ?? 0) > 0
    ) {
      r.held = true;
      g.closed = false;
    }
    return {
      ...aggregate,
      active: !!active(g, now),
      page: !previous && wasClosed && !g.closed,
    };
  }
  function prepare(s: Registry, now: number, raw: unknown) {
    const target: RegressionTarget = regressionTarget.parse(raw);
    target.profiles.sort();
    if (
      target.expires <= now ||
      new Set(target.profiles).size !== target.profiles.length
    )
      throw Error("Invalid regression target");
    let pending = 0;
    const selected = Object.values(s.groups).flatMap((g) => {
      const last = g.reviews.at(-1);
      if (
        !last ||
        last.lesson.kind !== "regression" ||
        last.lesson.scope !== target.scope
      )
        return [];
      const r = active(g, now);
      if (!r) {
        pending++;
        return [];
      }
      return target.profiles.map((profile) => ({
        g,
        r,
        check: {
          id: hash([tenant, target, r.pin, profile]),
          profile,
          rule: r.lesson.rule,
          example: r.lesson.example,
        },
      }));
    });
    if (selected.length > 4096) throw Error("Regression plan too large");
    const checks = selected
      .map((x) => x.check)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const pin = hash([tenant, "regressions", target, checks]);
    return {
      selected,
      plan: { checks, pin, pending, authorized: false as const },
    };
  }
  function regressionPlan(target: unknown, requiredSignal?: Signal) {
    return run((s, now) => {
      const { plan, selected } = prepare(s, now, target);
      if (requiredSignal) {
        const r = incidentSchema.parse(requiredSignal);
        if (
          plan.pending ||
          !selected.some(({ g }) => g.signals.some((a) => hash(a) === hash(r)))
        )
          throw Error("Missing reviewed regression");
      }
      return plan;
    });
  }
  function verifyRegressions(target: unknown, input: unknown, proof: string) {
    const batch = regressionBatch.parse(input);
    return run((s, now) => {
      const { plan, selected } = prepare(s, now, target);
      const rows = new Map(batch.rows.map((r) => [r.check, r]));
      if (
        plan.pending ||
        plan.pin !== batch.plan ||
        rows.size !== batch.rows.length ||
        rows.size !== selected.length ||
        selected.some((x) => !rows.has(x.check.id)) ||
        new Set(batch.rows.map((r) => r.receipt)).size !== rows.size
      )
        throw Error("Incomplete or stale regression evidence");
      authorize("regressions", batch, proof);
      const attempt = regressionTarget.parse(target).attempt;
      const seen = new Map<string, string>();
      for (const group of Object.values(s.groups))
        for (const review of group.reviews) {
          for (const [key, value] of Object.entries(review.runs ?? {})) {
            if (value.attempt === attempt && value.plan !== plan.pin)
              throw Error("Conflicting regression evidence");
            seen.set(value.receipt, key);
          }
        }
      const failures: string[] = [];
      for (const { g, r, check } of selected) {
        const row = rows.get(check.id)!;
        const runs = (r.runs ??= {});
        const pin = hash(row);
        const previous = runs[check.id];
        if (
          (previous && previous.pin !== pin) ||
          (seen.has(row.receipt) && seen.get(row.receipt) !== check.id)
        )
          throw Error("Conflicting regression evidence");
        runs[check.id] = { pin, receipt: row.receipt, attempt, plan: plan.pin };
        const failed = !row.reproduced || !row.corrected || !row.neighbor;
        if (failed) {
          failures.push(check.id);
          r.held = true;
          g.closed = false;
        }
        feedback(
          g,
          r,
          {
            id: check.id,
            exposure: 1,
            recurrence: Number(!row.reproduced || !row.corrected),
            safe: 1,
            falseBlocks: Number(!row.neighbor),
          },
          now,
        );
      }
      return {
        status: failures.length ? "FAIL" : "PASS",
        failures,
        authorized: false as const,
      };
    });
  }
  function retire(id: string, proof: string) {
    return run((s) => {
      const g = group(s, id);
      authorize("retire", id, proof);
      g.revoked = true;
      g.closed = false;
      g.reviews = [];
      return { regenerate: true };
    });
  }
  function select(stage: "discovery" | "prepare", scope: string) {
    key.parse(scope);
    return run((s, now) => {
      const versions: string[] = [];
      const rules = Object.values(s.groups).flatMap((g) => {
        const selected = active(g, now);
        const l = selected?.lesson;
        if (selected && l?.scope === scope) versions.push(selected.pin);
        return l?.scope === scope
          ? [{ kind: l.kind, rule: l.rule, example: l.example }]
          : [];
      });
      return { stage, rules, pin: hash([tenant, scope, versions, rules]) };
    });
  }
  function dataset(families: string[]) {
    const requested = z.array(digest).max(2048).parse(families);
    return run((s, now) => {
      const regression = Object.values(s.groups).flatMap((g) => {
        const l = active(g, now)?.lesson;
        return l ? [l.example] : [];
      });
      return {
        regression,
        independent: [...new Set(requested)].filter(
          (f) => !s.excluded.includes(f) && !s.derivatives?.includes(f),
        ),
        quarantined: Object.values(s.groups).filter((g) => g.revoked).length,
      };
    });
  }
  function share(id: string, raw: unknown, proof: string) {
    const record = sharingSchema.parse(raw);
    return run((s, now) => {
      const r = active(group(s, id), now);
      if (
        !r ||
        record.expires <= now ||
        record.expires > r.lesson.recheck ||
        record.recipient === tenant ||
        s.excluded.includes(record.sanitized) ||
        Object.values(s.groups).some(
          (g) =>
            g.signals.some((x) =>
              [x.evidence, x.privacy, x.release, x.session].includes(
                record.sanitized,
              ),
            ) ||
            g.reviews.some(
              (x) =>
                Object.values(x.lesson).includes(record.sanitized) ||
                Object.values(x.runs ?? {}).some(
                  (run) => run.receipt === record.sanitized,
                ),
            ),
        )
      )
        throw Error("Sharing refused");
      authorize("share", [id, r.pin, record], proof);
      const derivatives = (s.derivatives ??= []);
      if (!derivatives.includes(record.sanitized))
        derivatives.push(record.sanitized);
      return {
        recipient: record.recipient,
        sanitized: record.sanitized,
        expires: record.expires,
      };
    });
  }
  return {
    record,
    hasSignal,
    inspect,
    review,
    monitor,
    retire,
    select,
    dataset,
    share,
    regressionPlan,
    verifyRegressions,
  };
}
