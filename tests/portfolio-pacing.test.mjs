import { it } from "node:test";
import assert from "node:assert/strict";
import { portfolioChoice } from "../plugins/opencode/portfolio.js";

// A public benchmark ranks the subscription above the parent in every phase.
// The only variable is remaining capacity in the controller's current windows.
function trial() {
  const model = {
    id: "parent",
    modelID: "parent",
    providerID: "lab",
    enabled: true,
    status: "active",
    limit: { context: 64000, output: 8000 },
    capabilities: { tools: true, input: ["text"], output: ["text"] },
    cost: [{ input: 1, output: 2 }],
  };
  const child = {
    ...model,
    id: "alpha",
    modelID: "alpha",
    providerID: "openai",
    package: "@opencode/ai/providers/openai/responses",
    settings: { baseURL: "https://api.openai.com/v1" },
    cost: [],
  };
  const profile = {
    directory: "/project",
    from: "lab/parent",
    providers: ["openai"],
    models: { openai: ["alpha"] },
  };
  const policy = {
    version: 1,
    benchmarks: ["research", "coding"].map((metric) => ({
      metric,
      scores: new Map([
        ["lab/parent", { value: 75 }],
        ["openai/alpha", { value: 98 }],
      ]),
      fetchedAt: new Date().toISOString(),
    })),
  };
  const weekly = { minutes: 10080, used: 14, reserved: 60 };
  const windows = [weekly];
  const claims = [];
  async function controller(_, request) {
    const points = 5 * Math.ceil((request.input + request.output) / 20000);
    if (request.action === "inspect")
      return {
        openai: {
          at: Date.now() / 1000,
          available: true,
          models: ["alpha"],
          points,
          windows,
        },
      };
    claims.push(request.agent);
    weekly.reserved += points;
    return { reserved: true, claim: request.claim };
  }
  const choose = (agent, options = {}) =>
    portfolioChoice(
      { agent, model, models: [model, child], sessionID: "trial", policy },
      profile,
      { controller, lifecycle: true, execute: true, ...options },
    );
  return { choose, claims, weekly, windows };
}

it("P62-77 Given four standard subscription slots, when early specialists compete, then retain planning and a double-sized critical review", async () => {
  // Given
  const { choose, claims, weekly } = trial();
  // When
  const results = [];
  for (const agent of [
    "ots-discovery-product",
    "ots-discovery-i18n",
    "ots-planning-product",
    "ots-planning-i18n",
    "ots-review-documentation",
    "ots-review-security",
  ])
    results.push((await choose(agent)).funding);
  // Then
  assert.deepEqual(results, [
    "subscription",
    "existing",
    "subscription",
    "existing",
    "existing",
    "subscription",
  ]);
  assert.deepEqual(claims, [
    "ots-discovery-product",
    "ots-planning-product",
    "ots-review-security",
  ]);
  assert.equal(weekly.reserved, 80);
});

it("P62-78 Given a tighter short window, when previewing a lifecycle route, then respect the smallest headroom without reserving", async () => {
  // Given
  const { choose, windows, claims } = trial();
  windows.push({ minutes: 300, used: 76, reserved: 0 });
  // When
  const preview = await choose("ots-discovery-product", { execute: false });
  const standalone = await choose("ots-discovery-product", {
    execute: false,
    lifecycle: false,
  });
  // Then
  assert.equal(preview.funding, "existing");
  assert.equal(standalone.funding, "subscription");
  assert.deepEqual(claims, []);
});

it("P62-79 Given missing or invalid controller windows, when pacing a specialist, then reject unknown capacity before reserving", async () => {
  // Given
  const { choose, windows, claims } = trial();
  windows.length = 0;
  // When
  const missing = await choose("ots-review-security");
  windows.push({ minutes: 10080, used: 0, reserved: -1 });
  const invalid = await choose("ots-planning-product");
  // Then
  assert.equal(missing.funding, "existing");
  assert.equal(invalid.funding, "existing");
  assert.deepEqual(claims, []);
});

it("P62-191 Given a successful native subscription reservation, when recording its selection, then expose only the exact claim for reconciliation", async () => {
  // Given
  const { choose } = trial();
  let claim;
  const controller = async (_, req) => {
    if (req.action === "inspect")
      return {
        openai: {
          at: Date.now() / 1000,
          available: true,
          models: ["alpha"],
          points: 5,
          windows: [{ minutes: 10080, used: 1, reserved: 0 }],
        },
      };
    claim = req.claim;
    return { reserved: true, claim };
  };
  // When
  const preview = await choose("ots-discovery-product", {
    controller,
    execute: false,
  });
  const actual = await choose("ots-discovery-product", { controller });
  // Then
  assert.equal(preview.subscriptionClaim, undefined);
  assert.match(claim, /^[0-9a-f]{64}$/);
  assert.equal(actual.subscriptionClaim, claim);
});
