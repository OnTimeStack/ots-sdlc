import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  existsSync,
  mkdirSync,
  chmodSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renew } from "../scripts/opencode-budget.mjs";
import { protect } from "../plugins/opencode/native-budget.js";

const api = "https://openrouter.ai/api/v1/";
const ticket = {
  id: "a".repeat(64),
  model: "lab/adapter:tee",
  system: "Synthetic rule",
  text: "Synthetic brief ✓",
  output: 300,
};
const authorization = "Bearer synthetic-account";

function request({
  model = ticket.model,
  url = api + "chat/completions",
  signal,
} = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
      "User-Agent": "OpenCode",
      "X-Title": "OpenCode",
      "HTTP-Referer": "https://opencode.ai",
      "content-length": "150",
      "X-Private": "hidden",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "private history" }],
      max_tokens: 9000,
      tools: [{ type: "function" }],
      plugins: [{ id: "web" }],
      n: 4,
    }),
    signal,
  });
}
function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "native-budget-")));
  const previous = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.HOME;
    else process.env.HOME = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const grant = {
    budget: "b".repeat(64),
    directory: home,
    limit: 50000,
    expires: Date.now() + 60000,
  };
  const file = join(
    home,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
    "ledger.json",
  );
  const data = {
    models: [
      {
        id: ticket.model,
        context_length: 64000,
        pricing: { prompt: "0.000001", completion: "0.000002", request: "0" },
      },
    ],
    key: {
      limit: null,
      limit_remaining: null,
      limit_reset: null,
      effective_budget: null,
      is_free_tier: false,
      usage: 0.1,
      expires_at: null,
    },
    credits: { total_credits: 10, total_usage: 1 },
  };
  const headers = { date: new Date().toUTCString() };
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options]);
    return Response.json({ data: data[url.slice(api.length)] }, { headers });
  });
  return { grant, file, data, calls, headers };
}

describe("Native OpenRouter reservations", () => {
  it("P62-91 Given a native host request, when reserving inference, then retain only approved text under live price and token caps", async (t) => {
    // Given
    const { grant, file, calls, data } = fixture(t);
    data.models[0].pricing = {
      prompt: "0.00000021",
      completion: "0.0000011",
      input_cache_read: "0.0000000021",
    };
    const controller = new AbortController();
    // When
    const secured = await protect(
      request({ signal: controller.signal }),
      ticket,
      grant,
    );
    const wire = await secured.text();
    const body = JSON.parse(wire);
    controller.abort();
    // Then
    assert.deepEqual(
      calls.map(([url]) => url),
      ["models", "key", "credits"].map((path) => api + path),
    );
    calls.forEach(([, opts], i) => {
      assert.equal(opts.redirect, "error");
      assert.equal(opts.cache, "no-store");
      assert.deepEqual(opts.headers, i === 0 ? {} : { authorization });
      assert.equal(opts.body, undefined);
    });
    assert.equal(secured.redirect, "error");
    assert(secured.signal.aborted);
    assert.deepEqual(Object.fromEntries(secured.headers), {
      authorization,
      "content-type": "application/json",
    });
    assert.deepEqual(body, {
      model: ticket.model,
      messages: [
        { role: "system", content: ticket.system },
        { role: "user", content: ticket.text },
      ],
      max_tokens: ticket.output,
      stream: true,
      stream_options: { include_usage: true },
      reasoning: { effort: "low" },
      provider: {
        data_collection: "deny",
        allow_fallbacks: false,
        require_parameters: true,
        max_price: { prompt: 0.21, completion: 1.1, request: 0, image: 0 },
      },
    });
    const ledger = readFileSync(file, "utf8");
    assert.equal(
      JSON.parse(ledger).data.paidMicroUSD,
      Math.ceil(((Buffer.byteLength(wire) + 1024) * 21) / 100) + 330,
    );
    assert.equal(statSync(file).mode & 0o777, 0o600);
    for (const value of [
      grant.directory,
      ticket.text,
      ticket.system,
      authorization,
    ])
      assert(!ledger.includes(value));
  });
  it("P62-92 Given an invalid claim or transport, when requesting protection, then avoid all account access", async (t) => {
    // Given
    const { grant, calls } = fixture(t);
    // When
    const attempts = [
      protect(
        request({ url: "https://invalid.example/chat/completions" }),
        ticket,
        grant,
      ),
      protect(request({ model: "lab/other:tee" }), ticket, grant),
      protect(request(), { ...ticket, model: "lab/adapter:free" }, grant),
      protect(request(), { ...ticket, id: "../escape" }, grant),
      protect(request(), ticket, { ...grant, expires: Date.now() }),
      protect(request(), ticket, { ...grant, limit: 50000001 }),
    ];
    // Then
    await Promise.all(
      attempts.map((p) => assert.rejects(p, /Native reservation unavailable/)),
    );
    assert.equal(calls.length, 0);
  });
  it("P62-93 Given stale prices or unverifiable funds, when consulting the provider, then fail closed before generation", async (t) => {
    // Given
    const { grant, data, headers, file } = fixture(t);
    const deny = () =>
      assert.rejects(
        protect(request(), ticket, grant),
        /Native reservation unavailable/,
      );
    // When
    headers.age = "99999";
    await deny();
    delete headers.age;
    const pricing = data.models[0].pricing;
    pricing.request = "0.01";
    await deny();
    pricing.request = "0";
    data.key.is_free_tier = true;
    await deny();
    data.key.is_free_tier = false;
    data.key.limit = 1;
    data.key.limit_remaining = 0;
    await deny();
    data.key.limit_remaining = 0.8;
    data.key.effective_budget = { remaining_usd: 0.00001 };
    await deny();
    data.key.effective_budget = null;
    data.credits.total_usage = 10;
    // Then
    await deny();
    assert.equal(existsSync(file), false);
  });
  it("P62-94 Given concurrent processes sharing one ceiling, when both request the last allocation, then only one reservation survives restart", async (t) => {
    // Given
    const { grant, data, file } = fixture(t);
    grant.limit = 3000;
    const guard = new URL(
      "../plugins/opencode/native-budget.js",
      import.meta.url,
    );
    const worker = async (id) => {
      const script = `
        import {protect} from ${JSON.stringify(guard.href)};
        const api=${JSON.stringify(api)};
        const ticket=${JSON.stringify({ ...ticket, id })};
        const authorization=${JSON.stringify(authorization)};
        const data=${JSON.stringify(data)};
        globalThis.fetch=async(url)=>Response.json({data:data[url.slice(api.length)]},{headers:{date:new Date().toUTCString()}});
        const request=${request.toString()};
        try { await protect(request(),ticket,${JSON.stringify(grant)}); console.log("reserved") }
        catch { console.log("blocked") }`;
      const result = await promisify(execFile)(
        process.execPath,
        ["--input-type=module", "-e", script],
        { env: { HOME: grant.directory } },
      );
      return result.stdout.trim();
    };
    // When
    const results = await Promise.all([
      worker(ticket.id),
      worker("c".repeat(64)),
    ]);
    const next = await worker("d".repeat(64));
    // Then
    assert.deepEqual(results.sort(), ["blocked", "reserved"]);
    assert.equal(next, "blocked");
    assert.equal(JSON.parse(readFileSync(file, "utf8")).data.claims.length, 1);
  });
  it("P62-95 Given a failed transport, when retrying with a used ticket or damaged ledger, then retain the original charge and deny reuse", async (t) => {
    // Given
    const { grant, file } = fixture(t);
    const controller = new AbortController();
    await protect(request({ signal: controller.signal }), ticket, grant);
    controller.abort();
    // When
    await assert.rejects(protect(request(), ticket, grant));
    const ledger = readFileSync(file, "utf8");
    writeFileSync(
      file,
      ledger.replace('"claims":[', '"claims":[],"damaged":['),
    );
    // Then
    assert(JSON.parse(ledger).data.paidMicroUSD > 0);
    await assert.rejects(
      protect(request(), { ...ticket, id: "e".repeat(64) }, grant),
    );
  });
});

it("P62-156 Given a transient metadata timeout, when the read succeeds on retry, then reserve inference exactly once", async (t) => {
  // Given
  const { grant, file } = fixture(t);
  globalThis.fetch.mock.mockImplementationOnce(async () => {
    throw new DOMException("Unavailable", "TimeoutError");
  });
  // When
  const guarded = await protect(request(), ticket, grant);
  // Then
  assert.equal(guarded.method, "POST");
  assert.deepEqual(
    globalThis.fetch.mock.calls.map((c) => c.arguments[0]),
    ["models", "models", "key", "credits"].map((v) => api + v),
  );
  assert.equal(JSON.parse(readFileSync(file, "utf8")).data.claims.length, 1);
});

it("P62-157 Given persistent timeouts, when a metadata read exhausts its retry, then stop before reserving", async (t) => {
  // Given
  const { grant, file } = fixture(t);
  globalThis.fetch.mock.mockImplementation(async () => {
    throw new DOMException("Unavailable", "TimeoutError");
  });
  // When
  const attempt = protect(request(), ticket, grant);
  // Then
  await assert.rejects(attempt, /reservation unavailable/);
  assert.equal(globalThis.fetch.mock.callCount(), 2);
  assert.equal(existsSync(file), false);
});

async function renewalFixture(t) {
  const { grant, file } = fixture(t);
  const folder = join(grant.directory, ".config/ots-sdlc");
  mkdirSync(folder, { mode: 0o700, recursive: true });
  const policy = join(folder, "opencode-models.json");
  const original = JSON.stringify({
    version: 1,
    native: grant,
    other: { enabled: false },
  });
  writeFileSync(policy, original, { mode: 0o600 });
  const old = { ...grant, budget: "c".repeat(64) };
  await protect(request(), ticket, old);
  await protect(request(), ticket, grant);
  const baseline = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
    "renewal-baseline.json",
  );
  writeFileSync(
    baseline,
    JSON.stringify({
      budget: grant.budget,
      initial: grant.limit,
      cumulative: 100000,
      closed: [old.budget],
    }),
    { mode: 0o600 },
  );
  const proposal = { current: 100000, proposed: 125000 };
  const { preview } = renew("preview", proposal);
  const input = {
    ...proposal,
    preview,
    confirmed: 125000,
    reference: "e".repeat(64),
  };
  return {
    grant,
    file,
    policy,
    original,
    input,
    prior: readFileSync(file, "utf8"),
  };
}

describe("Native budget continuity", () => {
  it("P62-171 Given closed blocks, when the operator renews, then retain every claim and the original budget identity", async (t) => {
    // Given
    const { grant, file, policy, input, prior } = await renewalFixture(t);
    // When
    const result = renew("apply", input);
    const updated = JSON.parse(readFileSync(policy, "utf8"));
    await protect(request(), { ...ticket, id: "d".repeat(64) }, updated.native);
    const { data } = JSON.parse(readFileSync(file, "utf8"));
    // Then
    assert.equal(result.activeLimit, 75000);
    assert.deepEqual(updated, {
      version: 1,
      native: { ...grant, limit: 75000 },
      other: { enabled: false },
    });
    assert.deepEqual(data.claims.slice(0, 1), JSON.parse(prior).data.claims);
    assert.equal(data.claims.length, 2);
    assert.equal(
      data.paidMicroUSD,
      data.claims[0].amount + data.claims[1].amount,
    );
  });
  it("P62-172 Given a preview without an exact confirmation, when applying a renewal, then leave both files intact", async (t) => {
    // Given
    const { file, policy, input, prior, original } = await renewalFixture(t);
    // When
    const attempts = [
      { confirmed: undefined },
      { confirmed: 124999 },
      { reference: "" },
      { preview: "0".repeat(64) },
      { proposed: 100000 },
      { proposed: 50050001 },
      { current: 50000 },
      { proposed: 0 },
    ];
    // Then
    for (const change of attempts)
      assert.throws(() => renew("apply", { ...input, ...change }));
    assert.equal(readFileSync(file, "utf8"), prior);
    assert.equal(readFileSync(policy, "utf8"), original);
  });
  it("P62-173 Given an additional reservation, when applying a stale preview, then preserve the additional claim", async (t) => {
    // Given
    const { file, grant, input } = await renewalFixture(t);
    // When
    await protect(request(), { ...ticket, id: "d".repeat(64) }, grant);
    const after = readFileSync(file, "utf8");
    // Then
    assert.throws(() => renew("apply", input));
    assert.equal(readFileSync(file, "utf8"), after);
  });
  it("P62-174 Given an interrupted policy replacement, when recovering with the original evidence, then finish exactly once", async (t) => {
    // Given
    const { file, policy, original, input, grant } = await renewalFixture(t);
    renew("apply", input);
    writeFileSync(policy, original);
    const ledger = readFileSync(file, "utf8");
    // When
    await assert.rejects(
      protect(request(), { ...ticket, id: "d".repeat(64) }, grant),
    );
    assert.throws(() =>
      renew("apply", { ...input, reference: "1".repeat(64) }),
    );
    const result = renew("apply", input);
    // Then
    assert.equal(result.applied, true);
    assert.equal(readFileSync(file, "utf8"), ledger);
    assert.throws(() => renew("apply", input));
  });
  it("P62-175 Given an active reservation lock, when a renewal competes, then leave the other writer and ledger untouched", async (t) => {
    // Given
    const { file, grant, prior, input } = await renewalFixture(t);
    const lock = join(
      grant.directory,
      ".local/share/ots-sdlc/native-budget",
      grant.budget + ".lock",
    );
    // When
    writeFileSync(lock, "busy", { mode: 0o600 });
    // Then
    assert.throws(() => renew("apply", input));
    assert.equal(readFileSync(lock, "utf8"), "busy");
    assert.equal(readFileSync(file, "utf8"), prior);
  });
  it("P62-176 Given a changed ledger checksum, when previewing the grant, then refuse corrupt state", async (t) => {
    // Given
    const { file, input, prior } = await renewalFixture(t);
    const ledger = JSON.parse(prior);
    ledger.data.paidMicroUSD++;
    // When
    writeFileSync(file, JSON.stringify(ledger));
    // Then
    assert.throws(() => renew("preview", input));
    assert.throws(() => renew("apply", input));
  });
  it("P62-177 Given a private policy, when it expires or becomes public, then deny renewal", async (t) => {
    // Given
    const { policy, input, original } = await renewalFixture(t);
    const settings = JSON.parse(original);
    settings.native.expires = Date.now() - 1;
    // When
    writeFileSync(policy, JSON.stringify(settings));
    // Then
    assert.throws(() => renew("preview", input));
    writeFileSync(policy, original);
    chmodSync(policy, 0o644);
    assert.throws(() => renew("apply", input));
  });
  it("P62-178 Given a renewed budget, when the next preview omits an earlier block, then reject a lower cumulative baseline", async (t) => {
    // Given
    const { input } = await renewalFixture(t);
    renew("apply", input);
    // When
    const changed = { current: 75000, proposed: 150000 };
    // Then
    assert.throws(() => renew("preview", changed));
    assert.equal(
      renew("preview", { current: 125000, proposed: 150000 }).current,
      125000,
    );
  });
});

it("P62-179 Given a completed renewal, when reusing its approval for a different block, then require fresh evidence", async (t) => {
  // Given
  const { input } = await renewalFixture(t);
  renew("apply", input);
  const next = { current: 125000, proposed: 150000 };
  // When
  const { preview } = renew("preview", next);
  const attempt = {
    ...next,
    confirmed: 150000,
    preview,
    reference: input.reference,
  };
  // Then
  assert.throws(() => renew("apply", attempt));
  assert.equal(
    renew("apply", { ...attempt, reference: "5".repeat(64) }).activeLimit,
    100000,
  );
});

it("P62-180 Given a pinned baseline, when a historical block disappears, then reject a smaller starting ceiling", async (t) => {
  // Given
  const { grant } = await renewalFixture(t);
  const baseline = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
    "renewal-baseline.json",
  );
  const record = JSON.parse(readFileSync(baseline, "utf8"));
  // When
  writeFileSync(baseline, JSON.stringify({ ...record, closed: [] }));
  // Then
  assert.throws(() => renew("preview", { current: 50000, proposed: 125000 }));
});

it("P62-181 Given an interrupted receipt write, when the ledger has switched, then recover only with the matching approval", async (t) => {
  // Given
  const { grant, policy, file, input, original } = await renewalFixture(t);
  renew("apply", input);
  const receipt = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
    "renewal-" + grant.limit + ".json",
  );
  const expected = readFileSync(receipt, "utf8");
  // When
  writeFileSync(policy, original);
  rmSync(receipt);
  const switched = readFileSync(file, "utf8");
  // Then
  assert.throws(() => renew("apply", { ...input, reference: "2".repeat(64) }));
  assert.equal(renew("apply", input).applied, true);
  assert.equal(readFileSync(receipt, "utf8"), expected);
  assert.equal(readFileSync(file, "utf8"), switched);
});

it("P62-182 Given a renewed block that was closed, when its approval is reused in a later block, then reject the duplicate", async (t) => {
  // Given
  const { grant, input, policy } = await renewalFixture(t);
  renew("apply", input);
  const newer = { ...grant, budget: "7".repeat(64) };
  await protect(request(), ticket, newer);
  writeFileSync(policy, JSON.stringify({ version: 1, native: newer }));
  const baseline = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    newer.budget,
    "renewal-baseline.json",
  );
  writeFileSync(
    baseline,
    JSON.stringify({
      budget: newer.budget,
      initial: newer.limit,
      cumulative: 175000,
      closed: ["c".repeat(64), grant.budget],
    }),
    { mode: 0o600 },
  );
  // When
  const proposal = { current: 175000, proposed: 200000 };
  const { preview } = renew("preview", proposal);
  const attempt = {
    ...proposal,
    preview,
    reference: input.reference,
    confirmed: 200000,
  };
  // Then
  assert.throws(() => renew("apply", attempt));
  assert.equal(
    renew("apply", { ...attempt, reference: "8".repeat(64) }).activeLimit,
    75000,
  );
  const old = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
  );
  rmSync(join(old, "renewal-50000.json"));
  rmSync(join(old, "renewal-baseline.json"));
  assert.throws(() => renew("preview", { current: 200000, proposed: 225000 }));
});

it("P62-183 Given an active limit of fifty dollars, when previewing one additional microdollar, then enforce the exact boundary", async (t) => {
  // Given
  await renewalFixture(t);
  const boundary = { current: 100000, proposed: 50050000 };
  // When
  const atLimit = renew("preview", boundary);
  // Then
  assert.equal(atLimit.proposed - atLimit.closedLimits, 50000000);
  assert.throws(() => renew("preview", { ...boundary, proposed: 50050001 }));
});
it("P62-184 Given a completed renewal, when both the closed history and baseline are reduced, then reject the inconsistent receipt chain", async (t) => {
  // Given
  const { input, grant } = await renewalFixture(t);
  renew("apply", input);
  const baseline = join(
    grant.directory,
    ".local/share/ots-sdlc/native-budget",
    grant.budget,
    "renewal-baseline.json",
  );
  // When
  writeFileSync(
    baseline,
    JSON.stringify({
      budget: grant.budget,
      initial: 50000,
      cumulative: 50000,
      closed: [],
    }),
  );
  // Then
  assert.throws(() => renew("preview", { current: 75000, proposed: 150000 }));
});

import { holdClientRequest } from "../plugins/opencode/native-budget.js";

it("P62-192 Given two native budgets sharing a balance, when their combined holds exceed the balance, then deny the later call", async (t) => {
  // Given
  const { grant, data, file } = fixture(t);
  await protect(request(), ticket, grant);
  const first = JSON.parse(readFileSync(file)).data.paidMicroUSD;
  data.credits.total_credits = (first * 1.5) / 1e6;
  data.credits.total_usage = 0;
  // When
  const next = protect(
    request(),
    { ...ticket, id: "c".repeat(64) },
    { ...grant, budget: "d".repeat(64) },
  );
  // Then
  await assert.rejects(next);
  assert.equal(JSON.parse(readFileSync(file)).data.paidMicroUSD, first);
});
it("P62-193 Given a continuing client grant, when reserving a new turn, then require an existing ledger and keep the original claims", async (t) => {
  // Given
  const { grant, file, calls } = fixture(t);
  const hold = () =>
    holdClientRequest({
      grant,
      id: "c".repeat(64),
      authorization,
      model: ticket.model,
      output: 100,
      signal: new AbortController().signal,
      build: (provider) => ({ model: ticket.model, max_tokens: 100, provider }),
    });
  // When
  await assert.rejects(hold());
  assert.equal(calls.length, 0);
  await protect(request(), ticket, grant);
  const result = await hold();
  // Then
  const ledger = JSON.parse(readFileSync(file)).data;
  assert.equal(ledger.claims.length, 2);
  assert.equal(result.amount, ledger.claims[1].amount);
  assert.equal(JSON.parse(result.body).provider.data_collection, "deny");
  await assert.rejects(hold());
});
