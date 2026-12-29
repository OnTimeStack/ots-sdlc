// Private operator command. Never register this as a tool for the model.
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  lstatSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { join, isAbsolute } from "node:path";
import { homedir } from "node:os";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const digest = (data) => hash(JSON.stringify(data));
const validId = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const maximum = 50_000_000;
function check(ok) {
  if (!ok) throw Error("Native renewal unavailable");
}
function inspect(path, directory = false) {
  const stat = lstatSync(path);
  check(
    realpathSync(path) === path &&
      stat.uid === process.getuid() &&
      !(stat.mode & 0o077) &&
      (directory
        ? stat.isDirectory()
        : stat.isFile() && stat.nlink === 1 && stat.size <= 8388608),
  );
}
function read(path) {
  inspect(path);
  return readFileSync(path, "utf8");
}
function create(path, text) {
  writeFileSync(path, text, { flag: "wx", mode: 0o600, flush: true });
}
function replace(path, before, after) {
  const temp = path + "." + randomUUID();
  check(Buffer.byteLength(after) <= 8388608);
  create(temp, after);
  try {
    check(read(path) === before);
    renameSync(temp, path);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}
function ledger(root, budget, workspace) {
  check(validId(budget));
  const dir = join(root, budget);
  inspect(dir, true);
  const file = join(dir, "ledger.json");
  const raw = read(file);
  const { data, checksum } = JSON.parse(raw);
  check(
    checksum === digest(data) &&
      data.budget === budget &&
      data.project === hash(workspace) &&
      positive(data.limit) &&
      data.limit <= maximum &&
      data.included === 0 &&
      Array.isArray(data.claims) &&
      data.claims.length > 0,
  );
  const ids = new Set();
  let total = 0;
  for (const claim of data.claims) {
    check(validId(claim.id) && !ids.has(claim.id) && positive(claim.amount));
    ids.add(claim.id);
    total += claim.amount;
  }
  check(total === data.paidMicroUSD && total <= data.limit);
  return { file, dir, raw, data, checksum };
}
function verifyChain(dir, receipt, baseline, history, prior, current, used) {
  // Bind subsequent requests to the same closed blocks and cumulative baseline.
  const earlier = readdirSync(dir)
    .filter((n) => /^renewal-\d+\.json$/.test(n) && join(dir, n) !== receipt)
    .map((n) => Number(n.slice(8, -5)))
    .sort((a, b) => a - b);
  let expected = baseline.cumulative;
  let parent = null;

  for (const before of earlier) {
    const raw = read(join(dir, "renewal-" + before + ".json"));
    const { record, checksum } = JSON.parse(raw);
    check(
      digest(record) === checksum &&
        record.plan.parent === parent &&
        record.plan.baseline === digest(baseline) &&
        before + prior === expected &&
        record.plan.current === expected &&
        positive(record.plan.proposed) &&
        record.plan.proposed > expected &&
        record.plan.prior === prior &&
        digest(record.plan.history) === digest(history) &&
        digest(record.plan) === record.preview &&
        validId(record.reference) &&
        !used.has(record.reference),
    );
    used.add(record.reference);
    expected = record.plan.proposed;
    parent = checksum;
  }
  check(expected === current);
  return parent;
}
function prepare(root, grant, policy, input) {
  const { current, proposed } = input;
  const baseline = JSON.parse(
    read(join(root, grant.budget, "renewal-baseline.json")),
  );
  const { closed } = baseline;
  check(
    baseline.budget === grant.budget &&
      positive(baseline.initial) &&
      positive(baseline.cumulative),
  );
  check(
    Array.isArray(closed) &&
      closed.length <= 100 &&
      new Set(closed).size === closed.length &&
      !closed.includes(grant.budget) &&
      positive(current) &&
      positive(proposed) &&
      proposed > current &&
      proposed - current <= maximum &&
      positive(grant.limit) &&
      positive(grant.expires) &&
      Date.now() < grant.expires &&
      isAbsolute(grant.directory) &&
      realpathSync(grant.directory) === grant.directory,
  );
  let prior = 0;
  const used = new Set();
  const history = [];
  for (const id of closed) {
    const old = ledger(root, id, grant.directory);
    const path = join(old.dir, "renewal-baseline.json");
    if (lstatSync(path, { throwIfNoEntry: false })) {
      const anchor = JSON.parse(read(path));
      check(
        anchor.budget === id &&
          positive(anchor.initial) &&
          anchor.initial + prior === anchor.cumulative &&
          digest(anchor.closed) === digest(closed.slice(0, history.length)),
      );
      verifyChain(
        old.dir,
        null,
        anchor,
        history,
        prior,
        prior + old.data.limit,
        used,
      );
    } else {
      check(!Object.hasOwn(JSON.parse(old.raw), "renewal"));
      check(!readdirSync(old.dir).some((name) => name.startsWith("renewal-")));
    }
    prior += old.data.limit;
    history.push(old.checksum);
  }
  const limit = proposed - prior;
  check(
    current === prior + grant.limit &&
      limit <= maximum &&
      baseline.initial + prior === baseline.cumulative,
  );
  const active = ledger(root, grant.budget, grant.directory);
  const { dir, data } = active;
  const receipt = join(dir, "renewal-" + grant.limit + ".json");
  const previous = { ...data, limit: grant.limit };
  check(
    data.paidMicroUSD <= previous.limit &&
      [grant.limit, limit].includes(data.limit),
  );
  const next = { ...data, limit };
  const plan = {
    baseline: digest(baseline),
    current,
    proposed,
    prior,
    history,
    policy: hash(policy),
    previous: digest(previous),
    next: digest(next),
  };
  plan.parent = verifyChain(
    dir,
    receipt,
    baseline,
    history,
    prior,
    current,
    used,
  );
  if (input.reference !== undefined) check(!used.has(input.reference));
  return { active, receipt, plan, next, preview: digest(plan) };
}

export function renew(mode, input) {
  const root = join(homedir(), ".local/share/ots-sdlc/native-budget");
  const path = join(homedir(), ".config/ots-sdlc/opencode-models.json");
  inspect(root, true);
  inspect(join(homedir(), ".config/ots-sdlc"), true);
  const policy = read(path);
  const { version, native: grant } = JSON.parse(policy);
  check(
    version === 1 &&
      validId(grant.budget) &&
      ["preview", "apply"].includes(mode),
  );
  const lock = join(root, grant.budget + ".lock");
  if (mode === "apply") create(lock, "");
  try {
    const { active, plan, next, preview, receipt } = prepare(
      root,
      grant,
      policy,
      input,
    );
    const info = {
      current: plan.current,
      proposed: plan.proposed,
      unit: "microUSD",
      closedLimits: plan.prior,
      activeReserved: active.data.paidMicroUSD,
      activeLimit: grant.limit,
      available: grant.limit - active.data.paidMicroUSD,
      preview,
    };
    if (mode === "preview") return { applied: false, ...info };
    // The trusted operator holds the original human authorization out of band.
    check(
      input.preview === preview &&
        input.confirmed === plan.proposed &&
        validId(input.reference) &&
        read(path) === policy,
    );
    const record = { plan, preview, reference: input.reference };
    const checksum = digest(record);
    const receiptText = JSON.stringify({ record, checksum });
    // The ledger switch also commits the pending receipt digest. A failure
    // before this switch cannot strand a receipt against an outdated ledger.
    if (active.data.limit === grant.limit) {
      check(!lstatSync(receipt, { throwIfNoEntry: false }));
      replace(
        active.file,
        active.raw,
        JSON.stringify({ data: next, checksum: plan.next, renewal: checksum }),
      );
    } else {
      check(JSON.parse(active.raw).renewal === checksum);
    }
    if (lstatSync(receipt, { throwIfNoEntry: false }))
      check(read(receipt) === receiptText);
    else {
      const temp = receipt + "." + randomUUID();
      create(temp, receiptText);
      renameSync(temp, receipt);
    }
    check(
      Date.now() < grant.expires &&
        ledger(root, grant.budget, grant.directory).checksum === plan.next,
    );
    const updated = JSON.parse(policy);
    updated.native.limit = next.limit;
    replace(path, policy, JSON.stringify(updated, null, 2) + "\n");
    return {
      applied: true,
      ...info,
      activeLimit: next.limit,
      available: next.limit - active.data.paidMicroUSD,
    };
  } finally {
    if (mode === "apply") unlinkSync(lock);
  }
}
if (import.meta.main) {
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    console.log(JSON.stringify(renew(process.argv[2], input)));
  } catch {
    console.error(
      process.argv[2] === "apply"
        ? "Renewal incomplete. Pause inference and reconcile the policy, lock, ledger and receipt before retrying."
        : "Preview unavailable. Check the private baseline, active grant and cumulative limits.",
    );
    process.exitCode = 1;
  }
}
