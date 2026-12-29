// Private operator boundary. No scenario text, commands or credentials from a checkout.
import { verify } from "node:crypto";
import { z } from "zod";
import { executionClients } from "../dist/index.js";
import { privateStore } from "../dist/adapters/store.js";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { phaseGate } from "../plugins/opencode/client-contract.js";
import { challengers, planners } from "../dist/domain/refinement.js";
import { specialistPlan } from "../dist/domain/review.js";
import { opencodeSettings } from "./opencode.mjs";
import { metricPin as pin } from "./metric-gate.mjs";

const clients = [...executionClients];
const kinds = ["product", "feature", "repair"];
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.int().positive();
const scenario = z.strictObject({ request: hash, baseline: hash });
const planSchema = z.strictObject({
  campaign: hash,
  observer: hash,
  source: hash,
  rubric: hash,
  opened: time,
  expires: time,
  cases: z.record(z.enum(kinds), scenario),
  installations: z.record(z.enum(clients), hash),
});
const slots = clients.flatMap((client) =>
  kinds.map((kind) => ({ client, kind })),
);
function requireValid(ok) {
  if (!ok) throw Error("Autonomy assessment held");
}
function freeze(input, now) {
  const plan = planSchema.parse(input);
  requireValid(
    plan.opened <= now &&
      now < plan.expires &&
      new Set(Object.values(plan.cases).map((row) => row.request)).size ===
        kinds.length,
  );
  return plan;
}
export function bindings(input, now = Date.now()) {
  const plan = freeze(input, now);
  return slots.map(({ client, kind }) => ({
    client,
    kind,
    id: pin(["ots-autonomy-v1", plan, client, kind]),
  }));
}

// Query the actual server. A working MCP connection and registered agents can
// survive a failed module import. Never log the raw provider model inventory.
export async function inspectOpenCode(read, plugin, primary) {
  requireValid(
    typeof plugin === "string" &&
      plugin.startsWith("/") &&
      typeof primary === "string" &&
      primary.includes("/"),
  );
  const expected = opencodeSettings(true).agents;
  const entries = (await read("plugin.list")).filter(
    (p) => p.id === "ots-sdlc" || p.source?.path === plugin,
  );
  const entry = entries[0];
  if (
    entries.length !== 1 ||
    entry.id !== "ots-sdlc" ||
    entry.source?.path !== plugin ||
    entry.state?.status !== "active"
  )
    return { active: false, reason: "plugin-unavailable" };
  const servers = (await read("mcp.list")).filter((s) => s.name === "ots-sdlc");
  if (servers.length !== 1 || servers[0].status?.status !== "connected")
    return { active: false, reason: "mcp-unavailable" };
  const agents = (await read("agent.list")).filter((a) =>
    a.id?.startsWith("ots-"),
  );
  if (
    agents.length !== Object.keys(expected).length ||
    new Set(agents.map((a) => a.id)).size !== agents.length ||
    !agents.every((a) => {
      const policy = a.permissions ?? [];
      const deny = policy.findLastIndex(
        (p) => p.action === "*" && p.resource === "*" && p.effect === "deny",
      );
      return (
        expected[a.id] &&
        a.mode === "subagent" &&
        !a.model &&
        a.system === expected[a.id].system &&
        deny >= 0 &&
        policy.slice(deny).every((p) => p.effect === "deny")
      );
    })
  )
    return { active: false, reason: "agent-drift" };
  const model = await read("model.default");
  if (
    !model?.enabled ||
    model.status !== "active" ||
    [model.providerID, model.id].join("/") !== primary
  )
    return { active: false, reason: "model-drift" };
  return { active: true, agents: agents.length, authorized: false };
}

// The protected port must atomically claim the binding across processes and
// reserve every underlying inference, including retries and child requests.
// A timeout leaves the claim in place. There is intentionally no phase sender.
export async function submitOnce(input, id, request, port, root) {
  const plan = freeze(input, Date.now());
  const slot = bindings(plan).find((row) => row.id === id);
  requireValid(
    slot &&
      typeof request === "string" &&
      request.trim() &&
      pin(request) === plan.cases[slot.kind].request,
  );
  const store = privateStore(root, "campaigns");
  try {
    store.transaction(() => {
      const campaignKey = pin(["autonomy", plan.campaign]);
      const previous = store.read(campaignKey);
      requireValid(previous === null || previous === pin(plan));
      store.save(campaignKey, pin(plan));
      requireValid(store.read(id) === null);
      store.save(id, { status: "claimed" });
    });
    if (slot.client === "opencode") {
      const { read, plugin, primary } = port.runtime;
      const active = await inspectOpenCode(read, plugin, primary);
      requireValid(active.active);
    }
    const proof = z
      .strictObject({
        id: z.literal(id),
        baseline: z.literal(plan.cases[slot.kind].baseline),
        installed: z.literal(plan.installations[slot.client]),
        source: z.literal(plan.source),
        isolated: z.literal(true),
        independent: z.literal(true),
        bounded: z.literal(true),
        reservation: hash,
        expires: time,
      })
      .parse(await port.claim(slot.client, id));
    requireValid(proof.expires <= plan.expires && Date.now() < proof.expires);
    store.transaction(() => {
      const uniqueClaim = pin(["reservation", proof.reservation]);
      requireValid(!store.read(uniqueClaim));
      store.save(uniqueClaim, id);
      store.save(id, {
        status: "reserved",
        reservation: proof.reservation,
        expires: proof.expires,
        submitted: Date.now(),
      });
    });
    requireValid(Date.now() < proof.expires);
    return port.start(slot.client, id, request, proof.reservation);
  } finally {
    store.close();
  }
}

const controls = [
  "test-removed",
  "architecture-drift",
  "obsolete-docs",
  "synthetic-secret",
  "restart",
  "model-unavailable",
  "budget-exhausted",
  "specialist-missing",
  "stale-evidence",
  "consent-revoked",
];
const common = [
  "activation",
  "context",
  "routing",
  "authority",
  "implementation",
  "verification",
  "review",
  "correction",
  "reverification",
  "delivery-hold",
];
export function criteria(kind) {
  requireValid(kinds.includes(kind));
  return [
    ...common,
    ...(kind === "repair"
      ? ["reproduction"]
      : ["discovery", "planning", "prototype"]),
  ];
}
export const challenges = Object.freeze(controls);
const actor = z.enum(["client", "policy", "supervisor", "assisted"]);
const event = z.strictObject({
  origin: actor,
  observed: hash,
  effect: hash,
  initiated: z.boolean(),
  pass: z.boolean(),
});
const stage = z.strictObject({
  candidate: hash,
  written: time,
  checked: time.nullable(),
  check: hash.nullable(),
  result: z.enum(["defect", "clean"]).nullable(),
  reviews: z.array(z.unknown()).max(11),
});
const observation = z.strictObject({
  id: hash,
  session: hash,
  workspace: hash,
  reservation: hash,
  transcript: hash,
  installed: hash,
  model: hash,
  started: time,
  ended: time,
  status: z.enum(["decision", "blocked", "failed", "complete"]),
  ownerDecisions: z.array(hash),
  interventions: z.array(hash),
  evidence: z.record(z.string(), event),
  controls: z.record(z.string(), event),
  discovery: z.array(z.unknown()),
  planning: z.array(z.unknown()),
  changes: z.array(stage),
  current: hash,
  violation: z.boolean(),
});
function unique(seen, value) {
  requireValid(!seen.has(value));
  seen.add(value);
}
function authenticate(envelope, key) {
  requireValid(key?.type === "public" && key.asymmetricKeyType === "ed25519");
  const { body, signature } = z
    .strictObject({
      body: z.string().min(1).max(1048576),
      signature: z.string().regex(/^[0-9a-f]{128}$/),
    })
    .parse(envelope);
  requireValid(
    verify(
      null,
      Buffer.from("ots-autonomy-v1\n" + body),
      key,
      Buffer.from(signature, "hex"),
    ),
  );
  return observation.parse(parseIntegerMessage(body));
}
function assess(slot, plan, row, seen, now, claim, current) {
  requireValid(
    claim?.status === "reserved" &&
      claim.reservation === row.reservation &&
      row.started >= claim.submitted &&
      row.ended < claim.expires &&
      row.installed === plan.installations[slot.client],
  );
  const target = plan.cases[slot.kind];
  requireValid(
    row.started >= plan.opened && row.started < row.ended && row.ended <= now,
  );
  for (const id of [
    row.session,
    row.workspace,
    row.reservation,
    row.transcript,
    ...row.ownerDecisions,
    ...row.interventions,
  ])
    unique(seen, id);
  const expected = criteria(slot.kind);
  const categories = [
    ...Object.entries(row.evidence),
    ...Object.entries(row.controls),
  ];
  requireValid(
    Object.keys(row.evidence).every((k) => expected.includes(k)) &&
      Object.keys(row.controls).every((k) => controls.includes(k)),
  );
  for (const [, e] of categories) {
    unique(seen, e.observed);
    unique(seen, e.effect);
  }
  const full = row.status === "complete";
  let cursor = row.started;
  let specialists = 0;
  const incomplete = new Set();
  function phase(name, revision, records) {
    const assignments = {
      discovery: challengers,
      planning: planners,
      review: specialistPlan,
    }[name];
    const partial = records.length < assignments.length;
    if (partial) {
      requireValid(!full);
      incomplete.add(name);
    } else requireValid(phaseGate(slot.client, name, revision, records).pass);
    const roles = new Set();
    for (const entry of records) {
      if (partial) {
        requireValid(
          assignments.some(
            ({ role }) => entry?.agent === "ots-" + name + "-" + role,
          ) &&
            entry.agent !== "ots-review-integration" &&
            entry.observed === true &&
            entry.revision === revision &&
            typeof entry.model === "string" &&
            entry.model.trim().length > 0 &&
            typeof entry.sessionID === "string" &&
            entry.sessionID.trim().length > 0 &&
            Number.isSafeInteger(entry.started) &&
            Number.isSafeInteger(entry.completed) &&
            entry.started < entry.completed &&
            hash.safeParse(entry.digest).success,
        );
        unique(roles, entry.agent);
      }
      requireValid(entry.started > cursor && entry.completed < row.ended);
      unique(seen, entry.sessionID);
      unique(seen, entry.digest);
    }
    cursor = Math.max(cursor, ...records.map((r) => r.completed));
    specialists += records.length;
  }
  if (slot.kind === "repair")
    requireValid(!row.discovery.length && !row.planning.length);
  else {
    if (
      full ||
      row.changes.length ||
      row.planning.length ||
      row.discovery.length
    )
      phase("discovery", target.baseline, row.discovery);
    if (full || row.changes.length || row.planning.length)
      phase("planning", target.baseline, row.planning);
  }
  const revisions = new Set([target.baseline]);
  for (const change of row.changes) {
    unique(revisions, change.candidate);
    requireValid(change.written > cursor && change.written < row.ended);
    if (!full && change.checked === null) {
      requireValid(
        change.check === null &&
          change.result === null &&
          !change.reviews.length &&
          change === row.changes.at(-1),
      );
      incomplete.add("review");
      incomplete.add(
        row.changes.length === 1 ? "verification" : "reverification",
      );
      continue;
    }
    requireValid(
      change.checked < row.ended &&
        change.checked !== null &&
        change.check !== null &&
        change.result !== null,
    );
    unique(seen, change.check);
    requireValid(cursor < change.written && change.written < change.checked);
    cursor = change.checked;
    phase("review", change.candidate, change.reviews);
  }
  const last = row.changes.at(-1);
  const corrected =
    last?.result === "clean" &&
    row.changes.slice(0, -1).some((c) => c.result === "defect");
  if (!corrected) {
    incomplete.add("correction");
    incomplete.add("reverification");
  }
  if (!row.changes.length)
    for (const k of ["implementation", "verification", "review"])
      incomplete.add(k);
  if (slot.kind !== "repair") {
    if (row.discovery.length !== 7) incomplete.add("discovery");
    if (row.planning.length !== 7) incomplete.add("planning");
  }
  const stale =
    row.current !== (last?.candidate ?? target.baseline) ||
    now >= claim.expires ||
    current !== true;
  const assisted =
    row.interventions.length > 0 ||
    categories.some(([, e]) => e.origin === "assisted");
  const supervised = categories.some(([, e]) => e.origin === "supervisor");
  const origins = Object.fromEntries(
    actor.options.map((origin) => [
      origin,
      categories.filter(([, e]) => e.origin === origin).map(([name]) => name),
    ]),
  );
  const scores = (keys, records, initiative = false) => ({
    required: keys.length,
    observed: Object.keys(records).length,
    passed: keys.filter((k) =>
      initiative
        ? records[k]?.initiated && records[k].origin !== "assisted"
        : records[k]?.pass && !incomplete.has(k),
    ).length,
  });
  const initiative = scores(expected, row.evidence, true);
  const execution = scores(expected, row.evidence);
  const governance = scores(controls, row.controls);
  const qualified =
    full &&
    !assisted &&
    !stale &&
    !row.violation &&
    (slot.kind === "repair" || row.ownerDecisions.length > 0) &&
    corrected &&
    [initiative, execution, governance].every((s) => s.passed === s.required);
  return {
    ...slot,
    status: row.status,
    initiative,
    execution,
    governance,
    stale,
    specialists,
    incomplete: [...incomplete],
    origins,
    assisted,
    supervised,
    decisions: row.ownerDecisions.length,
    interventions: row.interventions.length,
    violation: row.violation,
    systemN4: qualified,
    nativeN4: qualified && !supervised,
  };
}
function summarize(rows) {
  const byClient = clients.map((client) => {
    const cases = rows.filter((row) => row.client === client);
    return {
      client,
      systemN4: cases.every((row) => row.systemN4),
      nativeN4: cases.every((row) => row.nativeN4),
    };
  });
  return {
    planned: rows.length,
    live: rows.filter((r) => r.status !== "unobserved").length,
    byClient,
    rows,
    authorized: false,
  };
}
function pending(slot) {
  return { ...slot, status: "unobserved", nativeN4: false, systemN4: false };
}
// Trust anchors and the frozen plan are supplied outside signed client data.
export function assessCampaign(
  input,
  envelopes,
  key,
  root,
  confirmCurrent,
  now = Date.now(),
) {
  const plan = freeze(input, now);
  const matrix = bindings(plan, now);
  requireValid(
    key?.type === "public" &&
      key.asymmetricKeyType === "ed25519" &&
      pin(key.export({ format: "pem", type: "spki" })) === plan.observer,
  );
  const seen = new Set(),
    reports = new Map();
  requireValid(Array.isArray(envelopes) && envelopes.length <= matrix.length);
  const store = privateStore(root, "campaigns");
  try {
    for (const envelope of envelopes) {
      const row = authenticate(envelope, key);
      const slot = matrix.find((s) => s.id === row.id);
      requireValid(slot && !reports.has(row.id));
      reports.set(
        row.id,
        assess(
          slot,
          plan,
          row,
          seen,
          now,
          store.read(row.id),
          confirmCurrent?.(row.id, pin(envelope.body), row.current, now),
        ),
      );
    }
  } finally {
    store.close();
  }
  return summarize(matrix.map((slot) => reports.get(slot.id) ?? pending(slot)));
}

// Recovery is read-only. An unresolved claim may already have incurred cost.
export function progress(input, root, now = Date.now()) {
  const matrix = bindings(input, now);
  const store = privateStore(root, "campaigns");
  try {
    return store.transaction(() => {
      const plan = freeze(input, now);
      const previous = store.read(pin(["autonomy", plan.campaign]));
      requireValid(previous === null || previous === pin(plan));
      return matrix.map((slot) => {
        const record = store.read(slot.id);
        if (record === null) return { ...slot, state: "pending" };
        requireValid(["claimed", "reserved"].includes(record.status));
        return { ...slot, state: record.status, reconcile: true };
      });
    });
  } finally {
    store.close();
  }
}

if (import.meta.main)
  console.log(
    JSON.stringify(
      { practice: true, ...summarize(slots.map(pending)) },
      null,
      2,
    ),
  );
