import { selectBoard } from "./benchmarks.js";
// Only public metadata goes into the decision report.
const specialist =
  /^ots-(?:(?:discovery|planning)-(?:product|technology|engineering|ux|design-system|accessibility|i18n)|review-(?:architecture|documentation|agent-guidance|security|qa|platform|ux|design-system|accessibility|i18n|integration))$/;
export const supported = (id) => typeof id === "string" && specialist.test(id);
export const valid = (id) =>
  typeof id === "string" && /^[~a-zA-Z0-9][~a-zA-Z0-9_.:/-]{0,159}$/.test(id);
const tokens = (n) => Number.isSafeInteger(n) && n > 0 && n <= 10000000;
const price = (n) => Number.isFinite(n) && n >= 0;
export function recent(stamp, now) {
  if (typeof stamp !== "string" || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(stamp))
    return false;
  const age = now - Date.parse(stamp);
  return age >= 0 && age <= 30 * 86400000;
}
export function fits(m, input, output, media) {
  const c = m.capabilities,
    l = m.limit;
  return (
    m.enabled === true &&
    m.status === "active" &&
    (!m.type || m.type === "chat") &&
    c?.tools === true &&
    Array.isArray(c.input) &&
    media.every((k) => c.input.includes(k)) &&
    Array.isArray(c.output) &&
    c.output.includes("text") &&
    Number.isSafeInteger(l?.context) &&
    l.context >= input + output &&
    Number.isSafeInteger(l.output) &&
    l.output >= output &&
    (l.input === undefined ||
      (Number.isSafeInteger(l.input) && l.input >= input))
  );
}
export function preservesCapacity(target, original, input, output) {
  return (
    Array.isArray(original.capabilities.input) &&
    fits(target, input, output, original.capabilities.input) &&
    target.limit.context >= original.limit.context &&
    target.limit.output >= original.limit.output &&
    (target.limit.input ?? target.limit.context) >=
      (original.limit.input ?? original.limit.context)
  );
}

// OpenCode reports USD per million tokens. Use a full-context upper estimate
// at tier boundaries. Do not infer a cash discount from a missing or zero rate.
function prices(m, input, output) {
  const cost = m.cost;
  if (
    Array.isArray(cost) &&
    !cost.length &&
    ["openai", "claude-agent"].includes(m.providerID)
  )
    return { pricing: "account", usd: null };
  const unknown = { pricing: "unknown", usd: null };
  if (!Array.isArray(cost) || !cost.length) return unknown;
  const rates = [];
  for (const rate of cost) {
    const threshold = rate?.tier?.size;
    if (
      !price(rate?.input) ||
      !price(rate.output) ||
      (rate.tier != null &&
        (rate.tier.type !== "context" || !tokens(threshold)))
    )
      return unknown;
    rates.push({
      threshold: threshold ?? 0,
      input: rate.input,
      output: rate.output,
      read: price(rate.cache?.read) ? rate.cache.read : null,
      write: price(rate.cache?.write) ? rate.cache.write : null,
    });
  }
  if (
    !rates.some((r) => !r.threshold) ||
    new Set(rates.map((r) => r.threshold)).size !== rates.length
  )
    return unknown;
  const active = rates.filter((r) => r.threshold <= input + output);
  const usd = Math.max(
    ...active.map((r) => (r.input * input + r.output * output) / 1000000),
  );
  if (!Number.isFinite(usd)) return unknown;
  return {
    pricing: !usd ? "zero-list" : rates.length > 1 ? "tiered" : "token",
    usd: usd || null,
    rates,
  };
}
export function rank(rows, critical) {
  const qualified = rows.filter(
    (r) => Number.isFinite(r.quality) && r.quality >= 0 && r.quality <= 100,
  );
  const best = Math.max(...qualified.map((r) => r.quality));
  const peers = qualified.filter((r) => best - r.quality <= (critical ? 0 : 2));
  const compareCost = peers.every((r) => r.usd !== null);
  return peers.sort(
    (a, b) =>
      (compareCost && a.usd - b.usd) ||
      b.quality - a.quality ||
      a.id.localeCompare(b.id),
  )[0];
}
function eligibility(m, input, output, media) {
  if (!m.enabled || m.status !== "active") return "inactive";
  if (!m.capabilities?.tools) return "no-tools";
  if (m.limit?.output === 0 || m.limit?.output == null) return "unknown-output";
  return fits(m, input, output, media) ? "eligible" : "incompatible";
}
export const identity = (m) => m.providerID + "/" + m.id;
// Model objects are internal. Return only the explicit public projection to tools.
export function publicEntry({
  key,
  status,
  quality,
  publicModel,
  pricing,
  usd,
  rates,
}) {
  return { key, status, quality, publicModel, pricing, usd, rates };
}
export function evaluate({
  agent,
  models,
  policy,
  sessionID,
  now = Date.now(),
}) {
  if (!supported(agent) || !Array.isArray(models)) return;
  if (policy?.version !== 1) policy = undefined;
  const base = policy?.agents?.[agent];
  const override = sessionID
    ? policy?.sessions?.[sessionID]?.[agent]
    : undefined;
  const task = { ...base, ...override };

  const critical =
    /-(security|architecture|integration|platform)$/.test(agent) ||
    base?.critical === true ||
    override?.critical === true;
  const input = task.input ?? (critical ? 32000 : 16000);
  const output = task.output ?? (critical ? 8000 : 4000);
  if (!tokens(input) || !tokens(output)) return;
  const qualityMargin = critical ? 0 : 2;
  const media = [
    "text",
    ...(base?.vision || override?.vision ? ["image"] : []),
  ];
  const board = selectBoard(policy?.benchmarks, agent, task, now);
  const { scores, ...metadata } = board ?? {};
  const seen = new Set(),
    duplicates = new Set();
  const entries = [];
  for (const raw of models) {
    if (
      !valid(raw?.providerID) ||
      raw.providerID.includes("/") ||
      !valid(raw.id)
    )
      continue;
    const key = identity(raw);
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
    const proof = policy?.limits?.[key];
    const m =
      raw.limit?.output === 0 &&
      recent(proof?.verifiedAt, now) &&
      tokens(proof.output)
        ? { ...raw, limit: { ...raw.limit, output: proof.output } }
        : raw;
    const evidence = raw.modelID === raw.id ? scores?.get(key) : undefined;
    entries.push({
      model: m,
      id: m.id,
      key,
      status: eligibility(m, input, output, media),
      quality: evidence?.value ?? null,
      publicModel: evidence?.model ?? null,
      ...prices(m, input, output),
    });
  }
  const providers = Object.create(null);
  const eligible = [];
  for (const row of entries) {
    if (duplicates.has(row.key)) row.status = "duplicate";
    const p = (providers[row.model.providerID] ??= {
      total: 0,
      eligible: 0,
      measured: 0,
      pricing: {},
    });
    p.total++;
    p.pricing[row.pricing] = (p.pricing[row.pricing] ?? 0) + 1;
    if (row.quality !== null) p.measured++;
    if (row.status === "eligible") {
      p.eligible++;
      eligible.push({ id: row.key, quality: row.quality, usd: row.usd });
    }
  }
  const summary = {
    benchmark: board ? metadata : null,
    total: models.length,
    invalid: models.length - entries.length,
    providers,
    eligible: eligible.length,
    preferredByScoreAndCost: rank(eligible, critical)?.id ?? null,
  };
  return { entries, summary, input, output, critical, qualityMargin, media };
}
