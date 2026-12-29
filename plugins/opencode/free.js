// An explicitly opted-in free OpenRouter session never authorizes paid inference.
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  realpathSync,
  lstatSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
const host = "https://openrouter.ai/api/v1";
export const freeID = (id) =>
  typeof id === "string" && /^[a-z0-9_.-]+\/[a-z0-9_.-]+:free$/i.test(id);
export function enrolled(grant, id, now = Date.now()) {
  const age = now - Date.parse(grant?.verifiedAt);
  return (
    freeID(id) &&
    age >= 0 &&
    age <= 30 * 86400000 &&
    Array.isArray(grant.models) &&
    grant.models.includes(id) &&
    Number.isSafeInteger(grant.dailyLimit) &&
    grant.dailyLimit > 0 &&
    grant.dailyLimit <= 1000 &&
    Number.isSafeInteger(grant.input) &&
    grant.input >= 1000 &&
    grant.input <= 128000 &&
    Number.isSafeInteger(grant.output) &&
    grant.output >= 1000 &&
    grant.output <= 32000
  );
}
export function verifiedModel(grant, m, now) {
  return (
    m?.providerID === "openrouter" &&
    enrolled(grant, m.id, now) &&
    m.modelID === m.id &&
    m.package === "@opencode/ai/providers/openrouter" &&
    m.settings?.baseURL === host &&
    m.cost?.length === 1 &&
    !m.cost[0]?.tier &&
    m.cost[0]?.input === 0 &&
    m.cost[0]?.output === 0
  );
}
const requireCheck = (condition) => {
  if (!condition) throw Error("Free routing unavailable");
};
const dateKey = () => new Date().toISOString().slice(0, 10);
const validCount = (n) => Number.isSafeInteger(n) && n >= 0;
function reserve(directory, grant, quota, day) {
  requireCheck(
    day === dateKey() &&
      validCount(quota?.used) &&
      validCount(quota?.limit) &&
      validCount(quota?.remaining) &&
      quota.used + quota.remaining === quota.limit,
  );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const dir = lstatSync(directory);
  requireCheck(
    realpathSync(directory) === directory &&
      dir.isDirectory() &&
      (dir.mode & 0o077) === 0,
  );
  const file = join(directory, day + ".json"),
    lock = join(directory, "reserve.lock");
  writeFileSync(lock, "busy", { flag: "wx", mode: 0o600 });
  try {
    let count = 0;
    const prior = lstatSync(file, { throwIfNoEntry: false });
    if (prior) {
      requireCheck(prior.isFile() && prior.nlink === 1);
      const state = JSON.parse(readFileSync(file, "utf8"));
      requireCheck(
        state.day === day &&
          validCount(state.reserved) &&
          state.paidMicroUSD === 0 &&
          state.limit === quota.limit,
      );
      count = state.reserved;
    }
    // Count outstanding reservations even if provider counters lag.
    requireCheck(count < grant.dailyLimit && count < quota.remaining);
    const data = {
      day,
      limit: quota.limit,
      providerUsed: quota.used,
      reserved: count + 1,
      paidMicroUSD: 0,
    };
    writeFileSync(file + ".tmp", JSON.stringify(data), {
      mode: 0o600,
      flag: "wx",
      flush: true,
    });
    renameSync(file + ".tmp", file);
  } finally {
    unlinkSync(lock);
  }
}
export async function constrain(
  request,
  id,
  grant,
  {
    get = fetch,
    directory = join(homedir(), ".local", "share", "ots-sdlc", "free-routing"),
  } = {},
) {
  requireCheck(
    enrolled(grant, id) &&
      request.url === host + "/chat/completions" &&
      request.method === "POST",
  );
  const auth = request.headers.get("authorization");
  requireCheck(auth?.startsWith("Bearer "));
  const body = await request.clone().json();
  requireCheck(
    body.model === id &&
      !body.models &&
      !body.plugins?.length &&
      !body.web_search_options &&
      !body.transforms?.length &&
      !body.route,
  );
  requireCheck(
    Array.isArray(body.messages) &&
      body.messages.every(
        (m) =>
          typeof m.content === "string" ||
          m.content == null ||
          (Array.isArray(m.content) &&
            m.content.every((part) => part.type === "text")),
      ),
  );
  requireCheck(
    !body.tools?.some((t) => t.type !== "function") &&
      !body.modalities?.some((m) => m !== "text"),
  );
  const day = dateKey();
  async function data(route, headers) {
    const response = await get(host + route, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    requireCheck(response.ok);
    return (await response.json()).data;
  }
  const catalog = await data("/models", {});
  const matches = catalog.filter((m) => m.id === id);
  const rates = matches[0]?.pricing;
  requireCheck(
    matches.length === 1 &&
      rates?.prompt === "0" &&
      rates.completion === "0" &&
      Object.values(rates).every((r) => r === "0" || r === 0),
  );
  body.provider = {
    ...body.provider,
    allow_fallbacks: false,
    max_price: { prompt: 0, completion: 0, request: 0, image: 0 },
  };
  const text = JSON.stringify(body);
  requireCheck(
    !(body.max_completion_tokens != null && body.max_tokens != null),
  );
  const output = body.max_completion_tokens ?? body.max_tokens ?? grant.output;
  requireCheck(
    validCount(output) &&
      output > 0 &&
      output <= grant.output &&
      new TextEncoder().encode(text).byteLength <= grant.input,
  );
  if (!body.max_completion_tokens && !body.max_tokens) body.max_tokens = output;
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const guarded = new Request(request, {
    headers,
    body: JSON.stringify(body),
    redirect: "error",
  });
  const key = await data("/key", { authorization: auth });
  reserve(directory, grant, key.free_model_daily_requests, day);
  return guarded;
}

// Apply ceilings only to existing user-initiated requests. Never send the request here.
export async function capRates(request, id, profile) {
  const rates = profile?.rates?.[id];
  requireCheck(
    request.url === host + "/chat/completions" &&
      request.method === "POST" &&
      id.endsWith(":tee") &&
      Array.isArray(rates) &&
      rates.length === 2 &&
      rates.every((x) => Number.isFinite(x) && x > 0),
  );
  const body = await request.clone().json();
  requireCheck(body.model === id && !body.models && !body.route);
  const prior = body.provider?.max_price ?? {};
  const ceiling = (old, current) => {
    if (old === undefined) return current;
    requireCheck(Number.isFinite(old) && old >= 0);
    return Math.min(old, current);
  };
  body.provider = {
    ...body.provider,
    allow_fallbacks: false,
    max_price: {
      ...prior,
      prompt: ceiling(prior.prompt, rates[0]),
      completion: ceiling(prior.completion, rates[1]),
      request: 0,
    },
  };
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(request, {
    headers,
    body: JSON.stringify(body),
    redirect: "error",
  });
}
