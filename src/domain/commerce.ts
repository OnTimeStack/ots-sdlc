import { copy } from "./discovery.js";
import { z } from "zod";
import { key } from "./workflow.js";
import { sizingSchema } from "./sizing.js";
const currency = z.enum([
  "USD",
  "EUR",
  "BRL",
  "GBP",
  "CAD",
  "AUD",
  "CHF",
  "JPY",
  "KWD",
]);
type Currency = z.infer<typeof currency>;
const amount = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,3})?$/);
function scale(c: Currency) {
  return c === "JPY" ? 0 : c === "KWD" ? 3 : 2;
}
function units(s: string, c: Currency) {
  const [i, f = ""] = s.split(".");
  if (f.length > scale(c)) throw Error("Check currency precision");
  return BigInt(i! + f.padEnd(scale(c), "0"));
}
function format(n: bigint, c: Currency) {
  const digits = scale(c),
    v = n.toString().padStart(digits + 1, "0");
  return digits ? v.slice(0, -digits) + "." + v.slice(-digits) : v;
}
const label = copy
  .max(150)
  .refine((s) => s.split(" ").every((w) => w.length <= 28));
const terms = z.strictObject({
  excludeOpen: z.boolean().optional(),
  validUntil: z.iso.date(),
  conditions: label,
  installments: z.int().min(1).max(36),
  extras: z
    .array(
      z.strictObject({
        name: label,
        kind: z.enum(["one-time", "recurring", "third-party"]),
        amount,
        period: label.nullable(),
      }),
    )
    .max(30),
});
export const decision = z.discriminatedUnion("choice", [
  z.strictObject({ choice: z.literal("clear") }),
  z.strictObject({ choice: z.literal("defer") }),
  z.strictObject({ choice: z.literal("sell"), currency, amount, terms }),
  z.strictObject({ choice: z.literal("free"), currency, terms }),
]);
export const commerceSchema = z.strictObject({ scope: sizingSchema, decision });
export type Decision = z.infer<typeof decision>;
export function price(points: number, d: Decision) {
  if (d.choice === "clear" || d.choice === "defer") return null;
  const { currency: c, terms: t } = d;
  const unit = d.choice === "free" ? 0n : units(d.amount, c);
  if (!unit && d.choice !== "free") throw Error("Explicit free offer required");
  if (d.choice === "free" && t.extras.length)
    throw Error("Free offers cannot include charges");
  const base = unit * BigInt(points);
  let total = base;
  const names = new Set<string>();
  const extras = t.extras.map((x) => {
    if (names.has(x.name) || (x.kind === "recurring") !== !!x.period)
      throw Error("Review extras");
    names.add(x.name);
    const cost = units(x.amount, c);
    if (x.kind === "one-time") total += cost;
    return { ...x, amount: format(cost, c) };
  });
  const n = BigInt(t.installments);
  if (n > 1n && total < n) throw Error("Empty installment");
  return {
    excludeOpen: t.excludeOpen === true,
    currency: c,
    unit: format(unit, c),
    base: format(base, c),
    total: format(total, c),
    extras,
    conditions: t.conditions,
    validUntil: t.validUntil,
    installments: Array.from({ length: t.installments }, (_, i) =>
      format(total / n + (BigInt(i) < total % n ? 1n : 0n), c),
    ),
  };
}
const bps = z.int().min(0).max(9999);
const estimate = z.strictObject({
  points: z.int().min(1).max(1000000),
  currency,
  cost: amount,
  actual: amount.optional(),
  contingencyBps: bps.optional(),
  adjustment: z
    .strictObject({ kind: z.enum(["markup", "margin"]), bps })
    .optional(),
  fx: z
    .strictObject({
      to: currency,
      date: z.iso.date(),
      source: key,
      numerator: z.int().positive(),
      denominator: z.int().positive(),
    })
    .optional(),
});
export function internalEstimate(value: unknown) {
  const e = estimate.parse(value),
    c = e.currency;
  const base = units(e.cost, c) * BigInt(e.points);
  const round = (n: bigint, d: bigint) => (n + d / 2n) / d;
  const contingency = round(base * BigInt(e.contingencyBps ?? 0), 10000n);
  const risk = base + contingency,
    a = e.adjustment,
    fx = e.fx;
  const adjusted = !a
    ? null
    : a.kind === "markup"
      ? round(risk * (10000n + BigInt(a.bps)), 10000n)
      : round(risk * 10000n, 10000n - BigInt(a.bps));
  return {
    currency: c,
    base: format(base, c),
    contingency: format(contingency, c),
    adjusted: adjusted === null ? null : format(adjusted, c),
    varianceMinorUnits: e.actual
      ? (units(e.actual, c) - base).toString()
      : null,
    converted: fx
      ? {
          ...fx,
          value: format(
            round(
              base * BigInt(fx.numerator) * 10n ** BigInt(scale(fx.to)),
              BigInt(fx.denominator) * 10n ** BigInt(scale(c)),
            ),
            fx.to,
          ),
        }
      : null,
    spendingAuthorized: false,
  };
}
