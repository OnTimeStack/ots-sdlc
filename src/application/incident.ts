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
      const rules = Object.values(s.groups).flatMap((g) => {
        const l = active(g, now)?.lesson;
        return l?.scope === scope
          ? [{ kind: l.kind, rule: l.rule, example: l.example }]
          : [];
      });
      return { stage, rules, pin: hash([tenant, scope, rules]) };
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
          (f) => !s.excluded.includes(f),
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
            g.reviews.some((x) =>
              Object.values(x.lesson).includes(record.sanitized),
            ),
        )
      )
        throw Error("Sharing refused");
      authorize("share", [id, r.pin, record], proof);
      return {
        recipient: record.recipient,
        sanitized: record.sanitized,
        expires: record.expires,
      };
    });
  }
  return { record, inspect, review, monitor, retire, select, dataset, share };
}
