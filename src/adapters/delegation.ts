import { createHash } from "node:crypto";
import { delegationBatch, selectSpecialist } from "../domain/delegation.js";
import { digest, key } from "../domain/workflow.js";
import { z } from "zod";

function pin(data: unknown) {
  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}
// Previewing even a perfect evaluation never creates a grant.
export function delegationPreview(input: unknown, now: number) {
  const batch = delegationBatch.parse(input);
  const policy = pin(["delegation-policy-v1", batch.policy]);
  const evidence = pin(["delegation-results-v1", policy, batch.evidence]);
  const selection = selectSpecialist(batch, now);
  return {
    ...selection,
    policy,
    evidence,
    authorized: false,
    externalAction: false,
  };
}
const grant = z.strictObject({
  agent: key,
  level: z.enum(["read-only", "scoped-change"]),
  policy: digest,
  evidence: digest,
  consent: digest,
  budget: digest,
  expires: z.int().positive(),
});
export type DelegationGrant = z.infer<typeof grant>;
export type Intent = Readonly<
  DelegationGrant & {
    project: string;
    tree: string;
    host: string;
    task: string;
    run: string;
    scope: string;
    agent: string;
    revision: string;
    trial: string | null;
    level: "read-only" | "scoped-change";
  }
>;
// The trusted host owns revocation, the budget ledger and the durable single-use queue.
export async function queueSpecialist(
  input: unknown,
  approval: unknown,
  now: number,
  host: {
    verify: (intent: Intent) => boolean;
    enqueueOnce: (intent: Intent) => boolean | Promise<boolean>;
  },
) {
  const stop = (reason: string) => ({
    queued: false,
    mode: reason === "reconcile" ? "hold" : "single",
    reason,
    authorized: false,
  });
  try {
    const batch = delegationBatch.parse(input);
    const p = batch.policy;
    const preview = delegationPreview(batch, now);
    const chosen = preview.specialist;
    if (!chosen) return stop(preview.reason);
    const g = grant.parse(approval);
    if (
      g.agent !== chosen.agent ||
      g.level !== chosen.level ||
      g.budget === g.consent ||
      g.policy !== preview.policy ||
      g.evidence !== preview.evidence ||
      g.expires <= now ||
      g.expires > p.expires
    )
      return stop("stale-grant");
    const { host: target, project, tree, scope, task, run } = p;
    const { agent, revision, level } = chosen;
    const trial = p.pool.find((c) => c.agent === agent)!.trial;
    const intent = Object.freeze({
      ...g,
      host: target,
      project,
      tree,
      scope,
      task,
      run,
      agent,
      revision,
      trial,
      level,
    });
    if (host.verify(intent) !== true) return stop("unverified");
    if ((await host.enqueueOnce(intent)) !== true) return stop("reconcile");
    return { queued: true, mode: level, agent, authorized: false };
  } catch {
    return stop("reconcile");
  }
}
