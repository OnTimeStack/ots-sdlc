// The observer runs outside editor processes. Clients cannot submit completions.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  verify,
} from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { join, isAbsolute, sep } from "node:path";
import { homedir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import {
  experiencePlan,
  experienceReport,
  confirmExperience,
} from "../dist/domain/experience.js";
import { z } from "zod";
import {
  bindPreview,
  collectorConfig,
  collectBrowser,
  mergeBrowser,
  readerSessions,
} from "./browser-collector.mjs";
import { checkBrowserArchive } from "../dist/adapters/browser-evidence.js";
import { restricted, outsideGit, identify } from "../dist/adapters/local.js";
import {
  checkoutContent,
  govern,
  lookup,
} from "../dist/adapters/governance.js";
import { challengers, planners } from "../dist/domain/refinement.js";
import { specialistPlan } from "../dist/domain/review.js";
import { key, digest } from "../dist/domain/workflow.js";
import {
  verifySpecialists,
  verifyCheckoutReview,
} from "../dist/adapters/specialist-proof.js";
import { parseIntegerMessage } from "../dist/adapters/projection.js";
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const nonce = () => randomBytes(32).toString("hex");
const summary = z
  .string()
  .trim()
  .min(12)
  .max(700)
  .regex(/^[ -~]+$/);
const decision = z.strictObject({ input: digest, summary, reference: digest });
const prototype = decision.extend({
  experience: experiencePlan,
  outcome: z.enum(["validated", "declined"]),
});
const test = z.strictObject({
  candidate: digest,
  receipt: digest,
  experience: z.unknown(),
  roles: z.strictObject(
    Object.fromEntries(
      specialistPlan.slice(0, -1).map(({ role }) => [role, summary]),
    ),
  ),
});
import { phaseGate, integrationGate } from "../plugins/opencode/client-contract.js";
const permission = z.strictObject({
  client: z
    .enum(["opencode", "codex", "claude", "antigravity", "grok"])
    .optional(),
  version: z.literal(1),
  mode: z.enum(["trial", "registered"]),
  root: z.string().refine(isAbsolute),
  checkout: digest,
  task: key,
  author: key,
  pin: digest,
  worker: digest,
  collector: digest.optional(),
  goal: summary,
  expires: z.int().positive(),
  limit: z
    .int()
    .min(challengers.length + planners.length + specialistPlan.length)
    .max(130),
  approvedLocalOnly: z.literal(true),
  publicKey: z.string().length(60),
});
const text = z
  .string()
  .trim()
  .min(12)
  .max(500)
  .refine((v) => !/[\x00-\x1f]/.test(v));
const outcome = z.strictObject({
  id: digest,
  phase: key,
  role: key,
  finding: text,
  action: text,
  check: text,
  verdict: z.enum(["pass", "blocked"]),
});
function ensure(condition) {
  if (!condition) throw Error("Supervision held");
}
function read(file) {
  restricted(file);
  ensure(lstatSync(file).size <= 524288);
  return readFileSync(file, "utf8");
}
function load(file) {
  return parseIntegerMessage(read(file));
}
function save(file, data) {
  const temp = file + "." + nonce();
  writeFileSync(temp, JSON.stringify(data) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(temp, file);
}
const home = join(homedir(), ".local/share/ots-sdlc/supervision");
const active = () => ({ authorized: false, externalAction: false });
function observe(executable, input) {
  const start = Date.now();
  const result = spawnSync(executable, [], {
    input: JSON.stringify(input),
    cwd: "/",
    env: { PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },
    timeout: 90000,
    killSignal: "SIGKILL",
    maxBuffer: 16384,
    encoding: "utf8",
  });
  const end = Date.now();
  ensure(
    !result.error &&
      result.status === 0 &&
      !result.signal &&
      result.pid > 0 &&
      end > start,
  );
  const answer = outcome.parse(parseIntegerMessage(result.stdout));
  ensure(
    answer.id === input.id &&
      answer.phase === input.phase &&
      answer.role === input.role,
  );
  const { finding, action, check } = answer;
  ensure(
    new Set([finding, action, check].map((v) => v.toLowerCase())).size === 3,
  );
  const output = hash([finding, action, check]);
  const receipt = hash([
    input.id,
    output,
    start,
    end,
    result.pid,
    result.status,
  ]);
  const row = {
    role: input.role,
    phase: input.phase,
    agent: "worker-" + input.id,
    context: hash(input),
    receipt,
    output,
    start,
    end,
    result: answer.verdict,
  };
  return { row, answer, pid: result.pid };
}
function archive(secret, scope, data) {
  return sign(
    null,
    Buffer.from("ots-observer-v1\n" + scope + "\n" + JSON.stringify(data)),
    secret,
  ).toString("base64url");
}
function signed(key, body) {
  const payload = JSON.stringify(body);
  return {
    payload,
    signature: sign(
      null,
      Buffer.from("ots-specialists-v1\n" + payload),
      key,
    ).toString("base64url"),
  };
}
const printable = (v) => v.replace(/[^ -~]/g, " ").slice(0, 220);
function requireWorker(p) {
  const exe = join(home, "workers", p.worker);
  restricted(exe);
  const stat = lstatSync(exe);
  ensure(stat.mode & 0o100 && stat.size < 16777216);
  ensure(
    createHash("sha256").update(readFileSync(exe)).digest("hex") === p.worker,
  );
  return exe;
}
let operatorKey;
async function cycle(dir) {
  const file = (name) => join(dir, name + ".json");
  const get = (name) => load(file(name));
  const put = (name, v) => save(file(name), v);
  const has = (name) => existsSync(file(name));
  const grant = get("grant");
  const p = permission.parse(grant);
  const stamp = hash(grant);
  ensure(dir === join(home, stamp));
  const { task, pin, author, checkout, publicKey } = p;
  const trial = p.mode === "trial";
  ensure(
    !home.startsWith(p.root + sep) &&
      !p.root.startsWith(home) &&
      p.root !== "/",
  );
  process.chdir(p.root);
  // The trusted launcher opens a private descriptor. Never send it to a worker.
  const secret = trial
    ? createPrivateKey(read(join(dir, "signer.pem")))
    : (operatorKey ??= createPrivateKey(readFileSync(0)));
  ensure(
    secret.asymmetricKeyType === "ed25519" &&
      createPublicKey(secret)
        .export({ type: "spki", format: "der" })
        .toString("base64") === publicKey,
  );
  const check = () => {
    ensure(
      hash(get("grant")) === stamp &&
        Date.now() < p.expires &&
        hash(identify(p.root)) === checkout,
    );
    const r = lookup(checkout);
    const a = r?.specialists;
    if (trial) ensure(!r);
    else
      ensure(
        a?.supervisor === stamp &&
          a.task === task &&
          a.pin === pin &&
          a.author === author &&
          a.publicKey === publicKey,
      );
    return r;
  };
  const reg = check();
  const raw = checkoutContent();
  const revision = trial ? raw : (await govern("inspect")).candidate;
  digest.parse(revision);
  const { signature, ...state } = has("ledger")
    ? get("ledger")
    : { stamp, base: revision, records: [], pending: null };
  if (has("ledger")) {
    ensure(
      typeof signature === "string" &&
        verify(
          null,
          Buffer.from("ots-observer-v1\nledger\n" + JSON.stringify(state)),
          createPublicKey(secret),
          Buffer.from(signature, "base64url"),
        ),
    );
  } else ensure(!has("proof") && !has("status"));
  const commit = () =>
    put("ledger", { ...state, signature: archive(secret, "ledger", state) });
  ensure(
    state.stamp === stamp &&
      !state.pending &&
      (trial || reg.specialists.base === state.base),
  );
  const { base } = state;
  const binding = {
    scope: "checkout",
    repository: trial ? hash(["trial", checkout]) : checkout,
    base,
    task,
    pin,
    author,
  };
  const inputs = {};
  const accept = (name, schema) => {
    const data = get(name);
    inputs[name] = data;
    return schema.parse(data);
  };
  const fresh = () => {
    const current = check();
    ensure(
      hash(current ?? null) === hash(reg ?? null) && raw === checkoutContent(),
    );
    for (const [k, v] of Object.entries(inputs))
      ensure(hash(get(k)) === hash(v));
    requireWorker(p);
  };
  function status(stage, more = {}) {
    const result = {
      ...active(),
      stage,
      trial,
      revision,
      executions: state.records.length,
      ...more,
    };
    put("status", result);
    return result;
  }
  function run(phase, roles, facts) {
    return roles.map(({ role, focus, context }) => {
      const job = { phase, role, focus: focus ?? context, facts: facts(role) };
      const ref = hash([
        stamp,
        phase === "review" ? revision : base,
        inputs,
        job,
      ]);
      const cached = state.records.find((r) => r.ref === ref);
      if (cached) {
        ensure(cached.row.result === "pass");
        return cached;
      }
      ensure(state.records.length < p.limit);
      fresh();
      const input = { ...job, id: nonce() };
      state.pending = { ref, id: input.id, phase, role };
      commit();
      const result = { ref, ...observe(requireWorker(p), input) };
      fresh();
      state.records.push(result);
      state.pending = null;
      commit();
      ensure(result.row.result === "pass");
      return result;
    });
  }
  // Legacy grants identify only the pinned worker. A client-bound grant
  // additionally enforces portable coverage before issuing any phase result.
  function coverage(phase, candidate, results, beforeIntegration = false) {
    if (!p.client) return;
    const records = results.map(({ row }) => ({
      agent: "ots-" + phase + "-" + row.role,
      sessionID: row.agent,
      model: "pinned-worker/" + p.worker,
      revision: candidate,
      started: row.start,
      completed: row.end,
      digest: row.output,
      observed: row.phase === phase && row.result === "pass",
    }));
    const gate = beforeIntegration
      ? integrationGate(p.client, candidate, records)
      : phaseGate(p.client, phase, candidate, records);
    ensure(gate.pass);
  }
  if (!state.preparation) ensure(revision === base);
  const first = run("discovery", challengers, () => p.goal);
  coverage("discovery", base, first);
  const discovery = hash(first);
  if (!has("choice")) return status("choice", { discovery });
  const choice = accept("choice", decision);
  ensure(choice.input === discovery);
  // The selected direction is authoritative. An earlier suggestion may have been rejected.
  const second = run("planning", planners, () =>
    [p.goal, "Selected direction", choice.summary].join("\n"),
  );
  coverage("planning", base, second);
  const planning = hash(second);
  if (!has("prototype")) return status("prototype", { planning });
  const demo = accept("prototype", prototype);
  ensure(demo.input === planning);
  const webPlan =
    demo.experience.surface === "ui" &&
    demo.experience.website.kind === "website"
      ? demo.experience.website
      : null;
  let config;
  if (webPlan) {
    config = accept("collector", collectorConfig);
    ensure(p.collector === hash(inputs.collector));
    bindPreview(config, webPlan);
  } else ensure(!p.collector);
  const basis = hash(inputs);
  const rows = [...first, ...second].map((r) => r.row);
  const issue = (stage, revision, verification, report = null) => {
    fresh();
    const issued = Date.now();
    const envelope = signed(secret, {
      ...binding,
      stage,
      revision,
      verification,
      version: 1,
      source: "observed",
      access: "read-only",
      isolated: true,
      grants: true,
      surface: demo.experience.surface,
      websiteScope:
        demo.experience.surface === "ui"
          ? demo.experience.website.kind
          : "non-ui",
      experiencePlan: hash(demo.experience),
      experienceReport: report ? hash(report) : null,
      choice: hash(choice),
      prototype: demo.outcome,
      planning: hash([planning, demo]),
      issued,
      expires: Math.min(p.expires, issued + 86400000),
      rows,
    });
    ensure(
      verifySpecialists(
        publicKey,
        envelope,
        { ...binding, revision, verification },
        stage,
      ),
    );
    return envelope;
  };
  if (!state.preparation) {
    ensure(revision === base);
    state.preparation = issue("prepare", base, basis);
    state.basis = basis;
    commit();
  }
  const preparation = state.preparation;
  ensure(
    state.basis === basis &&
      verifySpecialists(
        publicKey,
        preparation,
        { ...binding, revision: base, verification: basis },
        "prepare",
      ),
  );
  const publish = (review) => {
    fresh();
    if (review && inputs.browser) checkBrowserArchive(dir, inputs.browser);
    const data = {
      stamp,
      preparation,
      review,
      inputs: Object.fromEntries(
        Object.entries(inputs).map(([k, v]) => [k, hash(v)]),
      ),
    };
    put("proof", { ...data, signature: archive(secret, "proof", data) });
  };
  if (!has("verification") || get("verification").candidate !== revision) {
    publish(null);
    return status("verification", { basis });
  }
  const tests = accept("verification", test);
  const native = webPlan
    ? tests.experience
    : experienceReport.parse(tests.experience);
  ensure(
    tests.receipt ===
      hash({
        candidate: revision,
        roles: tests.roles,
        plan: hash(demo.experience),
        experience: native,
      }),
  );
  // The host publishes two records. Their order cannot grant authority.
  if (
    !trial &&
    (reg.verified?.candidate !== revision ||
      reg.verified.receipt !== tests.receipt)
  ) {
    publish(null);
    return status("verification", { basis });
  }
  ensure(
    new Set(Object.values(tests.roles)).size === specialistPlan.length - 1,
  );
  let merged = native;
  if (webPlan) {
    let sessions;
    try {
      sessions = readerSessions(native, config.reader.additionalScenarios, revision);
    } catch {
      publish(null);
      return status("browser-held", { basis });
    }
    // A current native test feed triggers collection. Reject measurements supplied by an editor.
    if (state.browser?.candidate !== revision || state.browser.sessions !== hash(sessions)) {
      publish(null);
      status("collecting", { basis });
      const snapshot = () => {
        fresh();
        return revision;
      };
      const result = await collectBrowser({
        dir,
        config,
        web: webPlan,
        candidate: revision,
        snapshot,
      });
      fresh();
      result.readerSessions = sessions;
      checkBrowserArchive(dir, result);
      put("browser", result);
      state.browser = { candidate: revision, digest: hash(result), sessions: hash(sessions) };
      commit();
    }
    const observed = get("browser");
    ensure(
      hash(observed) === state.browser.digest &&
        observed.candidate === revision,
    );
    checkBrowserArchive(dir, observed);
    inputs.browser = observed;
    merged = mergeBrowser(native, observed, config.reader.additionalScenarios);
  }
  let experience;
  try {
    experience = confirmExperience(demo.experience, revision, merged);
  } catch (error) {
    if (!webPlan) throw error;
    publish(null);
    return status("browser-held", { basis });
  }
  const scope = hash([revision, tests, experience]);
  if (!state.final || state.final.scope !== scope) {
    // Do not consume a partial budget on a repair that cannot reach integration.
    ensure(state.records.length + specialistPlan.length <= p.limit);
    const reviewers = run("review", specialistPlan.slice(0, -1), (role) => {
      const plan = demo.experience;
      const focus =
        plan.surface === "ui"
          ? {
              ux: [plan.journey, plan.adaptation].join(" "),
              platform: plan.adaptation,
              "design-system": plan.system,
              accessibility: plan.accessibility,
              i18n: plan.locales,
            }[role]
          : plan.reason;
      const web = plan.surface === "ui" ? plan.website : null;
      const details = [];
      if (
        web?.kind === "website" &&
        ["platform", "qa", "security", "documentation", "ux", "i18n", "accessibility"].includes(
          role,
        )
      ) {
        const scopes = [
          ...new Set(web.pages.map((item) => item.visibility)),
        ].join(", ");
        details.push(
          "Website groups: " + web.pages.length + ". Exposure: " + scopes + ".",
        );
        if (role === "accessibility")
          details.push(
            "Firefox ESR and Orca observed Tab focus and spoken labels on two controls per preview. Check remaining assistive scenarios independently.",
          );
        if (role === "qa")
          details.push(
            "Lighthouse " +
              web.version +
              " thresholds: " +
              JSON.stringify(web.budgets) +
              ". Three runs per device profile and page. Lowest performance median by profile (mobile, desktop): " +
              ["mobile", "desktop"]
                .map((profile) =>
                  Math.min(
                    ...experience.website.pages.map(
                      (page) =>
                        page.runs
                          .filter((r) => r.profile === profile)
                          .map((r) => r.performance)
                          .sort((a, b) => a - b)[1],
                    ),
                  ),
                )
                .join(", ") +
              ".",
          );
      }
      return [focus, ...details, tests.roles[role]].filter(Boolean).join("\n");
    });
    coverage("review", revision, reviewers, true);
    const completed = Math.max(...reviewers.map(({ row }) => row.end));
    if (Date.now() === completed) await delay(1);
    ensure(Date.now() > completed);
    const last = run("review", specialistPlan.slice(-1), () =>
      [
        p.goal,
        ...reviewers.map(
          (r) =>
            r.row.role +
            ": " +
            printable(r.answer.finding) +
            " " +
            printable(r.answer.action),
        ),
      ].join("\n"),
    );
    coverage("review", revision, [...reviewers, ...last]);
    rows.push(...[...reviewers, ...last].map((r) => r.row));
    state.final = {
      scope,
      review: issue("review", revision, tests.receipt, experience),
    };
    commit();
  }
  const { review } = state.final;
  ensure(
    verifyCheckoutReview(publicKey, preparation, review, {
      ...binding,
      revision,
      verification: tests.receipt,
    }),
  );
  publish(review);
  return status("reviewed", { basis });
}
async function tick(dir) {
  restricted(home, true);
  restricted(join(home, "workers"), true);
  restricted(dir, true);
  outsideGit(dir);
  const lock = join(dir, "running");
  mkdirSync(lock, { mode: 0o700 });
  try {
    try {
      return await cycle(dir);
    } catch {
      if (existsSync(join(dir, "proof.json")))
        unlinkSync(join(dir, "proof.json"));
      const failure = { ...active(), stage: "held" };
      save(join(dir, "status.json"), failure);
      return failure;
    }
  } finally {
    rmdirSync(lock);
  }
}
if (import.meta.main) {
  try {
    const [mode, instance] = process.argv.slice(2);
    ensure(process.argv.length === 4 && ["once", "watch"].includes(mode));
    const dir = join(home, digest.parse(instance));
    let last = "";
    do {
      const report = await tick(dir);
      const out = JSON.stringify(report);
      if (last !== out) console.log(out);
      last = out;
      if (report.stage === "held") throw Error();
      if (mode !== "watch") {
        if (report.stage === "browser-held") process.exitCode = 2;
        break;
      }
      await delay(3000);
    } while (true);
  } catch {
    console.error(
      "Supervisor held. Check the private grant, worker and pending activity before retrying.",
    );
    process.exitCode = 2;
  }
}
