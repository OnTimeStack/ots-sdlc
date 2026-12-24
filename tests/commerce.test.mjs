import { it, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import {
  laborEstimate,
  measure,
  openOffer,
  offerPin,
  delivery,
  exposure,
  compareCost,
  openPool,
  internalEstimate,
} from "../dist/index.js";
const a = "a".repeat(64),
  b = "b".repeat(64);
const draft = JSON.parse(readFileSync("examples/discovery.json"));
const item = {
  id: "save",
  name: "Record booking",
  function: "entry",
  phase: "core",
  source: "requirement",
  reference: "R1",
  channel: "web",
  category: "EI",
  complexity: "low",
  rationale: "Single record",
  action: "add",
  decision: "include",
  confidence: "high",
  assumption: "One calendar",
  question: null,
};
const scope = {
  version: 1,
  proposal: "sample",
  revision: 1,
  draft,
  boundary: "Booking service",
  purpose: "product",
  baseline: a,
  analyst: "reviewer",
  confirmed: true,
  selected: [],
  items: [
    item,
    {
      ...item,
      id: "find",
      function: "query",
      category: "EQ",
      name: "Find booking",
    },
    {
      ...item,
      id: "data",
      function: "records",
      name: "Booking records",
      category: "ILF",
    },
    {
      ...item,
      id: "alert",
      phase: "reminders",
      name: "Send reminders",
      function: "alerts",
      category: "EO",
      decision: "pending",
      question: "Which channel?",
    },
  ],
};
const terms = {
  excludeOpen: true,
  validUntil: "2030-01-01",
  conditions: "Subject to scope review",
  installments: 3,
  extras: [],
};
const rate = { choice: "sell", currency: "USD", amount: "2.01", terms };
function setup(data = scope) {
  const auth = {
    tenant: "harbor",
    proposal: "sample",
    pin: offerPin(data),
    granted: true,
    isolated: true,
    now: "2028-01-01",
    approval: null,
  };
  const verify = (event) => event.proof === a;
  const session = openOffer(data, { current: () => ({ ...auth }), verify });
  const decide = (v = rate) => session.decide(session.present().binding, v, a);
  const approve = () => {
    auth.approval = session.preview().pin;
  };
  return { session, auth, decide, approve };
}
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function temp() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "allowance-")));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const limits = {
  seconds: 90,
  tokens: 100,
  calls: 10,
  ci: 10,
  compute: 10,
  storage: 10,
  network: 10,
  api: 10,
};
const policy = {
  pool: "pool",
  period: "first",
  plan: "basic",
  reset: 200,
  validUntil: 100,
  shared: true,
  verified: true,
  usage: 0,
  included: 1,
  unit: "request",
  unitCents: 50,
  task: "build",
  stage: "verify",
  operation: "check",
  tier: "small",
  destination: "local",
  ceiling: 0,
  stageLimit: 500,
  attempts: 4,
  stall: 2,
  limits,
  stageLimits: limits,
  approval: null,
};
const req = {
  id: "A",
  task: "build",
  stage: "verify",
  operation: "check",
  tier: "small",
  destination: "local",
  units: 1,
  resources: {
    ...limits,
    seconds: 1,
    tokens: 1,
    calls: 1,
    ci: 0,
    compute: 0,
    storage: 0,
    network: 0,
    api: 0,
  },
};
function pool(overrides = {}, dir = temp()) {
  const config = { ...policy, ...overrides };
  const state = { calls: 0, now: 10, online: true };
  const port = {
    now: () => state.now,
    policy: () => config,
    verify: (id, proof) => proof === a,
    connected: () => state.online,
    simulate: () => {
      state.calls++;
    },
  };
  const db = openPool(dir, port);
  cleanup.push(db.close);
  return { db, config, state, port, dir };
}
const credit = { ceiling: 100, approval: a };
const sample = {
  opportunities: ["one", "two"],
  accepted: 1,
  wrongRefusals: 0,
  critical: 0,
  attempts: 20,
  retries: 1,
  grading: 3,
  recovery: 2,
  abstentions: 1,
};

describe("commerce cases from 1", () => {
  it("P10-01 Given the legacy labor fixture, when sizing reviewed functions, then the reference counts and private estimates survive", () => {
    // Given
    const inputs = [
      "2",
      "4",
      "50",
      "1,0,0",
      "0,1,0",
      "0,0,1",
      "1,0,0",
      "0,1,0",
    ];
    // When
    const result = laborEstimate(inputs);
    // Then
    assert.equal(result.unadjustedPoints, 28);
    assert.deepEqual(
      result.estimates.map((x) => x.laborUsd),
      [2800, 5600],
    );
    assert.equal(result.spendingAuthorized, false);
  });
  it("P10-02 Given two clients, when one function appears twice, then an analyst decision is needed", () => {
    // Given
    const copy = { ...item, id: "other", channel: "mobile" };
    // When
    const result = measure({ ...scope, items: [...scope.items, copy] });
    // Then
    assert.equal(result.ready, false);
    assert.deepEqual(result.duplicates, ["entry"]);
  });
  it("P10-03 Given an uncertain boundary, when presenting a scope, then assumptions remain visible", () => {
    // Given
    const f = setup({ ...scope, confirmed: false });
    // When
    const result = f.session.present();
    // Then
    assert.equal(result.question, null);
    assert.equal(result.rows[0].assumption, "One calendar");
  });
  it("P10-04 Given competing processes, when both seek the last unit, then only one reservation succeeds", async () => {
    // Given
    const f = pool();
    // When
    const result = await Promise.all(
      ["one", "two"].map((id) => compete(f.dir, id)),
    );
    // Then
    assert.deepEqual(result.sort(), ["held", "reserved"]);
  });
  it("P10-05 Given a timeout, when retrying the same request, then the reservation survives", () => {
    // Given
    const f = pool();
    f.db.dispatch(req);
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "pending");
    assert.equal(f.state.calls, 1);
    assert.equal(f.db.balance().included, 1);
  });
  it("P10-06 Given unknown capacity, when assessing a rollout, then impact remains unresolved", () => {
    // Given
    const impact = {
      owner: "team",
      signals: ["latency"],
      consumers: ["app"],
      queues: 1,
      databases: 1,
      tenants: 2,
      reversible: true,
      capacity: null,
      demand: 1,
    };
    // When
    const result = exposure(impact);
    // Then
    assert.equal(result.status, "unknown");
  });
  it("P10-07 Given a request above the ceiling, when dispatching, then zero calls occur", () => {
    // Given
    const f = pool({ included: 0 });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.calls, 0);
  });
  it("P10-08 Given a measured scope, when presenting a rate question, then the itemized subtotal comes first", () => {
    // Given
    const f = setup();
    // When
    const result = f.session.present();
    // Then
    assert.match(result.explanation, /square metre/);
    assert.equal(result.points, 13);
    assert.equal(result.rows[3].points, null);
    assert.match(result.question, /currency/);
    assert.ok(
      Object.keys(result).indexOf("points") <
        Object.keys(result).indexOf("question"),
    );
  });
  it("P10-09 Given no selling decision, when deferring, then price stays open", () => {
    // Given
    const f = setup();
    // When
    const result = f.decide({ choice: "defer" });
    // Then
    assert.equal(result.price, null);
  });
  it("P10-10 Given an unrelated decision, when a new proposal opens, then it has no rate", () => {
    // Given
    const f = setup();
    f.decide();
    const g = setup();
    // When
    const result = g.session.preview();
    // Then
    assert.equal(result.price, null);
  });
  it("P10-11 Given a confirmed selling rate, when quoting, then approved points multiply exactly", () => {
    // Given
    const f = setup();
    // When
    const result = f.decide();
    // Then
    assert.equal(result.price.base, "26.13");
  });
  it("P10-12 Given private labor data, when rendering a customer draft, then no rate is inferred", () => {
    // Given
    const f = setup();
    internalEstimate({ points: 13, cost: "1.00", currency: "USD" });
    // When
    const result = f.session.preview();
    // Then
    assert.equal(result.price, null);
    assert.ok(!JSON.stringify(result).includes("1.00"));
  });
  it("P10-13 Given a rate revision, when recalculating, then the original measurement is reused", () => {
    // Given
    const f = setup();
    f.decide();
    // When
    const result = f.decide({ ...rate, amount: "3.00" });
    // Then
    assert.equal(result.price.total, "39.00");
    assert.equal(result.version, 2);
  });
  it("P10-14 Given an issued offer, when editing its rate, then original bytes and totals survive", () => {
    // Given
    const f = setup();
    f.decide();
    f.approve();
    const issued = f.session.issue();
    // When
    const result = f.decide({ ...rate, amount: "3.00" });
    // Then
    assert.equal(issued.preview.price.total, "26.13");
    assert.notEqual(issued.preview.pin, result.pin);
    assert.throws(() => f.session.issue());
  });
  it("P10-15 Given a changed boundary, when reopening the measurement, then a previous binding is rejected", () => {
    // Given
    const f = setup();
    const old = f.session.present();
    const g = setup({ ...scope, boundary: "Calendar" });
    // When
    const result = () => g.session.decide(old.binding, rate, a);
    // Then
    assert.throws(result);
    assert.equal(g.session.preview().price, null);
  });
  it("P10-16 Given a revoked rate, when clearing it, then derived amounts disappear", () => {
    // Given
    const f = setup();
    f.decide();
    // When
    const result = f.decide({ choice: "clear" });
    // Then
    assert.equal(result.price, null);
    assert.ok(!JSON.stringify(result).includes("26.13"));
  });
  it("P10-17 Given missing throughput, when quoting, then there is no inferred schedule", () => {
    // Given
    const f = setup();
    // When
    const result = f.decide();
    // Then
    assert.equal(result.schedule, null);
  });
  it("P10-18 Given comparable hours per point, when computing periods, then capacity applies once", () => {
    // Given
    const history = {
      basis: "hours",
      low: 2,
      high: 4,
      capacity: 20,
      period: "week",
      dependencyPeriods: 1,
      history: a,
    };
    // When
    const result = delivery(13, history);
    // Then
    assert.deepEqual(result.periods, [3, 4]);
    assert.deepEqual(result.hours, [26, 52]);
  });
  it("P10-19 Given a partial scope, when exporting, then installments and totals reconcile", () => {
    // Given
    const f = setup();
    f.decide();
    f.approve();
    // When
    const result = f.session.issue();
    // Then
    assert.deepEqual(result.preview.price.installments, [
      "8.71",
      "8.71",
      "8.71",
    ]);
    for (const file of [result.pdf, result.docx])
      assert.ok(
        file.includes("26.13") &&
          file.includes("8.71") &&
          !file.includes("staffing"),
      );
  });
  it("P10-20 Given a stale approval, when a different host changes scope, then export fails", () => {
    // Given
    const f = setup();
    f.decide();
    f.approve();
    f.auth.pin = b;
    // When
    const result = () => f.session.issue();
    // Then
    assert.throws(result);
  });
  it("P10-21 Given no successes, when computing benchmark cost, then cost per success is undefined", () => {
    // Given
    const m = { ...sample, accepted: 0 };
    // When
    const result = compareCost(m, m, 0);
    // Then
    assert.equal(result.unit, null);
    assert.equal(result.improved, false);
  });
  it("P10-22 Given cheap false refusals, when assessing savings, then quality blocks promotion", () => {
    // Given
    const m = { ...sample, attempts: 1, wrongRefusals: 1 };
    // When
    const result = compareCost(sample, m, 0);
    // Then
    assert.equal(result.improved, false);
  });
  it("P10-23 Given a costlier model, when falling back without a tier grant, then dispatch is held", () => {
    // Given
    const f = pool(credit);
    // When
    const result = f.db.dispatch({ ...req, tier: "large" });
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.calls, 0);
  });
  it("P10-24 Given a stalled task, when credit increases, then the breaker stays tripped", () => {
    // Given
    const f = pool({ stall: 1 });
    f.db.dispatch(req);
    f.db.settle("A", 0, null, a);
    Object.assign(f.config, credit);
    // When
    const result = f.db.dispatch({ ...req, id: "B" });
    // Then
    assert.equal(result.status, "held");
  });
  it("P10-25 Given a paid recovery, when a verified milestone arrives, then charges remain cumulative", () => {
    // Given
    const f = pool({ ...credit, included: 0 });
    f.db.dispatch(req);
    f.db.settle("A", 50, null, a);
    f.db.dispatch({ ...req, id: "B" });
    // When
    const result = f.db.settle("B", 50, "fixed", a);
    // Then
    assert.equal(result.cash, 100);
    assert.equal(result.stall, 0);
    assert.equal(result.attempts, 2);
  });
  it("P10-26 Given disconnected workers, when accessing a shared pool, then no local duplicate is sent", () => {
    // Given
    const f = pool();
    f.state.online = false;
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.calls, 0);
  });
  it("P10-27 Given a remembered rate, when asking for a selling decision, then there is no numeric suggestion", () => {
    // Given
    const f = setup();
    f.decide();
    // When
    const result = f.session.present();
    // Then
    assert.doesNotMatch(result.question, /\d/);
    assert.ok(!JSON.stringify(result).includes("2.01"));
  });
});
function compete(dir, id) {
  const source = `import {openPool} from './dist/index.js'
 const db=openPool(${JSON.stringify(dir)},{now:()=>10,connected:()=>true,policy:()=>${JSON.stringify(policy).replace(/^\{/, "({").replace(/\}$/, "})")},simulate:()=>{}})
 console.log(db.dispatch(${JSON.stringify({ ...req, id })}).status)
 db.close()`;
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--input-type=module", "-e", source],
      { env: {} },
    );
    let text = "";
    child.stdout.on("data", (b) => (text += b));
    child.on("exit", (code) =>
      code ? reject(Error("Child failed")) : resolve(text.trim()),
    );
  });
}
import * as api from "../dist/index.js";
function book() {
  const root = temp();
  const auth = {
    tenant: scope.draft.tenant,
    proposal: scope.proposal,
    pin: offerPin(scope),
    granted: true,
    isolated: true,
    now: "2028-01-01",
    approval: null,
  };
  const open = () => {
    const db = api.openOfferBook(root, scope, {
      current: () => auth,
      verify: (e) => e.proof === a,
    });
    cleanup.push(db.close);
    return db;
  };
  return { open, auth };
}
describe("commerce cases from 28", () => {
  it("P10-28 Given an unresolved optional function, when including it in the selected scope, then pricing waits for review", () => {
    // Given
    const f = setup({ ...scope, selected: ["reminders"] });
    // When
    const result = () => f.decide();
    // Then
    assert.throws(result);
  });
  it("P10-29 Given an incomplete nonfunctional phase, when no decision covers it, then the quote stays blocked", () => {
    // Given
    const s = {
      ...scope,
      items: scope.items.filter((r) => r.phase === "reminders"),
    };
    // When
    const result = measure(s);
    // Then
    assert.deepEqual(result.missing, ["core"]);
  });
  it("P10-30 Given a retired function, when counting an enhancement, then only the removed work is sized", () => {
    // Given
    const s = {
      ...scope,
      purpose: "enhancement",
      items: [
        { ...item, action: "delete" },
        { ...scope.items[1], action: "retain" },
      ],
    };
    // When
    const result = measure(s);
    // Then
    assert.equal(result.points, 3);
  });
  it("P10-31 Given a stale host, when another host clears the price, then the original export is blocked", () => {
    // Given
    const f = book(),
      one = f.open();
    one.decide(one.present().binding, rate, a);
    f.auth.approval = one.preview().pin;
    const two = f.open();
    two.decide(two.present().binding, { choice: "clear" }, a);
    // When
    const result = () => one.issue();
    // Then
    assert.throws(result);
    assert.equal(f.open().preview().price, null);
  });
  it("P10-32 Given a stored decision, when the owner reopens the draft, then it retains the revision without prefilling the question", () => {
    // Given
    const f = book(),
      one = f.open();
    one.decide(one.present().binding, rate, a);
    // When
    const result = f.open();
    // Then
    assert.equal(result.preview().price.total, "26.13");
    assert.doesNotMatch(result.present().question, /2.01/);
  });
  it("P10-33 Given an expired issue, when exporting, then the last approval cannot extend validity", () => {
    // Given
    const f = setup();
    f.decide();
    f.approve();
    f.auth.now = "2030-01-02";
    // When
    const result = () => f.session.issue();
    // Then
    assert.throws(result);
  });
  it("P10-34 Given a fractional remainder, when splitting payments, then no minor unit disappears", () => {
    // Given
    const f = setup();
    // When
    const result = f.decide({ ...rate, amount: "1.00" });
    // Then
    assert.deepEqual(result.price.installments, ["4.34", "4.33", "4.33"]);
  });
  it("P10-35 Given an invalid decimal, when quoting, then ambiguous inputs are refused", () => {
    // Given
    const f = setup();
    // When
    const result = () => f.decide({ ...rate, amount: "2,01" });
    // Then
    assert.throws(result);
  });
  it("P10-36 Given a zero rate, when requesting a regular sale, then an explicit free decision is required", () => {
    // Given
    const f = setup();
    // When
    const result = () => f.decide({ ...rate, amount: "0" });
    // Then
    assert.throws(result);
  });
  it("P10-37 Given a duplicate across two data groups, when skipping a functional conflict, then the duplicate cannot erase unrelated work", () => {
    // Given
    const s = {
      ...scope,
      items: [
        item,
        { ...item, id: "copy", decision: "duplicate", category: "ILF" },
      ],
    };
    // When
    const result = measure(s);
    // Then
    assert.equal(result.ready, false);
  });
  it("P10-38 Given a stale authority, when reserving, then expired prices prevent execution", () => {
    // Given
    const f = pool({ validUntil: 10 });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
  });
  it("P10-39 Given a consumed allowance, when reopening the pool, then an unresolved charge remains reserved", () => {
    // Given
    const f = pool({ ...credit, included: 0 });
    f.db.dispatch(req);
    const g = pool({ ...credit, included: 0 }, f.dir);
    // When
    const result = g.db.balance();
    // Then
    assert.equal(result.cash, 50);
    assert.equal(result.pending, 1);
  });
  it("P10-40 Given a late settlement, when approval is missing, then no reservation is released", () => {
    // Given
    const f = pool({ ...credit, included: 0 });
    f.db.dispatch(req);
    // When
    const result = () => f.db.settle("A", 0, null, b);
    // Then
    assert.throws(result);
    assert.equal(f.db.balance().cash, 50);
  });
  it("P10-41 Given a new price window before reset, when changing the period identifier, then allowance cannot be reused", () => {
    // Given
    const f = pool();
    f.db.dispatch(req);
    f.config.period = "second";
    // When
    const result = f.db.dispatch({ ...req, id: "B" });
    // Then
    assert.equal(result.status, "held");
  });
  it("P10-42 Given a paused worker, when an old milestone is replayed, then the stalled count is preserved", () => {
    // Given
    const f = pool(credit);
    f.db.dispatch(req);
    f.db.settle("A", 0, "one", a);
    f.db.dispatch({ ...req, id: "B" });
    // When
    const result = f.db.settle("B", 50, "one", a);
    // Then
    assert.equal(result.stall, 1);
  });
  it("P10-43 Given a short stage budget, when a task would exceed that stage, then no action starts", () => {
    // Given
    const f = pool({ stageLimits: { ...limits, tokens: 0 } });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
  });
  it("P10-44 Given a changed price after commitment, when the worker rechecks before a call, then a stale forecast never sends", () => {
    // Given
    const f = pool();
    let n = 0;
    f.port.policy = () => ({ ...policy, unitCents: ++n });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "pending");
    assert.equal(f.state.calls, 0);
  });
  it("P10-45 Given a private margin, when calculating sensitivity, then margin and markup yield independent values", () => {
    // Given
    const input = { cost: "10", points: 10, currency: "USD" };
    // When
    const result = ["margin", "markup"].map(
      (kind) =>
        internalEstimate({ ...input, adjustment: { kind, bps: 2000 } })
          .adjusted,
    );
    // Then
    assert.deepEqual(result, ["125.00", "120.00"]);
  });
  it("P10-46 Given a partial issue with unanswered questions about core scope, when issuing, then an explicit exclusion decision is required", () => {
    // Given
    const f = setup();
    f.decide({ ...rate, terms: { ...terms, excludeOpen: false } });
    f.approve();
    // When
    const result = () => f.session.issue();
    // Then
    assert.throws(result);
  });
});
const flow = {
  source: "flow",
  reference: "search",
  phase: "core",
  channel: "web",
  validated: true,
  functions: [
    {
      id: "search",
      name: "Find reservation",
      kind: "lookup",
      assumption: "No computation",
    },
  ],
};
describe("commerce cases from 47", () => {
  it("P10-47 Given validated flows from two clients, when preparing an inventory, then shared inquiries await review", () => {
    // Given
    const inputs = [flow, { ...flow, channel: "mobile" }];
    // When
    const result = api.suggestInventory(inputs);
    // Then
    assert.ok(
      result.every(
        (x) => x.shared && x.category === "EQ" && x.decision === "pending",
      ),
    );
  });
  it("P10-48 Given a payment plan with recurring service, when summing installments, then only one-time charges enter the total", () => {
    // Given
    const f = setup();
    const extras = [
      { name: "Hosting", kind: "recurring", period: "month", amount: "15.00" },
      { name: "Transfer", kind: "one-time", period: null, amount: "1.00" },
    ];
    // When
    const result = f.decide({ ...rate, terms: { ...terms, extras } });
    // Then
    assert.equal(result.price.total, "27.13");
  });
  it("P10-49 Given a commercial update without fresh presentation, when changing the rate, then cached confirmation fails", () => {
    // Given
    const f = setup();
    const prev = f.session.present();
    f.session.decide(prev.binding, rate, a);
    // When
    const result = () => f.session.decide(prev.binding, rate, a);
    // Then
    assert.throws(result);
  });
  it("P10-50 Given a public CLI request, when measuring a synthetic scope, then output contains only the safe inventory", () => {
    // Given
    const input = JSON.stringify(scope);
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "measure"], {
      input,
      encoding: "utf8",
    });
    // Then
    assert.equal(JSON.parse(result.stdout).points, 13);
    assert.doesNotMatch(result.stdout, /staffing|harbor/i);
  });
  it("P10-51 Given a task without cash approval, when requesting an overage, then its forecast stays visible but no effect occurs", () => {
    // Given
    const f = pool({ included: 0, ceiling: 100 });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.db.forecast(req).cash, 50);
    assert.equal(f.state.calls, 0);
  });
  it("P10-52 Given a single excessive approval increase, when requesting dispatch, then the default block size is enforced", () => {
    // Given
    const f = pool({ ...credit, ceiling: 5001 });
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "held");
  });
});
describe("commerce cases from 53", () => {
  it("P10-53 Given an expiring approval, when the last verification crosses the deadline, then the reservation remains pending without an effect", () => {
    // Given
    const f = pool(credit);
    let calls = 0;
    f.port.verify = () => {
      if (++calls === 2) f.state.now = 100;
      return true;
    };
    // When
    const result = f.db.dispatch(req);
    // Then
    assert.equal(result.status, "pending");
    assert.equal(f.state.calls, 0);
    assert.equal(f.db.balance().pending, 1);
  });
  it("P10-54 Given withdrawn pricing access, when preview verification changes the grant, then the previous price stays private", () => {
    // Given
    const { auth } = setup();
    let withdraw = false;
    const session = openOffer(scope, {
      current: () => ({ ...auth }),
      verify: () => {
        if (withdraw) auth.granted = false;
        return true;
      },
    });
    session.decide(session.present().binding, rate, a);
    withdraw = true;
    // When
    const result = () => session.preview();
    // Then
    assert.throws(result, /Scope changed/);
  });
});
