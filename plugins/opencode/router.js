import { verifiedModel } from "./free.js";
import {
  supported,
  valid,
  recent,
  fits,
  preservesCapacity,
  evaluate,
  rank,
} from "./catalog.js";
export { supported };
function localPair(policy, original, target, now) {
  const grant = policy?.unmetered?.[original.providerID];
  if (
    !recent(grant?.verifiedAt, now) ||
    !Array.isArray(grant.models) ||
    typeof grant.endpoint !== "string" ||
    !/^http:\/\/127\.0\.0\.1:[0-9]{1,5}(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(
      grant.endpoint,
    )
  )
    return false;
  return [original, target].every(
    (m) =>
      grant.models.includes(m.id) &&
      m.modelID === m.id &&
      m.package === "@opencode/ai/providers/openai-compatible" &&
      m.settings?.baseURL === grant.endpoint,
  );
}
// Same-provider selection only. This does not start or authorize an inference.
function teeRate(m, profile, now) {
  const expected = profile?.rates?.[m.id];
  const price = m.cost?.[0];
  return (
    m.providerID === "openrouter" &&
    m.id.endsWith(":tee") &&
    m.modelID === m.id &&
    m.package === "@opencode/ai/providers/openrouter" &&
    m.settings?.baseURL === "https://openrouter.ai/api/v1" &&
    recent(profile?.verifiedAt, now) &&
    Array.isArray(expected) &&
    expected.length === 2 &&
    m.cost?.length === 1 &&
    !price?.tier &&
    price?.input > 0 &&
    price?.output > 0 &&
    price.input === expected[0] &&
    price.output === expected[1]
  );
}
// A private session profile takes precedence over the specialist profile.
export function decide({
  agent,
  model,
  models,
  policy,
  sessionID,
  pinned = false,
  now = Date.now(),
}) {
  const keep = (reason) => ({
    reason,
    change: false,
    selected: null,
    blocked: reason !== "pinned",
  });
  if (
    !supported(agent) ||
    !valid(model?.id) ||
    !valid(model.providerID) ||
    model.providerID.includes("/")
  )
    return keep("unsupported");
  if (pinned || (model.variant != null && model.variant !== "default"))
    return keep("pinned");
  const assessment = evaluate({ agent, models, policy, sessionID, model, now });
  if (!assessment) return keep("invalid-profile");
  const {
    input,
    output,
    critical,
    qualityMargin,
    media,
    entries,
    summary: catalog,
  } = assessment;
  const provider = entries.filter(
    (r) => r.model.providerID === model.providerID,
  );
  const original = provider.find((r) => r.id === model.id)?.model;
  if (!original || provider.some((r) => r.status === "duplicate"))
    return { ...keep("unavailable"), catalog };
  const tee = model.providerID === "openrouter" && model.id.endsWith(":tee");
  const profile = policy?.teeRouting;
  const grant = policy?.freeRouting;
  const free = verifiedModel(grant, original, now);

  const rows = provider
    .filter(
      ({ model: m, status }) =>
        status === "eligible" &&
        (!tee || m.id.endsWith(":tee")) &&
        (model.providerID !== "openrouter" ||
          model.id.endsWith(":free") === m.id.endsWith(":free")) &&
        (!free ||
          (verifiedModel(grant, m, now) &&
            fits(m, grant.input, grant.output, media))),
    )
    .map(({ id, quality, publicModel, usd }) => ({
      id,
      quality,
      publicModel,
      usd,
    }));
  // A stronger model with no grant must not hide an executable candidate.
  function permission(target) {
    if (target.id === model.id) return "current-best";
    if (
      free &&
      !media.includes("image") &&
      input <= grant.input &&
      output <= grant.output &&
      verifiedModel(grant, target, now)
    )
      return "free-text";
    if (tee) {
      if (
        media.includes("image") ||
        !teeRate(original, profile, now) ||
        !teeRate(target, profile, now) ||
        profile.source !== original.id ||
        original.cost[0].input < target.cost[0].input ||
        original.cost[0].output < target.cost[0].output ||
        !preservesCapacity(target, original, input, output)
      )
        return "advisory";
      return "tee-selection";
    }
    if (!localPair(policy, original, target, now)) return "advisory";
    return preservesCapacity(target, original, input, output)
      ? "qualified"
      : "capacity";
  }
  const permissions = new Map(
    provider
      .filter((r) => r.status === "eligible")
      .map(({ id, model: m }) => [id, permission(m)]),
  );
  const executable = rows.filter(
    (r) =>
      r.quality !== null &&
      !["advisory", "capacity"].includes(permissions.get(r.id)),
  );
  const advice = rank(rows, critical);
  const winner = rank(executable, critical);
  const top = winner ?? advice;

  const report = {
    catalog,
    agent,
    provider: model.providerID,
    current: model.id,
    input,
    output,
    qualityMargin,
    recommended: advice?.id ?? null,
    selected: winner?.id ?? null,
    blocked: !winner,
    executable: executable.length,
    compared: rows.length,
    candidates: rows
      .sort(
        (a, b) =>
          Number(b === top) - Number(a === top) ||
          Number(b === advice) - Number(a === advice) ||
          Number(b.id === model.id) - Number(a.id === model.id) ||
          (b.quality ?? -1) - (a.quality ?? -1) ||
          (a.usd ?? Infinity) - (b.usd ?? Infinity) ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 12),
  };
  if (!advice)
    return { ...report, reason: "insufficient-evidence", change: false };
  if (!winner || winner.id === model.id)
    return { ...report, reason: permissions.get(advice.id), change: false };
  return { ...report, reason: permissions.get(winner.id), change: true };
}
