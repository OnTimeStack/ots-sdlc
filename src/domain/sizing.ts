import { z } from "zod";
import { key, digest } from "./workflow.js";
import { discoverySchema, projection } from "./discovery.js";

const classes = ["EI", "EO", "EQ", "ILF", "EIF"] as const;
const weights = {
  EI: [3, 4, 6],
  EO: [4, 5, 7],
  EQ: [3, 4, 6],
  ILF: [7, 10, 15],
  EIF: [5, 7, 10],
};
const levels = ["low", "average", "high"] as const;
const text = z.string().trim().min(1).max(180);
const positive = z.number().min(0.0001).max(1000000);
const whole = z.int().positive().max(1000000);
export const productivity = z.intersection(
  z
    .strictObject({
      basis: z.literal("hours"),
      capacity: positive,
      low: positive,
      high: positive,
      period: key,
      dependencyPeriods: z.int().nonnegative().max(10000),
      history: digest,
    })
    .or(
      z.strictObject({
        basis: z.literal("throughput"),
        low: positive,
        high: positive,
        period: key,
        dependencyPeriods: z.int().nonnegative().max(10000),
        history: digest,
      }),
    ),
  z.object({ low: positive, high: positive }).refine((x) => x.low <= x.high),
);
export const sizingSchema = z.strictObject({
  version: z.literal(1),
  proposal: key,
  revision: whole,
  draft: discoverySchema,
  boundary: text,
  purpose: z.enum(["product", "enhancement", "reconstruction"]),
  baseline: digest,
  analyst: key,
  confirmed: z.boolean(),
  selected: z.array(key).max(120),
  history: productivity.optional(),
  items: z
    .array(
      z.strictObject({
        id: key,
        name: text,
        function: key,
        phase: key,
        source: z.enum(["requirement", "flow", "contract"]),
        reference: key,
        channel: key,
        category: z.enum(classes).nullable(),
        complexity: z.enum(levels).nullable(),
        rationale: text,
        action: z.enum(["add", "change", "delete", "retain"]),
        decision: z.enum(["include", "exclude", "pending", "duplicate"]),
        confidence: z.enum(["low", "medium", "high"]),
        assumption: text,
        question: text.nullable(),
      }),
    )
    .max(500),
});
export type Scope = z.infer<typeof sizingSchema>;
export function measure(input: unknown) {
  const s = sizingSchema.parse(input);
  projection(s.draft);
  const phases = s.draft.scope.phases;
  if (
    new Set(s.selected).size !== s.selected.length ||
    s.selected.some((id) => !phases.some((p) => p.id === id && p.optional)) ||
    new Set(s.items.map((x) => x.id)).size !== s.items.length
  )
    throw Error("Invalid selection");
  const selected = phases
    .filter((p) => !p.optional || s.selected.includes(p.id))
    .map((p) => p.id);
  const included = new Map<string, number>();
  for (const i of s.items)
    if (i.decision === "include" && selected.includes(i.phase))
      included.set(i.function, (included.get(i.function) ?? 0) + 1);
  const duplicates = [...included].filter(([, n]) => n > 1).map(([k]) => k);
  const missing = selected.filter((id) => !s.items.some((i) => i.phase === id));
  const rows = s.items.map((i) => {
    if (!phases.some((p) => p.id === i.phase)) throw Error("Unknown phase");
    const active = selected.includes(i.phase);
    const unresolved =
      active &&
      (i.decision === "pending" ||
        (i.decision === "duplicate" &&
          !s.items.some(
            (x) =>
              x.function === i.function &&
              x.decision === "include" &&
              x.category === i.category &&
              x.action === i.action &&
              x.complexity === i.complexity &&
              selected.includes(x.phase),
          )) ||
        (i.decision === "include" &&
          (!i.complexity ||
            !i.category ||
            !!i.question ||
            duplicates.includes(i.function))));
    const countable =
      active &&
      !unresolved &&
      i.decision === "include" &&
      (s.purpose === "enhancement"
        ? i.action !== "retain"
        : i.action !== "delete");
    const points =
      countable && i.category && i.complexity
        ? weights[i.category][levels.indexOf(i.complexity)]!
        : null;
    return { ...i, active, unresolved, points };
  });
  const points = rows.reduce((sum, r) => sum + (r.points ?? 0), 0);
  const ready =
    s.confirmed &&
    points > 0 &&
    !missing.length &&
    !rows.some((r) => r.unresolved);
  const byAction = Object.fromEntries(
    ["add", "change", "delete", "retain"].map((k) => [
      k,
      rows
        .filter((r) => r.action === k)
        .reduce((n, r) => n + (r.points ?? 0), 0),
    ]),
  );
  return {
    byAction,
    explanation:
      "A square metre measures area. A function point (FP) measures software functionality from the user perspective, including inputs, outputs, inquiries and logical data. Compare scope and price using the count. Team history and available capacity are needed to estimate time.",
    boundary: s.boundary,
    purpose: s.purpose,
    revision: s.revision,
    rows,
    points,
    duplicates,
    missing,
    ready,
    question: ready
      ? "What amount do you charge per function point, and in which currency? You may revise it or leave pricing open."
      : null,
  };
}
export function delivery(points: number, value: unknown) {
  whole.parse(points);
  const p = productivity.parse(value);
  const hours = p.basis === "hours" ? [points * p.low, points * p.high] : null;
  const duration =
    p.basis === "hours"
      ? [(points * p.low) / p.capacity, (points * p.high) / p.capacity]
      : [points / p.high, points / p.low];
  const periods = duration.map((n) => Math.ceil(n) + p.dependencyPeriods);
  if (!periods.every(Number.isSafeInteger)) throw Error("Unsupported duration");
  return { hours, periods, period: p.period };
}
export function laborEstimate(input: unknown) {
  const args = z.array(z.string()).length(8).parse(input);
  const [low, high, cost] = args.slice(0, 3).map((x) =>
    positive.parse(
      Number(
        z
          .string()
          .regex(/^\d{1,7}(?:\.\d{1,4})?$/)
          .parse(x),
      ),
    ),
  ) as [number, number, number];
  if (high < low) throw Error("Invalid range");
  const unadjustedPoints = classes.reduce((total, cls, i) => {
    const triple = z
      .string()
      .regex(/^\d{1,5},\d{1,5},\d{1,5}$/)
      .parse(args[i + 3]);
    return (
      total +
      triple.split(",").reduce((n, c, j) => n + Number(c) * weights[cls][j]!, 0)
    );
  }, 0);
  if (!unadjustedPoints) throw Error("No functions");
  return {
    unadjustedPoints,
    estimates: [low, high].map((hoursPerPoint) => {
      const h =
        BigInt(unadjustedPoints) * BigInt(Math.round(hoursPerPoint * 10000));
      const cents = (h * BigInt(Math.round(cost * 10000)) + 500000n) / 1000000n;
      if (cents > BigInt(Number.MAX_SAFE_INTEGER))
        throw Error("Outside labor range");
      return {
        hoursPerPoint,
        hours: Number(h) / 10000,
        laborUsd: Number(cents) / 100,
      };
    }),
    spendingAuthorized: false,
  };
}
const sourceRecord = z.strictObject({
  source: z.enum(["requirement", "flow", "contract"]),
  reference: key,
  phase: key,
  channel: key,
  validated: z.literal(true),
  functions: z
    .array(
      z.strictObject({
        id: key,
        name: text,
        kind: z.enum(["input", "output", "lookup", "maintained", "referenced"]),
        assumption: text,
      }),
    )
    .min(1)
    .max(50),
});
export function suggestInventory(input: unknown) {
  const records = z.array(sourceRecord).min(1).max(100).parse(input);
  const categories = {
    input: "EI",
    output: "EO",
    lookup: "EQ",
    maintained: "ILF",
    referenced: "EIF",
  } as const;
  const rows = records.flatMap((r, i) =>
    r.functions.map((f, j) => ({
      id: "row-" + i + "-" + j,
      name: f.name,
      function: f.id,
      phase: r.phase,
      source: r.source,
      reference: r.reference,
      channel: r.channel,
      assumption: f.assumption,
      category: categories[f.kind],
      complexity: null,
      decision: "pending",
      question:
        "Confirm boundary, change type, complexity and shared behavior.",
    })),
  );
  if (rows.length > 500) throw Error("Split inventory");
  return rows.map((row) => ({
    ...row,
    shared: rows.filter((r) => r.function === row.function).length > 1,
  }));
}
