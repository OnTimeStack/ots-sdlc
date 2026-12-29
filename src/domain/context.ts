import { z } from "zod";
const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const integer = z.int().nonnegative();
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const target = {
  product: id,
  project: id,
  task: id,
  contract: id,
  purpose: id,
};
const destination = z.enum(["local", "export", "provider"]);
const unique = z
  .array(id)
  .max(512)
  .refine((xs) => new Set(xs).size === xs.length);
const text = z
  .string()
  .min(1)
  .max(1000)
  .refine(
    (s) =>
      !/[\x00-\x1f@]|(?:password|secret|bearer|api[_ -]?key|token)\s*[:= ]|:\/\//i.test(
        s,
      ),
  );
const metadata = {
  ...target,
  id,
  owner: id,
  session: id,
  sources: unique,
  expires: integer,
};
const record = z.discriminatedUnion("kind", [
  z.strictObject({
    ...metadata,
    kind: z.enum(["lesson", "rule", "summary"]),
    value: text,
  }),
  z.strictObject({
    ...metadata,
    kind: z.literal("catalog"),
    value: z.strictObject({ renderer: id, library: id }),
  }),
  z.strictObject({
    ...metadata,
    kind: z.literal("rate"),
    value: z.strictObject({
      currency: z.string().regex(/^[A-Z]{3}$/),
      unit: z.literal("function-point"),
      amount: z.string().regex(/^[0-9]{1,12}(\.[0-9]{1,6})?$/),
    }),
  }),
]);
export const contextSchema = z.strictObject({
  version: z.literal(1),
  tenant: id,
  revision: integer,
  records: z.array(record).max(512),
});
export type Document = z.infer<typeof contextSchema>;
export type Entry = Document["records"][number];
const scope = {
  scope: z.enum(["organization", "contract", "product", "project", "task"]),
  resource: id,
  window: id,
  unit: z.enum(["minor", "calls", "tokens", "seconds"]),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
};
const dimension = z
  .strictObject({ ...scope, maximum: integer })
  .refine((r) => (r.unit === "minor") === (r.currency !== null));
const usage = z.strictObject({
  ...scope,
  maximum: integer,
  used: integer,
  requested: integer.positive(),
});
export function limitDecision(caps: unknown, consumption: unknown) {
  const limits = z.array(dimension).max(128).safeParse(caps);
  const rows = z.array(usage).max(128).safeParse(consumption);
  if (
    !limits.success ||
    !rows.success ||
    limits.data.length !== rows.data.length
  )
    return "deny";
  const remaining = [...rows.data];
  for (const bound of limits.data) {
    const index = remaining.findIndex(
      (u) =>
        u.maximum === bound.maximum &&
        u.scope === bound.scope &&
        u.unit === bound.unit &&
        u.window === bound.window &&
        u.resource === bound.resource &&
        u.currency === bound.currency,
    );
    if (index === -1) return "deny";
    const row = remaining.splice(index, 1)[0]!;
    if (row.requested > bound.maximum - row.used) return "deny";
  }
  return "allow";
}
const identity = z.strictObject({
  path: z.string().min(1).max(4096),
  device: z.string().regex(/^\d+$/),
  inode: z.string().regex(/^\d+$/),
});
const grant = z.strictObject({
  ...target,
  producer: id,
  consumer: id,
  records: unique,
  destinations: z.array(destination).min(1).max(3),
  deny: z.boolean(),
});
export const registrySchema = z.strictObject({
  version: z.literal(1),
  epoch: integer,
  expires: integer,
  organization: id,
  origin: identity,
  sourceDigest: digest,
  manager: id,
  identities: z.array(z.strictObject({ id, root: identity })).max(256),
  grants: z.array(grant).max(512),
  // Only the independently pinned registry can confirm reuse on a receiving plan.
  decisions: z
    .array(
      z.strictObject({
        ...target,
        sourceTask: id,
        sourceDigest: digest,
        record: id,
        confirmed: integer,
        pin: digest,
      }),
    )
    .max(512)
    .optional(),
  revoked: unique,
  contaminated: unique,
  caps: z.array(dimension).max(128),
});
export const querySchema = z.strictObject({
  ...target,
  producer: id,
  record: id,
  destination,
});
export type Policy = z.infer<typeof registrySchema>;
export type Query = z.infer<typeof querySchema>;
export function sameRoot(
  a: z.infer<typeof identity>,
  b: z.infer<typeof identity>,
) {
  return a.path === b.path && a.device === b.device && a.inode === b.inode;
}
export function mode(required: boolean, fresh: boolean) {
  return fresh ? "scoped" : required ? "held" : "generic";
}
function sameScope(
  a: Query | Entry | Policy["grants"][number],
  b: Entry | Query,
) {
  return (
    a.contract === b.contract &&
    a.product === b.product &&
    a.project === b.project &&
    a.task === b.task &&
    a.purpose === b.purpose
  );
}
export function permits(policy: Policy, actor: string, q: Query) {
  if (q.producer !== policy.organization) return false;
  const matches = policy.grants.filter(
    (g) => g.producer === q.producer && g.consumer === actor && sameScope(g, q),
  );
  const allows = matches.filter((g) => !g.deny);
  const covers = (g: Policy["grants"][number]) =>
    g.records.includes(q.record) && g.destinations.includes(q.destination);
  return (
    allows.length > 0 &&
    allows.every(covers) &&
    !matches.some((g) => g.deny && covers(g))
  );
}
// Require a topological order so cycles, forward references and duplicate IDs fail closed.
export function eligible(doc: Document, policy: Policy, now: number) {
  if (doc.tenant !== policy.organization) throw Error();
  const seen = new Set<string>();
  const current = new Map<string, Entry>();
  for (const item of doc.records) {
    if (
      seen.has(item.id) ||
      item.sources.some((id) => !seen.has(id)) ||
      (item.kind === "summary" && !item.sources.length)
    )
      throw Error();
    seen.add(item.id);
    if (
      item.expires <= now ||
      policy.revoked.includes(item.id) ||
      policy.contaminated.includes(item.session)
    )
      continue;
    if (
      item.sources.every((id) => {
        const source = current.get(id);
        return source && source.kind !== "rate" && sameScope(source, item);
      })
    )
      current.set(item.id, item);
  }
  return current;
}
export function project(
  records: Map<string, Entry>,
  policy: Policy,
  actor: string,
  q: Query,
) {
  const item = records.get(q.record);
  if (!item || !sameScope(q, item)) throw Error();
  const visited = new Set<string>();
  function check(entry: Entry) {
    if (visited.has(entry.id)) return;
    if (!permits(policy, actor, { ...q, record: entry.id })) throw Error();
    visited.add(entry.id);
    for (const id of entry.sources) {
      const source = records.get(id);
      if (!source) throw Error();
      check(source);
    }
  }
  check(item);
  if (q.destination !== "local") {
    if (item.kind === "rate") throw Error();
    return { status: "allowed", kind: item.kind } as const;
  }
  return { status: "allowed", kind: item.kind, value: item.value } as const;
}
