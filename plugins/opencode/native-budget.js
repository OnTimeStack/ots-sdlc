// Only the trusted host supplies tickets and grants. A reservation is final
// even when the transport fails or the process exits.
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

const api = "https://openrouter.ai/api/v1";
const endpoint = api + "/chat/completions";
const digest = (text) => createHash("sha256").update(text).digest("hex");
const identifier = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const money = (n) => Number.isFinite(n) && n >= 0;

function requireValid(condition) {
  if (!condition) throw Error("Native reservation unavailable");
}

async function metadata(path, authorization, signal) {
  // Retry only a timed out read. Inference, authorization failures and
  // reservations never enter this retry path.
  signal.throwIfAborted();
  try {
    return await readMetadata(path, authorization, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error?.name !== "TimeoutError") throw error;
    return readMetadata(path, authorization, signal);
  }
}

async function readMetadata(path, authorization, signal) {
  const response = await fetch(api + path, {
    headers: authorization ? { authorization } : {},
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  const date = Date.parse(response.headers.get("date"));
  const age = Number(response.headers.get("age"));
  requireValid(
    response.ok &&
      !response.redirected &&
      Math.abs(Date.now() - date) <= 300000 &&
      age >= 0 &&
      age <= 300,
  );
  return (await response.json()).data;
}

// Catalog prices are USD/token. Use integer pico-USD, rounding the final
// reservation up to a whole micro-USD. Reject unknown or tiered fees.
function rate(value) {
  requireValid(typeof value === "string" || value === 0);
  const match = /^(\d{1,4})(?:\.(\d{1,12}))?$/.exec(String(value));
  requireValid(match);
  return BigInt(match[1] + (match[2] ?? "").padEnd(12, "0"));
}
function tariff(models, model, prior) {
  const rows = models.filter((m) => m.id === model);
  requireValid(rows.length === 1);
  const { pricing, context_length } = rows[0];
  const input = rate(pricing.prompt),
    completion = rate(pricing.completion);
  requireValid(input > 0n && completion > 0n && positive(context_length));
  for (const [key, value] of Object.entries(pricing)) {
    if (["prompt", "completion", "image", "audio", "web_search"].includes(key))
      continue;
    if (key === "input_cache_read") requireValid(rate(value) <= input);
    else requireValid(rate(value) === 0n);
  }
  const cap = (key, cost) => {
    const previous = prior?.[key];
    requireValid(previous == null || money(previous));
    return Math.min(previous ?? Infinity, Number(cost) / 1e6);
  };
  return {
    input,
    completion,
    context_length,
    provider: {
      data_collection: "deny",
      allow_fallbacks: false,
      require_parameters: true,
      max_price: {
        prompt: cap("prompt", input),
        completion: cap("completion", completion),
        request: 0,
        image: 0,
      },
    },
  };
}

function quote(models, { model, system, text, output, direct }, prior) {
  const { input, completion, context_length, provider } = tariff(
    models,
    model,
    prior,
  );
  const body = JSON.stringify({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: text },
    ],
    max_tokens: output,
    stream: true,
    stream_options: { include_usage: true },
    reasoning: {
      effort: direct === true || model.startsWith("tencent/") ? "none" : "low",
    },
    provider,
  });
  // Include all wire bytes plus a fixed allowance for chat formatting.
  const tokens = Buffer.byteLength(body) + 1024;
  requireValid(tokens + output <= context_length);
  const cost = input * BigInt(tokens) + completion * BigInt(output);
  return { body, amount: Number((cost + 999999n) / 1000000n) };
}

function available(key, credits) {
  requireValid(
    key.is_free_tier === false &&
      !key.disabled &&
      (key.expires_at === null || Date.parse(key.expires_at) > Date.now()) &&
      money(key.usage) &&
      [null, "daily", "weekly", "monthly"].includes(key.limit_reset) &&
      money(credits.total_credits) &&
      money(credits.total_usage),
  );
  let balance = credits.total_credits - credits.total_usage;
  if (key.limit !== null || key.limit_remaining !== null) {
    requireValid(
      money(key.limit) &&
        money(key.limit_remaining) &&
        key.limit_remaining <= key.limit,
    );
    balance = Math.min(balance, key.limit_remaining);
  }
  if (key.effective_budget !== null) {
    const remaining = key.effective_budget.remaining_usd;
    requireValid(money(remaining));
    balance = Math.min(balance, remaining);
  }
  return Math.floor(balance * 1e6);
}

function privatePath(path, directory) {
  const info = lstatSync(path);
  requireValid(
    info.uid === process.getuid() &&
      !(info.mode & 0o077) &&
      realpathSync(path) === path &&
      (directory
        ? info.isDirectory()
        : info.isFile() && info.nlink === 1 && info.size <= 8388608),
  );
}
function reserve(
  { budget, directory, limit, expires },
  id,
  amount,
  balance,
  reset,
  existing = false,
) {
  const root = join(homedir(), ".local/share/ots-sdlc/native-budget");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  privatePath(root, true);
  // Older ledgers have no account identity. Conservatively treat every
  // budget in this private store as sharing the same OpenRouter balance.
  const shared = join(root, "account.lock");
  writeFileSync(shared, "", { flag: "wx", mode: 0o600 });
  try {
    let held = 0;
    for (const name of readdirSync(root)) {
      if (name === "account.lock" || name === budget) continue;
      requireValid(identifier(name));
      const { data, checksum } = ledger(join(root, name));
      requireValid(
        checksum === digest(JSON.stringify(data)) &&
          data.budget === name &&
          identifier(data.project) &&
          positive(data.limit) &&
          data.included === 0 &&
          Array.isArray(data.claims) &&
          data.claims.every((c) => identifier(c.id) && positive(c.amount)) &&
          new Set(data.claims.map((c) => c.id)).size === data.claims.length &&
          data.claims.reduce((sum, c) => sum + c.amount, 0) ===
            data.paidMicroUSD &&
          data.paidMicroUSD <= data.limit,
      );
      held += data.paidMicroUSD;
    }
    requireValid(Number.isSafeInteger(held) && held <= balance);
    commitReservation(
      join(root, budget),
      { budget, directory, limit, expires },
      id,
      amount,
      balance,
      reset,
      existing,
      held,
    );
  } finally {
    unlinkSync(shared);
  }
}

function commitReservation(
  dir,
  { budget, directory, limit, expires },
  id,
  amount,
  balance,
  reset,
  existing,
  held,
) {
  const lock = dir + ".lock";
  writeFileSync(lock, "", { flag: "wx", mode: 0o600 });
  try {
    const file = join(dir, "ledger.json");
    const project = digest(directory);
    const state = {
      budget,
      project,
      limit,
      included: 0,
      paidMicroUSD: 0,
      claims: [],
    };
    if (lstatSync(dir, { throwIfNoEntry: false })) {
      privatePath(dir, true);
      privatePath(file, false);
      const { data, checksum } = JSON.parse(readFileSync(file, "utf8"));
      requireValid(
        checksum === digest(JSON.stringify(data)) &&
          data.budget === budget &&
          data.project === project &&
          data.limit === limit &&
          data.included === 0 &&
          Array.isArray(data.claims),
      );
      const ids = new Set([id]);
      for (const claim of data.claims) {
        requireValid(
          identifier(claim.id) && !ids.has(claim.id) && positive(claim.amount),
        );
        ids.add(claim.id);
        state.paidMicroUSD += claim.amount;
      }
      requireValid(state.paidMicroUSD === data.paidMicroUSD);
      state.claims = data.claims;
    }
    requireValid(!existing || state.claims.length > 0);
    state.paidMicroUSD += amount;
    // Provider counters may lag. Count every previous claim against the
    // observed balance as well as the owner's cumulative cash ceiling.
    requireValid(
      positive(amount) &&
        state.paidMicroUSD <= limit &&
        state.paidMicroUSD + held <= balance &&
        Date.now() < expires,
    );
    state.claims.push({ id, amount, observedAt: Date.now(), reset, balance });
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const ledger = JSON.stringify({
      data: state,
      checksum: digest(JSON.stringify(state)),
    });
    requireValid(ledger.length <= 8388608);
    writeFileSync(file + ".tmp", ledger, {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    renameSync(file + ".tmp", file);
  } finally {
    unlinkSync(lock);
  }
}

export async function protect(request, ticket, grant) {
  try {
    const { id, model, system, text, output, direct } = ticket;
    const { budget, directory, limit, expires } = grant;
    const authorization = request.headers.get("authorization");
    requireValid(
      request.method === "POST" &&
        request.url === endpoint &&
        /^Bearer [^\s,]+$/i.test(authorization ?? "") &&
        identifier(id) &&
        identifier(budget) &&
        isAbsolute(directory) &&
        positive(limit) &&
        limit <= 50000000 &&
        positive(expires) &&
        Date.now() < expires &&
        typeof model === "string" &&
        /^[a-z0-9_.-]+\/[a-z0-9_.-]+:tee$/i.test(model) &&
        typeof system === "string" &&
        system.length &&
        typeof text === "string" &&
        text.length &&
        positive(output),
    );
    const original = await request.clone().json();
    requireValid(
      original.model === model && !original.models && !original.route,
    );
    const signal = request.signal;
    const models = await metadata("/models", null, signal);
    const { body, amount } = quote(
      models,
      { model, system, text, output, direct },
      original.provider?.max_price,
    );
    requireValid(positive(amount) && amount <= limit);
    const key = await metadata("/key", authorization, signal);
    const credits = await metadata("/credits", authorization, signal);
    const guarded = new Request(endpoint, {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      redirect: "error",
      body,
      signal,
    });
    signal.throwIfAborted();
    reserve(
      { budget, directory, limit, expires },
      id,
      amount,
      available(key, credits),
      key.limit_reset,
    );
    return guarded;
  } catch {
    // Never surface provider errors, account details, headers or local paths.
    throw Error("Native reservation unavailable");
  }
}

function exactlyOne(rows, match) {
  const matches = rows.filter(match);
  requireValid(matches.length === 1);
  return matches[0];
}

// A legacy diagnostic may report an unlinked subscription. The live gate
// below never treats that case as a funded completion.
export function reconcileDebit(job, transport, paid, subscriptions) {
  requireValid(
    transport.type === "transport" &&
      transport.sessionID === job.sessionID &&
      transport.model === job.model &&
      job.choice.selected === job.provider + "/" + job.model &&
      /^[0-9a-f]{64}$/.test(transport.claim),
  );
  if (job.provider === "openrouter" && job.choice.funding === "existing") {
    const row = exactlyOne(paid, (c) => c.id === transport.claim);
    requireValid(
      Number.isSafeInteger(row.amount) &&
        row.amount > 0 &&
        positive(row.observedAt) &&
        row.observedAt <= transport.at,
    );
    return { claim: row.id, reservedMicroUSD: row.amount };
  }
  requireValid(
    job.provider === "openai" && job.choice.funding === "subscription",
  );
  const claim = job.choice.subscriptionClaim;
  if (claim === undefined && transport.subscriptionClaim === undefined)
    return null;
  requireValid(
    /^[0-9a-f]{64}$/.test(claim) && transport.subscriptionClaim === claim,
  );
  const row = exactlyOne(subscriptions, (c) => c.claim === claim);
  requireValid(
    row.agent === job.agent &&
      row.provider === job.provider &&
      row.model === job.model &&
      row.paidMicroUSD === 0 &&
      Number.isSafeInteger(row.points) &&
      row.points > 0 &&
      positive(row.at) &&
      row.at * 1000 <= transport.at &&
      transport.at - row.at * 1000 <= 180000 &&
      Array.isArray(row.resets) &&
      row.resets.length > 0 &&
      row.resets.every(
        (reset) => positive(reset) && reset * 1000 > transport.at,
      ),
  );
  return { claim, points: row.points };
}

function ledger(dir) {
  const file = join(dir, "ledger.json");
  privatePath(dir, true);
  privatePath(file, false);
  return JSON.parse(readFileSync(file, "utf8"));
}

export function fundingRecords(config, providers) {
  const root = join(homedir(), ".local/share/ots-sdlc");
  const result = { paid: [], subscriptions: [] };
  if (providers.has("openrouter")) {
    requireValid(identifier(config.budget));
    const { data, checksum } = ledger(
      join(root, "native-budget", config.budget),
    );
    requireValid(
      checksum === digest(JSON.stringify(data)) &&
        data.budget === config.budget &&
        data.project === digest(config.directory) &&
        data.limit === config.limit &&
        data.included === 0 &&
        data.paidMicroUSD <= config.limit &&
        data.claims.every((c) => identifier(c.id) && positive(c.amount)) &&
        new Set(data.claims.map((c) => c.id)).size === data.claims.length &&
        data.claims.reduce((n, c) => n + c.amount, 0) === data.paidMicroUSD,
    );
    result.paid = data.claims;
  }
  if (providers.has("openai")) {
    const data = ledger(join(root, "subscriptions"));
    requireValid(
      data.version === 1 &&
        data.paidMicroUSD === 0 &&
        data.count === data.events.length &&
        new Set(data.events.map((e) => e.claim)).size === data.count &&
        data.events.every(
          (e) =>
            identifier(e.claim) &&
            positive(e.points) &&
            e.points <= 100 &&
            e.paidMicroUSD === 0,
        ),
    );
    result.subscriptions = data.events;
  }
  return result;
}

// The operator owns the token and the payload builder. This path may only
// continue an existing account ledger. Never open a new block for a client.
export async function holdClientRequest({
  grant,
  id,
  authorization,
  model,
  output,
  signal,
  build,
}) {
  const { budget, directory, limit, expires } = grant;
  requireValid(
    identifier(budget) &&
      identifier(id) &&
      isAbsolute(directory) &&
      positive(limit) &&
      limit <= 50000000 &&
      positive(expires) &&
      Date.now() < expires &&
      /^Bearer [^\s,]+$/.test(authorization) &&
      positive(output) &&
      /^[a-z0-9_.-]+\/[a-z0-9_.-]+:tee$/.test(model),
  );
  fundingRecords(grant, new Set(["openrouter"]));
  const models = await metadata("/models", null, signal);
  const { input, completion, provider, context_length } = tariff(models, model);
  const payload = build(provider);
  requireValid(
    payload.provider === provider &&
      payload.model === model &&
      (payload.max_tokens ?? payload.max_output_tokens) === output,
  );
  const body = JSON.stringify(payload);
  const tokens = Buffer.byteLength(body) * 2 + 4096;
  requireValid(tokens + output <= context_length);
  const cost = input * BigInt(tokens) + completion * BigInt(output);
  const amount = Number((cost + 999999n) / 1000000n);
  const key = await metadata("/key", authorization, signal);
  const credits = await metadata("/credits", authorization, signal);
  signal.throwIfAborted();
  reserve(grant, id, amount, available(key, credits), key.limit_reset, true);
  return { body, amount, deadline: expires };
}
