import {
  eligible,
  limitDecision,
  permits,
  project,
  querySchema,
  sameRoot,
  type Policy,
  type Document,
} from "../domain/context.js";
import { z } from "zod";
export type Identity = Policy["origin"];
export type Freshness = {
  isolated: boolean;
  policyDigest: string | null;
  retentionVerified: boolean;
  usage?: unknown;
};
export type Stamp = { generation: number; revision: number; digest: string };
export type Store = {
  transaction<T>(work: () => T): T;
  remember(kind: "session" | "lesson", ids: string[]): string[];
  observe(
    tenant: string,
    epoch: number,
    policyDigest: string,
    now: number,
  ): void;
  stamp(): Stamp;
  list(): string[];
  replace(stamp: Stamp, ids: string[]): void;
  purge(ids: string[]): void;
  close(): void;
};
export type Ports = {
  actor: string;
  clock(): number;
  live(): Freshness;
  policy(digest: string): Policy;
  document(digest: string): Document;
  checkout(): Identity;
  origin(): Identity;
  store: Store;
};
const snapshot = z.strictObject({
  version: z.literal(1),
  tenant: z.string(),
  revision: z.int(),
  digest: z.string(),
  records: z.array(z.string()).max(512),
});
const held = Object.freeze({ status: "held" } as const);
export function session(ports: Ports) {
  const { store, actor } = ports;
  function authority() {
    const live = ports.live();
    const hash = live.policyDigest;
    const now = ports.clock();
    if (
      live.isolated !== true ||
      !hash ||
      !Number.isSafeInteger(now) ||
      now < 0
    )
      throw Error();
    const policy = ports.policy(hash);
    const matches = policy.identities.filter((i) => i.id === actor);
    if (
      matches.length !== 1 ||
      !sameRoot(matches[0]!.root, ports.checkout()) ||
      !sameRoot(policy.origin, ports.origin()) ||
      now >= policy.expires
    )
      throw Error();
    return { live, hash, now, policy, root: matches[0]!.root };
  }
  type Authority = ReturnType<typeof authority>;
  function guard<T>(work: (proof: Authority) => T): T | typeof held {
    try {
      // Persist trustworthy revocations even if access, promotion or parsing subsequently fails.
      const proof = store.transaction(() => {
        const evidence = authority();
        const { policy, hash, now } = evidence;
        store.observe(policy.organization, policy.epoch, hash, now);
        store.remember("session", policy.contaminated);
        store.purge(store.remember("lesson", policy.revoked));
        return evidence;
      });
      return store.transaction(() => work(proof));
    } catch {
      return held;
    }
  }
  function access(
    { live, hash, now, policy, root }: Authority,
    input?: unknown,
  ) {
    const query = input === undefined ? null : querySchema.parse(input);
    if (query) {
      if (
        !permits(policy, actor, query) ||
        limitDecision(policy.caps, live.usage ?? []) !== "allow" ||
        (query.destination === "provider" && live.retentionVerified !== true)
      )
        throw Error();
    } else if (actor !== policy.manager) throw Error();
    store.observe(policy.organization, policy.epoch, hash, now);
    const doc = ports.document(policy.sourceDigest);
    const stamp = store.stamp();
    if (
      doc.revision < stamp.revision ||
      (doc.revision === stamp.revision && stamp.digest !== policy.sourceDigest)
    )
      throw Error();
    const effective = {
      ...policy,
      revoked: store.remember("lesson", policy.revoked),
      contaminated: store.remember("session", policy.contaminated),
    };
    const valid = eligible(doc, effective, now);
    const ids = [...valid.keys()].sort();
    const indexed = store.list();
    const removed = indexed.filter((id) => !valid.has(id));
    const current = stamp.digest === policy.sourceDigest;
    if (current) store.purge(removed);
    const draft = {
      status: "preview",
      epoch: policy.epoch,
      revision: doc.revision,
      generation: stamp.generation,
      digest: policy.sourceDigest,
      sourceChanged: !current,
      added: ids.filter((id) => !indexed.includes(id)).length,
      removed: current ? 0 : removed.length,
    } as const;
    function finish<T>(result: T): T {
      const end = ports.live();
      const time = ports.clock();
      if (
        end.policyDigest !== hash ||
        end.isolated !== true ||
        !Number.isSafeInteger(time) ||
        time < now ||
        time >= policy.expires ||
        !sameRoot(root, ports.checkout()) ||
        !sameRoot(policy.origin, ports.origin())
      )
        throw Error();
      if (
        query &&
        (limitDecision(policy.caps, end.usage ?? []) !== "allow" ||
          (query.destination === "provider" && end.retentionVerified !== true))
      )
        throw Error();
      // Recheck both byte bindings after the final authority read, inside the transaction.
      ports.policy(hash);
      ports.document(policy.sourceDigest);
      if (
        time !== now &&
        [...valid.values()].some((item) => item.expires <= time)
      )
        throw Error();
      return result;
    }
    return { policy, query, valid, ids, stamp, current, draft, finish };
  }
  return {
    preview: () =>
      guard((proof) => {
        const a = access(proof);
        return a.finish(a.draft);
      }),
    promote: (reviewed: unknown) =>
      guard((proof) => {
        const a = access(proof);
        if (JSON.stringify(a.draft) !== JSON.stringify(reviewed)) throw Error();
        store.replace(
          {
            generation: a.stamp.generation + 1,
            revision: a.draft.revision,
            digest: a.draft.digest,
          },
          a.ids,
        );
        return a.finish({ status: "promoted" } as const);
      }),
    get: (input: unknown) =>
      guard((proof) => {
        if (input === undefined) throw Error();
        const a = access(proof, input);
        if (!a.query || !a.current) return a.finish(held);
        const indexed = new Set(store.list());
        for (const id of a.valid.keys())
          if (!indexed.has(id)) a.valid.delete(id);
        if (!a.valid.has(a.query.record)) return a.finish(held);
        return a.finish(project(a.valid, a.policy, actor, a.query));
      }),
    matches: (checkout: string) => ports.checkout().path === checkout,
    decisions: (input: unknown) =>
      guard((proof) => {
        const binding = z
          .strictObject({
            tenant: z.string(),
            task: z.string(),
            pin: z.string(),
          })
          .parse(input);
        if (binding.tenant !== proof.policy.organization) throw Error();
        const assignments = (proof.policy.decisions ?? []).filter(
          (row) => row.task === binding.task && row.pin === binding.pin,
        );
        if (
          new Set(
            assignments.map((row) =>
              JSON.stringify([row.product, row.project]),
            ),
          ).size > 1 ||
          assignments.length > 5 ||
          new Set(assignments.map((row) => row.record)).size !==
            assignments.length
        )
          throw Error();
        const items = [];
        let deadline = proof.policy.expires;
        for (const row of assignments) {
          const { sourceTask, confirmed, pin, sourceDigest, ...target } = row;
          if (sourceDigest !== proof.policy.sourceDigest) throw Error();
          const query = {
            ...target,
            producer: binding.tenant,
            destination: "local" as const,
          };
          const a = access(proof, query);
          if (
            !a.current ||
            confirmed > proof.now ||
            ports.clock() >= confirmed + 90 * 86400
          )
            throw Error();
          const indexed = new Set(store.list());
          for (const id of a.valid.keys())
            if (!indexed.has(id)) a.valid.delete(id);
          const item = a.valid.get(row.record);
          // Derived summaries and instructions never become project decisions.
          if (!item || item.kind !== "rule" || item.sources.length)
            throw Error();
          project(a.valid, a.policy, actor, { ...query, task: sourceTask });
          deadline = Math.min(deadline, item.expires, confirmed + 90 * 86400);
          items.push({
            record: row.record,
            sourceTask,
            confirmed,
            value: item.value,
          });
          a.finish(null);
        }
        const finalTime = z.int().min(proof.now).parse(ports.clock());
        if (
          finalTime >= deadline ||
          new TextEncoder().encode(JSON.stringify(items)).length > 3500
        )
          throw Error();
        return { status: "allowed", items } as const;
      }),
    backup: () =>
      guard((proof) => {
        const a = access(proof);
        if (!a.current) throw Error();
        return a.finish({
          version: 1,
          tenant: a.policy.organization,
          revision: a.stamp.revision,
          digest: a.stamp.digest,
          records: store.list(),
        });
      }),
    restore: (value: unknown) =>
      guard((proof) => {
        const saved = snapshot.parse(value);
        const a = access(proof);
        if (
          !a.current ||
          saved.tenant !== a.policy.organization ||
          saved.revision !== a.draft.revision ||
          saved.digest !== a.draft.digest
        )
          throw Error();
        const indexed = new Set(store.list());
        const ids = a.ids.filter(
          (id) => indexed.has(id) && saved.records.includes(id),
        );
        store.replace(
          {
            generation: a.stamp.generation + 1,
            revision: saved.revision,
            digest: saved.digest,
          },
          ids,
        );
        return a.finish({ status: "restored", count: ids.length } as const);
      }),
    close: () => store.close(),
  };
}
