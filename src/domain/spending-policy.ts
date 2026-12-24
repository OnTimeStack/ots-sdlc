import { z } from "zod";
import { key, digest } from "./workflow.js";
const count = z.int().nonnegative().max(1000000000),
  positive = count.positive();
const resources = z.strictObject({
  seconds: count,
  tokens: count,
  calls: count,
  ci: count,
  compute: count,
  storage: count,
  network: count,
  api: count,
});
const scope = {
  task: key,
  stage: key,
  operation: key,
  tier: key,
  destination: key,
};
export const budgetSchema = z.strictObject({
  ...scope,
  pool: key,
  period: key,
  plan: key,
  reset: z.int().positive(),
  validUntil: z.int().positive(),
  shared: z.boolean(),
  verified: z.literal(true),
  usage: count,
  included: count,
  unit: key,
  unitCents: positive,
  ceiling: count,
  stageLimit: count,
  attempts: positive,
  stall: positive,
  limits: resources,
  stageLimits: resources,
  approval: digest.nullable(),
});
export const attemptSchema = z.strictObject({
  ...scope,
  id: key,
  units: positive,
  resources,
});
export type Budget = z.infer<typeof budgetSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export const reservation = z.strictObject({
  request: attemptSchema,
  reset: z.int().positive(),
  pool: key,
  period: key,
  unit: key,
  included: count,
  max: count,
  cash: count,
  ceiling: count,
  settled: z.boolean(),
  milestone: key.nullable(),
  time: z.int().nonnegative(),
  expires: z.int().positive(),
});
export type Reservation = z.infer<typeof reservation>;
export function total(rows: Reservation[], b: Budget) {
  const task = rows.filter((r) => r.request.task === b.task);
  const window = rows.filter(
    (r) => r.pool === b.pool && r.period === b.period && r.unit === b.unit,
  );
  const stage = task.filter((r) => r.request.stage === b.stage);
  const sum = (list: Reservation[], fn: (r: Reservation) => number) =>
    list.reduce((n, r) => n + fn(r), 0);
  const milestones = new Set<string>();
  let stall = 0;
  for (const r of task) {
    if (r.milestone && !milestones.has(r.milestone)) {
      stall = 0;
      milestones.add(r.milestone);
    } else stall++;
  }
  return {
    cash: sum(task, (r) => r.cash),
    stageCash: sum(stage, (r) => r.cash),
    included: sum(window, (r) => r.included),
    attempts: task.length,
    stall,
    pending: task.filter((x) => !x.settled).length,
    ceiling: task.reduce((n, r) => Math.max(n, r.ceiling), 0),
  };
}
export function forecast(rows: Reservation[], b: Budget, r: Attempt) {
  const t = total(rows, b);
  const remaining = Math.max(0, b.included - b.usage - t.included);
  const covered = Math.min(remaining, r.units),
    cash = (r.units - covered) * b.unitCents;
  const within = (stage: boolean) =>
    Object.entries(stage ? b.stageLimits : b.limits).every(([k, v]) => {
      const axis = k as keyof Attempt["resources"];
      return (
        rows
          .filter(
            (x) =>
              x.request.task === b.task &&
              (!stage || x.request.stage === b.stage),
          )
          .reduce((n, x) => n + x.request.resources[axis], r.resources[axis]) <=
        v
      );
    });
  const eligible =
    (["task", "stage", "tier", "destination", "operation"] as const).every(
      (k) => b[k] === r[k],
    ) &&
    t.attempts < b.attempts &&
    t.stall < b.stall &&
    within(false) &&
    within(true) &&
    Number.isSafeInteger(cash) &&
    t.cash + cash <= b.ceiling &&
    t.stageCash + cash <= b.stageLimit &&
    b.ceiling <= t.ceiling + 5000;
  return {
    remaining,
    covered,
    cash,
    maximum: t.cash + cash,
    ceiling: b.ceiling,
    eligible,
  };
}
const impact = z.strictObject({
  owner: key,
  signals: z.array(key).min(1),
  consumers: z.array(key).nullable(),
  queues: count.nullable(),
  databases: count.nullable(),
  tenants: count.nullable(),
  reversible: z.boolean().nullable(),
  capacity: count.nullable(),
  demand: count.nullable(),
});
export function exposure(value: unknown) {
  const i = impact.parse(value);
  const status = Object.values(i).includes(null)
    ? "unknown"
    : !i.reversible ||
        i.capacity! < i.demand! ||
        i.tenants! > 1 ||
        i.consumers!.length > 1
      ? "high"
      : "bounded";
  return {
    ...i,
    status,
    review: status === "bounded" ? "standard" : "strict",
    authorized: false,
  };
}
const benchmark = z.strictObject({
  opportunities: z.array(key).min(1).max(10000),
  accepted: count,
  wrongRefusals: count,
  critical: count,
  attempts: count,
  retries: count,
  grading: count,
  recovery: count,
  abstentions: count,
});
export function compareCost(base: unknown, next: unknown, tolerance: number) {
  const [x, y] = [benchmark.parse(base), benchmark.parse(next)] as const;
  count.parse(tolerance);
  const cost = (r: typeof x) =>
    r.attempts + r.retries + r.grading + r.recovery + r.abstentions;
  const matched =
    JSON.stringify([...x.opportunities].sort()) ===
      JSON.stringify([...y.opportunities].sort()) &&
    [x, y].every(
      (r) =>
        new Set(r.opportunities).size === r.opportunities.length &&
        r.accepted + r.wrongRefusals <= r.opportunities.length,
    );
  return {
    matched,
    total: cost(y),
    unit: y.accepted ? cost(y) / y.accepted : null,
    improved:
      matched &&
      y.accepted > 0 &&
      y.accepted >= x.accepted &&
      !y.critical &&
      y.wrongRefusals <= tolerance &&
      cost(y) < cost(x),
  };
}
