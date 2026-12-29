import { randomUUID, createHash } from "node:crypto";
import { accountStatus, nativeAccount } from "./accounts.js";
import {
  evaluate,
  identity,
  rank,
  recent,
  fits,
  supported,
} from "./catalog.js";
import { claim, funded, protectedTier } from "./funding.js";
import { decide } from "./router.js";

export function scope(policy, directory, agent, sessionID, now = Date.now()) {
  const p = policy?.portfolio;
  if (
    policy?.version !== 1 ||
    !supported(agent) ||
    !directory?.startsWith("/") ||
    directory !== p?.directory ||
    !recent(p.verifiedAt, now) ||
    p.privacy !== "workspace" ||
    !Array.isArray(p.providers) ||
    !Object.hasOwn(policy.agents ?? {}, agent) ||
    typeof p.from !== "string" ||
    p.from.endsWith(":free")
  )
    return;
  for (const task of [
    policy.agents[agent],
    policy.sessions?.[sessionID]?.[agent],
  ]) {
    if (task?.privacy != null && task.privacy !== "workspace") return;
  }
  return p;
}
const fresh = (q, now) =>
  q?.available === true &&
  Number.isFinite(q.at) &&
  now >= q.at * 1000 - 1000 &&
  now - q.at * 1000 <= 45000;
const requestID = () => createHash("sha256").update(randomUUID()).digest("hex");

// Keep room for one planning assignment (20k) and a critical review (40k).
// The controller still owns the atomic reservation and the five-point margin.
function fitsLifecycle(q, provider, request, critical) {
  const { agent, input, output } = request;
  const slots = agent.startsWith("ots-discovery-")
    ? 3
    : agent.startsWith("ots-review-") && critical
      ? 0
      : 2;
  const pointUnit = q.points / Math.ceil((input + output) / 20000);
  if (
    !Number.isSafeInteger(q.points) ||
    !Number.isSafeInteger(pointUnit) ||
    pointUnit <= 0 ||
    !Array.isArray(q.windows) ||
    !q.windows.some((w) => w?.minutes === 10080) ||
    (provider === "claude-agent" && !q.windows.some((w) => w?.minutes === 300))
  )
    return false;
  return q.windows.every(
    (w) =>
      Number.isFinite(w?.used) &&
      w.used >= 0 &&
      Number.isSafeInteger(w.reserved) &&
      w.reserved >= 0 &&
      w.used + w.reserved + q.points + pointUnit * slots <= 95,
  );
}

export async function portfolioChoice(
  data,
  profile,
  {
    home,
    controller = accountStatus,
    assignment,
    execute = false,
    lifecycle = false,
  } = {},
) {
  const { model, policy, agent, sessionID } = data;
  const now = data.now ?? Date.now();
  if (
    identity(model) !== profile.from ||
    !sessionID ||
    data.pinned ||
    (model.variant != null && model.variant !== "default")
  )
    return;
  const assessment = evaluate(data);
  if (!assessment) return;
  const { entries, input, output, media, critical, summary } = assessment;
  const local = decide(data);
  const source = entries.find((r) => r.key === profile.from);
  if (source?.status !== "eligible" || !summary.benchmark) return;
  const candidates = [],
    external = [],
    grant = policy.delegation;
  const fundedHere =
    grant?.directory === profile.directory &&
    recent(grant.verifiedAt, now) &&
    Array.isArray(grant.routes);
  const bound = Math.ceil(input * 1.2);
  const request = { input, output, agent };
  const accounts = [];
  for (const row of entries) {
    if (row.status !== "eligible" || row.quality === null) continue;
    const m = row.model;
    const option = { id: row.key, quality: row.quality, usd: row.usd };
    if (m.providerID === model.providerID && row.id === local.selected) {
      candidates.push({ ...option, kind: "existing" });
      continue;
    }
    if (
      !profile.providers.includes(m.providerID) ||
      protectedTier(m) ||
      !fits(m, bound, output, media)
    )
      continue;
    if (nativeAccount(row)) {
      if (media.length !== 1) continue;
      if (profile.models?.[m.providerID]?.includes(m.id))
        accounts.push({ row, option });
      continue;
    }
    if (!fundedHere) continue;
    const routes = grant.routes.filter(
      (r) => r?.from === profile.from && r.to === row.key && r.agent === agent,
    );
    if (
      routes.length !== 1 ||
      !funded(routes[0], row, sessionID, now, input, output)
    )
      continue;
    candidates.push({ ...option, kind: "reserved", route: routes[0] });
  }
  const statuses = accounts.length
    ? await controller(profile, { action: "inspect", ...request })
    : {};
  for (const { row, option } of accounts) {
    const m = row.model,
      q = statuses?.[m.providerID];
    if (
      !fresh(q, Math.max(now, Date.now())) ||
      (lifecycle && !fitsLifecycle(q, m.providerID, request, critical)) ||
      (m.providerID === "openai" &&
        (!Array.isArray(q.models) || !q.models.includes(m.id)))
    )
      continue;
    external.push(m.providerID);
    candidates.push({
      ...option,
      kind: "subscription",
      usd: 0,
      provider: m.providerID,
      model: m.id,
    });
  }
  const pool = candidates.slice();
  while (pool.length) {
    const winner = rank(pool, critical);
    if (!winner) break;
    const delegated = winner.kind !== "existing";
    const ticket =
      lifecycle && assignment && winner.kind === "subscription"
        ? createHash("sha256")
            .update(JSON.stringify([sessionID, assignment, winner.id]))
            .digest("hex")
        : requestID();
    if (execute && delegated) {
      let ok = false;
      try {
        if (winner.kind === "subscription") {
          const reservation = await controller(profile, {
            ...request,
            action: "reserve",
            provider: winner.provider,
            model: winner.model,
            claim: ticket,
          });
          ok = reservation?.reserved === true && reservation.claim === ticket;
        } else if (winner.route.billing === "unmetered") ok = true;
        else
          ok =
            funded(
              winner.route,
              entries.find((r) => r.key === winner.id),
              sessionID,
              Date.now(),
              input,
              output,
            ) && claim(winner.route.reservationID, home);
      } catch {}
      if (!ok) {
        for (let i = pool.length - 1; i >= 0; i--)
          if (
            pool[i] === winner ||
            (winner.provider && pool[i].provider === winner.provider)
          )
            pool.splice(i, 1);
        continue;
      }
    }
    return {
      selected: winner.id,
      quality: winner.quality,
      usd: winner.usd,
      funding: winner.kind,
      ...(execute && lifecycle && winner.kind === "subscription"
        ? { subscriptionClaim: ticket }
        : {}),
      delegated,
      input,
      output,
      metric: summary.benchmark.metric,
      eligible: pool.length,
      accounts: [...new Set(external)],
      preview: !execute,
    };
  }
  return { selected: null, delegated: false, eligible: 0, preview: !execute };
}
