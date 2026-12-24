import { z } from "zod";
import {
  budgetSchema,
  attemptSchema,
  reservation,
  total,
  forecast,
  type Attempt,
  type Budget,
  type Reservation,
} from "../domain/spending-policy.js";
import { digest, key } from "../domain/workflow.js";
import { privateStore, fingerprint } from "./store.js";
export type BudgetPorts = {
  policy: () => unknown;
  now: () => number;
  connected: (pool: string, root: string) => boolean;
  verify: (binding: string, proof: string) => boolean;
  simulate: (r: Attempt) => void;
};
const book = z.strictObject({
  clock: z.int().nonnegative(),
  entries: z.array(reservation).max(10000),
});
export function openPool(root: string, p: BudgetPorts) {
  const db = privateStore(root, "allowance");
  const load = () => book.parse(db.read("ledger") ?? { clock: 0, entries: [] });
  function current(clock: number) {
    const b = budgetSchema.parse(p.policy());
    const now = z.int().nonnegative().parse(p.now());
    if (
      now < clock ||
      now >= b.validUntil ||
      now >= b.reset ||
      p.connected(b.pool, root) !== true
    )
      throw Error("Authority unavailable");
    return { b, now };
  }
  function approved(b: Budget) {
    return (
      b.ceiling === 0 ||
      (!!b.approval &&
        p.verify(fingerprint({ ...b, approval: null }), b.approval) === true)
    );
  }
  const held = { status: "held" } as const;
  function dispatch(input: unknown) {
    let reserved = false;
    try {
      const r = attemptSchema.parse(input);
      const result = db.transaction(() => {
        const ledger = load(),
          rows = ledger.entries;
        const { b, now } = current(ledger.clock);
        const old = rows.find((e) => e.request.id === r.id);
        if (old)
          return {
            status:
              fingerprint(old.request) !== fingerprint(r) || old.pool !== b.pool
                ? "held"
                : old.settled
                  ? "duplicate"
                  : "pending",
          } as const;
        if (
          rows.some(
            (e) =>
              e.pool === b.pool &&
              e.unit === b.unit &&
              ((e.period !== b.period && now < e.reset) ||
                (e.period === b.period && e.reset !== b.reset)),
          )
        )
          return held;
        const estimate = forecast(rows, b, r);
        if (!estimate.eligible || !approved(b) || rows.length >= 10000)
          return held;
        const entry: Reservation = {
          request: r,
          reset: b.reset,
          pool: b.pool,
          period: b.period,
          unit: b.unit,
          included: estimate.covered,
          max: estimate.cash,
          cash: estimate.cash,
          ceiling: b.ceiling,
          settled: false,
          milestone: null,
          time: now,
          expires: Math.min(b.validUntil, b.reset),
        };
        db.save("ledger", {
          clock: now,
          entries: [...rows, reservation.parse(entry)],
        });
        return { status: "reserved", b, now } as const;
      });
      if (result.status !== "reserved") return result;
      reserved = true;
      const { b, now } = current(result.now);
      if (fingerprint(b) !== fingerprint(result.b) || !approved(b))
        return { status: "pending" };
      // An approval check can outlive the price or allowance it verified.
      if (fingerprint(current(now).b) !== fingerprint(b))
        return { status: "pending" };
      p.simulate(structuredClone(r));
      return { status: "reserved" };
    } catch {
      return reserved ? { status: "pending" } : held;
    }
  }
  function settle(
    id: string,
    cents: number,
    milestone: string | null,
    proof: string,
  ) {
    return db.transaction(() => {
      const ledger = load();
      const b = budgetSchema.parse(p.policy());
      const now = z.int().nonnegative().parse(p.now());
      const entry = ledger.entries.find((e) => e.request.id === id);
      if (
        !entry ||
        entry.request.task !== b.task ||
        entry.pool !== b.pool ||
        p.connected(b.pool, root) !== true ||
        now < ledger.clock ||
        entry.settled ||
        !Number.isSafeInteger(cents) ||
        cents < 0 ||
        cents > entry.max
      )
        throw Error("Invalid settlement");
      key.nullable().parse(milestone);
      if (
        p.verify(
          fingerprint([entry, cents, milestone]),
          digest.parse(proof),
        ) !== true
      )
        throw Error("Settlement unverified");
      Object.assign(entry, { settled: true, cash: cents, milestone });
      db.save("ledger", { ...ledger, clock: now });
      return total(ledger.entries, b);
    });
  }
  return {
    dispatch,
    settle,
    balance: () => total(load().entries, budgetSchema.parse(p.policy())),
    forecast: (input: unknown) => {
      const l = load();
      return forecast(
        l.entries,
        current(l.clock).b,
        attemptSchema.parse(input),
      );
    },
    close: db.close,
  };
}
