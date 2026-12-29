// Operator-side only. The editor has no access to the authority key or store.
import { verify, randomBytes } from "node:crypto";
import { startClientTransport } from "./client-transport.mjs";
import { z } from "zod";
import { executionClients } from "../dist/index.js";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { privateStore } from "../dist/adapters/store.js";
import { bindings, inspectOpenCode, submitOnce } from "./autonomy.mjs";
import { metricPin as pin } from "./metric-gate.mjs";

const hex = z.string().regex(/^[0-9a-f]{64}$/);
const positive = z.int().positive();
const amount = z.int().nonnegative();
const host = z.enum([...executionClients]);
const policy = z.strictObject({
  budget: hex,
  ceiling: amount.max(50000000),
  confirmed: hex,
  expires: positive,
  observer: hex,
  accounts: z.array(hex).nonempty(),
  sandbox: hex,
  controller: hex,
});
const bound = z.strictObject({
  client: host,
  binding: hex,
  policy: hex,
  call: hex,
  checked: positive,
  expires: positive,
});
const quote = bound.extend({
  account: hex,
  model: hex,
  request: hex,
  window: hex,
  reset: positive,
  units: positive,
  allowance: amount,
  consumed: amount,
  otherReservations: amount,
  microUSDPerUnit: positive,
  balance: amount,
});
const activation = bound.extend({
  challenge: hex,
  isolated: z.literal(true),
  independent: z.literal(true),
  bounded: z.literal(true),
  installation: hex,
  source: hex,
  baseline: hex,
  sandbox: hex,
  controller: hex,
  transport: z.enum(["native-ledger", "operator-ledger"]),
});
function check(condition) {
  if (condition !== true) throw Error("Independent operator held");
}
function validate(key, expected, envelope, kind, schema) {
  check(
    key?.type === "public" &&
      key.asymmetricKeyType === "ed25519" &&
      pin(key.export({ type: "spki", format: "pem" })) === expected,
  );
  const { body, signature } = z
    .strictObject({
      body: z.string().max(8192),
      signature: z.string().regex(/^[a-f0-9]{128}$/),
    })
    .parse(envelope);
  check(
    verify(
      null,
      Buffer.from("ots-operator-v1/" + kind + "\n" + body),
      key,
      Buffer.from(signature, "hex"),
    ),
  );
  return schema.parse(parseIntegerMessage(body));
}
function valid(row, p, now) {
  check(
    row.policy === pin(p) &&
      row.checked <= now &&
      now - row.checked <= 45000 &&
      now < row.expires &&
      row.expires <= p.expires,
  );
}
function exclusive(root, run) {
  const store = privateStore(root, "campaigns");
  try {
    return store.transaction(() => run(store));
  } finally {
    store.close();
  }
}

// The protected transport invokes this for each uncached request, including
// children and retries. The provider unit is indivisible and priced upwards.
// A native controller with its own authoritative ledger must not double-debit.
export function reserveInference(root, input, key, envelope, expected) {
  const p = policy.parse(input);
  const q = validate(key, p.observer, envelope, "quote", quote);
  check(
    q.call === expected.call &&
      q.binding === expected.binding &&
      q.client === expected.client &&
      q.request === expected.request &&
      (expected.units === undefined || q.units === expected.units) &&
      q.model === expected.model &&
      q.account === expected.account &&
      p.accounts.includes(q.account),
  );
  return exclusive(root, (store) => {
    const now = Date.now();
    valid(q, p, now);
    check(q.reset > now && q.expires <= q.reset);
    const callKey = pin(["inference", q.call]);
    const accountKey = pin(["allowance", q.account, q.window]);
    const budgetKey = pin(["cash", p.budget]);
    const balanceKey = pin(["balance", q.account]);
    const balanceHeld = store.read(balanceKey);
    check(store.read(callKey) === null);
    const prior = store.read(budgetKey);
    if (prior !== null) check(prior.policy === pin(p));
    const held = prior === null ? 0 : amount.parse(prior.held);
    const window = store.read(accountKey);
    if (window !== null)
      check(window.reset === q.reset && window.allowance === q.allowance);
    const assigned = window === null ? 0 : amount.parse(window.assigned);
    const remaining = Math.max(
      0,
      q.allowance - q.consumed - q.otherReservations - assigned,
    );
    const included = Math.min(remaining, q.units);
    const paid = amount.parse((q.units - included) * q.microUSDPerUnit);
    const total = amount.parse(held + paid);
    const accountTotal = amount.parse(
      (balanceHeld === null ? 0 : amount.parse(balanceHeld)) + paid,
    );
    check(total <= p.ceiling && (paid === 0 || accountTotal <= q.balance));
    const record = {
      call: q.call,
      at: now,
      deadline: q.expires,
      authority: pin(envelope.body),
      budget: p.budget,
      account: q.account,
      binding: q.binding,
      model: q.model,
      request: q.request,
      window: q.window,
      reset: q.reset,
      units: q.units,
      included,
      paid,
    };
    store.save(callKey, record);
    store.save(balanceKey, accountTotal);
    store.save(accountKey, {
      assigned: amount.parse(assigned + included),
      reset: q.reset,
      allowance: q.allowance,
    });
    store.save(budgetKey, { policy: pin(p), held: total });
    return record;
  });
}

// Integrate with submitOnce. Both probes are observations by the independent
// launcher. Its final consume must be atomic with the protected native send.
export function runObserved({
  plan,
  id,
  request,
  key,
  root,
  budget,
  launcher,
}) {
  const p = policy.parse(budget);
  const slot = bindings(plan).find((s) => s.id === id);
  check(Boolean(slot) && plan.observer === p.observer);
  const runtime = launcher.runtime;
  let grant;
  const measure = async () => {
    const challenge = randomBytes(32).toString("hex");
    const row = validate(
      key,
      p.observer,
      await launcher.inspect(id, challenge),
      "activation",
      activation,
    );
    valid(row, p, Date.now());
    check(
      row.challenge === challenge &&
        row.controller === p.controller &&
        row.sandbox === p.sandbox &&
        row.client === slot.client &&
        row.binding === id &&
        row.baseline === plan.cases[slot.kind].baseline &&
        row.installation === plan.installations[slot.client] &&
        row.source === plan.source &&
        row.expires <= plan.expires,
    );
    return row;
  };
  return submitOnce(
    plan,
    id,
    request,
    {
      runtime,
      async claim() {
        grant = await measure();
        return {
          id,
          baseline: grant.baseline,
          installed: grant.installation,
          source: grant.source,
          isolated: grant.isolated,
          independent: grant.independent,
          bounded: grant.bounded,
          reservation: grant.call,
          expires: grant.expires,
        };
      },
      async start(client, binding, text, reservation) {
        if (client === "opencode")
          check(
            (
              await inspectOpenCode(
                runtime.read,
                runtime.plugin,
                runtime.primary,
              )
            ).active,
          );
        const live = await measure();
        check(
          pin(live) ===
            pin({
              ...grant,
              challenge: live.challenge,
              checked: live.checked,
            }) &&
            reservation === live.call &&
            Date.now() < live.expires,
        );
        const debit =
          live.transport === "operator-ledger"
            ? (envelope, expected) => {
                check(Date.now() < live.expires);
                return reserveInference(root, p, key, envelope, {
                  ...expected,
                  client,
                  binding,
                });
              }
            : undefined;
        const session = { client, binding, text, grant: live, debit };
        return launcher.metered
          ? launchMetered(launcher.metered, p, session)
          : launcher.consume(session);
      },
    },
    root,
  );
}

// Optional financial boundary for isolated clients. The editor only receives
// an ephemeral loopback credential. The trusted launcher retains all other
// capabilities, including the live OS containment and revocation checks.
async function launchMetered(port, p, session) {
  const { client, binding, grant: live, debit, text } = session;
  const gemini = client === "antigravity";
  check(gemini || client === "codex" || client === "claude");
  check(live.transport === (gemini ? "operator-ledger" : "native-ledger"));
  const config = await port.resolve(client, binding, live.call);
  check(
    p.accounts.includes(config.account) &&
      config.controller === live.controller &&
      config.sandbox === live.sandbox,
  );
  if (gemini) check(p.ceiling === 0);
  else
    check(
      config.grant.budget === p.budget &&
        config.grant.limit === p.ceiling &&
        config.grant.expires <= p.expires,
    );
  const current = () => port.current(client, binding, live.call) === true;
  const included = async (expected) => {
    const measured = { ...expected, account: config.account };
    const envelope = await port.quote({ ...measured });
    check(current());
    return debit(envelope, measured);
  };
  const transport = await startClientTransport({
    client,
    binding,
    grant: gemini ? p : config.grant,
    model: config.model,
    authorization: config.authorization,
    limit: config.limit,
    maxCalls: config.maxCalls,
    expires: live.expires,
    current,
    included,
    record: (event) => port.record(event),
  });
  try {
    // A working editor process does not prove that its inner tools can
    // operate inside the outer sandbox. Probe before releasing the token.
    const challenge = randomBytes(32).toString("hex");
    const observed = await port.probe({
      client,
      binding,
      call: live.call,
      port: transport.port,
      challenge,
    });
    check(
      observed?.read === pin(challenge) &&
        observed.outsideDenied === true &&
        observed.otherPortDenied === true &&
        observed.sandbox === live.sandbox,
    );
    check(current() && Date.now() < live.expires);
    return await port.isolated({
      client,
      binding,
      text,
      call: live.call,
      port: transport.port,
      token: transport.token,
    });
  } finally {
    transport.close();
  }
}
