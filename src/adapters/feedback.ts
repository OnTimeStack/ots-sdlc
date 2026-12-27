import { z } from "zod";
import { feedbackInput, triage } from "../domain/feedback.js";
import { incidentSchema } from "../domain/incident.js";
import { eligibleWindow } from "../domain/monitoring.js";
import { regressionTarget } from "../domain/regression.js";
import { digest, key } from "../domain/workflow.js";
import { fingerprint as hash, privateStore } from "./store.js";
import { openIncidents } from "./incident.js";
import type { IncidentAuthority } from "../application/incident.js";

export function feedbackPreview(raw: unknown) {
  const data = feedbackInput.parse(raw);
  const {
    tenant,
    repository,
    window: p,
    review: r,
    family,
    reason,
    owner,
    severity,
    affected,
    privacy,
    retainUntil,
  } = data;
  const route = triage(data);
  if (!eligibleWindow(p)) throw Error("Inactive window");
  if (
    r.binding !== hash(["monitoring-v1", p]) ||
    r.slot !== hash(["daily", p.project, p.release, p.until]) ||
    r.receipt === r.payload
  )
    throw Error("Invalid window binding");
  const evidence = hash([
    "observation",
    r.binding,
    r.slot,
    r.receipt,
    r.payload,
  ]);
  const scope = hash(["learning", tenant, p.project, family, reason]);
  const signal = incidentSchema.parse({
    version: 1,
    id: hash([scope, r.slot]),
    release: p.release,
    impact: reason,
    owner,
    source: "alert",
    family: scope,
    session: hash([scope, r.slot]),
    evidence,
    harm: reason,
    gap: "production-regression",
    stage: "learn",
    severity,
    affected,
    at: p.until,
    retainUntil,
    privacy,
  });
  const marker = hash(["follow-up", scope, p.release]);
  const issue =
    route === "investigate"
      ? null
      : {
          title:
            reason === "latency"
              ? "Review a latency regression"
              : "Review an error-rate regression",
          body:
            (route === "fix"
              ? "Reproduce the localized failure and prepare a scoped correction."
              : "Revisit the specification and evaluate impact before implementation.") +
            "\n\n- [ ] Add a synthetic regression and a healthy comparison.\n- [ ] Verify recovery and update documentation.\n\n<!-- ots-follow-up " +
            marker +
            " -->",
        };
  const pin = hash(["feedback-v1", data, route, issue]);
  return {
    tenant,
    repository,
    scope,
    profiles: r.profiles,
    route,
    signal,
    issue,
    marker,
    pin,
    recordPin: hash([tenant, "record", signal]),
    authorized: false,
  };
}
const approval = z.strictObject({
  pin: digest,
  consent: digest,
  budget: digest,
  expires: z.int().positive(),
});
type Request = Readonly<{
  method: "POST" | "GET";
  path: string;
  body?: Readonly<{ title: string; body: string }>;
}>;
type Transport = (request: Request) => Promise<unknown>;
const pending = z.strictObject({
  pin: digest,
  repository: z.string(),
  issue: z.int().positive().nullable(),
});
export function openFeedback(
  root: string,
  tenant: string,
  authority: IncidentAuthority,
) {
  key.parse(tenant);
  const incidents = openIncidents(root, tenant, authority);
  const db = (() => {
    try {
      return privateStore(root, "followups");
    } catch (error) {
      incidents.close();
      throw error;
    }
  })();
  function current() {
    const now = authority.now();
    if (authority.current() !== tenant || !Number.isSafeInteger(now))
      throw Error("Changed authority");
    return now;
  }
  function checked(raw: unknown, proof: string, reconciliation = false) {
    const plan = feedbackPreview(raw),
      now = current();
    if (
      plan.tenant !== tenant ||
      plan.signal.at > now ||
      now >= plan.signal.retainUntil ||
      (!reconciliation && now >= plan.signal.at + 86400) ||
      authority.verify(plan.pin, digest.parse(proof)) !== true
    )
      throw Error("Unverified feedback");
    return plan;
  }
  function record(raw: unknown, proof: string, recordProof: string) {
    const plan = checked(raw, proof);
    return incidents.record(plan.signal, recordProof);
  }
  function context(raw: unknown, target: unknown) {
    const plan = feedbackPreview(raw),
      t = regressionTarget.parse(target);
    current();
    if (
      plan.tenant !== tenant ||
      t.scope !== plan.scope ||
      [...t.profiles].sort().join("/") !== plan.profiles.join("/")
    )
      throw Error("Wrong regression scope");
    const design = incidents.regressionPlan(t, plan.signal);
    return {
      design,
      discovery: incidents.select("discovery", plan.scope),
      prepare: incidents.select("prepare", plan.scope),
    };
  }
  async function publish(
    raw: unknown,
    proof: string,
    grant: unknown,
    send: Transport,
    reconcile?: number,
  ) {
    const stop = (reason: string) => ({ status: reason, authorized: false });
    try {
      const p = checked(raw, proof, reconcile !== undefined);
      if (!p.issue) return stop("investigate");
      const g = approval.parse(grant);
      const group = incidents.inspect(
        hash([p.signal.release, p.signal.impact, p.scope]),
      );
      if (
        (group.closed && reconcile === undefined) ||
        group.revoked ||
        !incidents.hasSignal(p.signal)
      )
        return stop("review-incident");
      const number =
        reconcile === undefined ? null : z.int().positive().parse(reconcile);
      const method = number === null ? "POST" : "GET";
      const path =
        "/repos/" +
        p.repository +
        "/issues" +
        (number === null ? "" : "/" + number);
      const request: Request = Object.freeze({
        method,
        path,
        ...(number === null ? { body: Object.freeze(p.issue) } : {}),
      });
      const check = () =>
        g.pin === p.pin &&
        g.consent !== g.budget &&
        g.expires > current() &&
        authority.verify(issueApprovalPin(tenant, request, g), g.consent) ===
          true;
      if (!check()) return stop("not-approved");
      const prior = db.transaction(() => {
        const state = db.read(p.marker);
        if (state) return pending.parse(state);
        if (number !== null) throw Error("No pending issue");
        db.save(p.marker, {
          repository: p.repository,
          pin: p.pin,
          issue: null,
        });
        return null;
      });
      if (prior) {
        if (prior.repository !== p.repository) return stop("review-target");
        if (prior.issue)
          return { status: "existing", number: prior.issue, authorized: false };
        if (number === null || prior.pin !== p.pin) return stop("reconcile");
      }
      if (!check() || !incidents.hasSignal(p.signal)) return stop("reconcile");
      const reply = z
        .object({
          number: z.int().positive(),
          repository_url: z.string(),
          title: z.string(),
          body: z.string(),
          pull_request: z.never().optional(),
        })
        .parse(await send(request));
      if (
        reply.repository_url !==
          "https://api.github.com/repos/" + p.repository ||
        reply.title !== p.issue.title ||
        reply.body !== p.issue.body ||
        (number !== null && reply.number !== number)
      )
        return stop("reconcile");
      db.transaction(() => {
        current();
        const entry = pending.parse(db.read(p.marker));
        if (
          entry.pin !== p.pin ||
          (entry.issue !== null && entry.issue !== reply.number)
        )
          throw Error("Conflicting receipt");
        db.save(p.marker, { ...entry, issue: reply.number });
      });
      return {
        status: number === null ? "created" : "reconciled",
        number: reply.number,
        authorized: false,
      };
    } catch {
      return stop("reconcile");
    }
  }
  return {
    incidents,
    record,
    context,
    publish,
    close() {
      db.close();
      incidents.close();
    },
  };
}
export function issueApprovalPin(
  tenant: string,
  request: Request,
  raw: unknown,
) {
  const { pin, budget, expires } = approval.parse(raw);
  return hash([
    key.parse(tenant),
    "issue-v1",
    pin,
    request.method,
    request.path,
    request.body ?? null,
    budget,
    expires,
  ]);
}
