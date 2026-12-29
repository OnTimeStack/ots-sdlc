// Portable coverage check only. The independent observer owns authentication.
const clients = ["opencode", "codex", "claude", "antigravity", "grok"];
const advisors = [
  "product",
  "technology",
  "engineering",
  "ux",
  "design-system",
  "accessibility",
  "i18n",
];
const reviewers = [
  "architecture",
  "documentation",
  "agent-guidance",
  "security",
  "qa",
  "platform",
  "ux",
  "design-system",
  "accessibility",
  "i18n",
  "integration",
];
const fields = [
  "agent",
  "sessionID",
  "model",
  "revision",
  "started",
  "completed",
  "observed",
  "digest",
];
const hex = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const identifier = (value) =>
  typeof value === "string" && /^[^\s\x00-\x1f\x7f]+$/.test(value);
const blocked = (reason) => ({ pass: false, authorized: false, reason });

export function phaseGate(client, phase, revision, records) {
  return checkPhase(client, phase, revision, records, false);
}

export function integrationGate(client, revision, records) {
  return checkPhase(client, "review", revision, records, true);
}

function checkPhase(client, phase, revision, records, beforeIntegration) {
  if (
    !clients.includes(client) ||
    !["discovery", "planning", "review"].includes(phase) ||
    !hex(revision)
  )
    return blocked("Invalid client, phase or revision");

  const roles = beforeIntegration
    ? reviewers.slice(0, -1)
    : phase === "review" ? reviewers : advisors;
  if (!Array.isArray(records) || records.length !== roles.length)
    return blocked("Unexpected specialist count");

  const pending = new Set(roles.map((role) => "ots-" + phase + "-" + role));
  const sessions = new Set();
  const responses = new Set();
  let latest = 0;
  let integrationStart;
  for (const record of records) {
    if (
      !record ||
      typeof record !== "object" ||
      Array.isArray(record) ||
      Object.keys(record).length !== fields.length ||
      !fields.every((field) => Object.hasOwn(record, field)) ||
      record.observed !== true ||
      record.revision !== revision ||
      !identifier(record.sessionID) ||
      !identifier(record.model) ||
      !hex(record.digest) ||
      !Number.isSafeInteger(record.started) ||
      !Number.isSafeInteger(record.completed) ||
      record.started < 0 ||
      record.completed <= record.started
    )
      return blocked("Invalid specialist observation");
    if (
      !pending.delete(record.agent) ||
      sessions.has(record.sessionID) ||
      responses.has(record.digest)
    )
      return blocked("Unexpected role or reused evidence");
    sessions.add(record.sessionID);
    responses.add(record.digest);
    if (record.agent === "ots-review-integration")
      integrationStart = record.started;
    else latest = Math.max(latest, record.completed);
  }
  if (pending.size || (!beforeIntegration && phase === "review" && !(integrationStart > latest)))
    return blocked("Integration must follow all specialist completions");
  return { pass: true, authorized: false };
}
