// Only the trusted host supplies tickets and grants. A reservation is final
// even when the transport fails or the process exits.
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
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
function quote(models, { model, system, text, output, direct }, prior) {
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
) {
  const root = join(homedir(), ".local/share/ots-sdlc/native-budget");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  privatePath(root, true);
  const dir = join(root, budget),
    lock = dir + ".lock";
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
    state.paidMicroUSD += amount;
    // Provider counters may lag. Count every previous claim against the
    // observed balance as well as the owner's cumulative cash ceiling.
    requireValid(
      positive(amount) &&
        state.paidMicroUSD <= limit &&
        state.paidMicroUSD <= balance &&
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
