// Dependency-free so the signed range action can load this source on Node 24.
import { createPublicKey, verify } from "node:crypto";
type Binding = {
  scope: "checkout" | "github" | "range";
  repository: string;
  revision: string;
  base: string;
  task?: string;
  pin?: string;
  author?: string;
  verification?: string;
};
const experienceRoles = ["ux", "design-system", "accessibility", "i18n"];
const roles = ["product", "technology", "engineering", ...experienceRoles];
const reviewers = [
  "architecture",
  "documentation",
  "agent-guidance",
  "security",
  "qa",
  "platform",
  ...experienceRoles,
  "integration",
];
const preparationCount = roles.length * 2;
const totalCount = preparationCount + reviewers.length;
const hash = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const id = (v: unknown) =>
  typeof v === "string" && /^[a-z0-9][a-z0-9_.-]{0,95}$/i.test(v);
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const batchFields = new Set([
  "version",
  "source",
  "access",
  "isolated",
  "grants",
  "task",
  "author",
  "pin",
  "verification",
  "stage",
  "scope",
  "repository",
  "revision",
  "base",
  "surface",
  "websiteScope",
  "experiencePlan",
  "experienceReport",
  "choice",
  "prototype",
  "planning",
  "issued",
  "expires",
  "rows",
]);
const rowFields = new Set([
  "phase",
  "role",
  "agent",
  "context",
  "receipt",
  "output",
  "start",
  "end",
  "result",
]);
function exact(value: Record<string, unknown>, fields: Set<string>) {
  const keys = Object.keys(value);
  return keys.length === fields.size && keys.every((k) => fields.has(k));
}

// A supervisor signs one batch after independently observing each completion.
// The proof cannot choose the trusted key or the expected revision.
export function verifySpecialists(
  publicKey: unknown,
  proof: unknown,
  expected: Binding,
  stage: "prepare" | "review",
) {
  try {
    if (
      !object(proof) ||
      Object.keys(proof).length !== 2 ||
      typeof publicKey !== "string" ||
      publicKey.length !== 60
    )
      return false;
    const { payload, signature } = proof;
    if (
      typeof payload !== "string" ||
      Buffer.byteLength(payload) > 16384 ||
      typeof signature !== "string" ||
      signature.length !== 86
    )
      return false;
    const key = createPublicKey({
      key: Buffer.from(publicKey, "base64"),
      format: "der",
      type: "spki",
    });
    const sig = Buffer.from(signature, "base64url");
    if (
      key.asymmetricKeyType !== "ed25519" ||
      key.export({ format: "der", type: "spki" }).toString("base64") !==
        publicKey ||
      sig.toString("base64url") !== signature ||
      !verify(null, Buffer.from("ots-specialists-v1\n" + payload), key, sig)
    )
      return false;
    const b: unknown = JSON.parse(payload);
    const now = Date.now();
    if (
      !object(b) ||
      !exact(b, batchFields) ||
      JSON.stringify(b) !== payload ||
      b.version !== 1 ||
      b.source !== "observed" ||
      b.access !== "read-only" ||
      b.isolated !== true ||
      b.grants !== true ||
      b.stage !== stage ||
      !id(b.task) ||
      !id(b.author) ||
      !hash(b.pin) ||
      (b.surface !== "ui" && b.surface !== "non-ui") ||
      (b.surface === "ui"
        ? b.websiteScope !== "non-web" && b.websiteScope !== "website"
        : b.websiteScope !== "non-ui") ||
      !hash(b.experiencePlan) ||
      (stage === "prepare"
        ? b.experienceReport !== null
        : !hash(b.experienceReport)) ||
      !hash(b.choice) ||
      !hash(b.planning) ||
      !hash(b.verification) ||
      (b.prototype !== "declined" && b.prototype !== "validated") ||
      !time(b.issued) ||
      !time(b.expires) ||
      b.issued > now ||
      b.expires <= now ||
      b.expires - b.issued > 86400000 ||
      Object.entries(expected).some(
        ([k, v]) => v === undefined || b[k] !== v,
      ) ||
      !Array.isArray(b.rows) ||
      b.rows.length !== (stage === "prepare" ? preparationCount : totalCount)
    )
      return false;
    const used = new Set<string>();
    let previous = 0;
    for (const [index, row] of b.rows.entries()) {
      const phase =
        index < roles.length
          ? "discovery"
          : index < preparationCount
            ? "planning"
            : "review";
      const role =
        phase === "review"
          ? reviewers[index - preparationCount]
          : roles[index % roles.length];
      if (
        index === roles.length ||
        index === preparationCount ||
        index === totalCount - 1
      )
        previous = Math.max(...b.rows.slice(0, index).map((r) => r.end));
      if (
        !object(row) ||
        !exact(row, rowFields) ||
        row.phase !== phase ||
        row.role !== role ||
        row.result !== "pass" ||
        !id(row.agent) ||
        !time(row.start) ||
        !time(row.end) ||
        row.start < previous ||
        (role === "integration" && row.start === previous) ||
        row.end <= row.start ||
        row.end > b.issued ||
        !hash(row.receipt) ||
        !hash(row.output) ||
        !hash(row.context)
      )
        return false;
      const agent = String(row.agent).toLowerCase();
      if (agent === String(b.author).toLowerCase()) return false;
      for (const token of [
        phase + ":" + agent,
        String(row.receipt),
        String(row.context),
        String(row.output),
      ]) {
        if (used.has(token)) return false;
        used.add(token);
      }
    }
    return true;
  } catch {
    return false;
  }
}

// The trusted host supplies expectations independently from the envelopes.
export function verifyCheckoutReview(
  key: unknown,
  first: unknown,
  last: unknown,
  expected: Required<Binding>,
) {
  if (
    expected.scope !== "checkout" ||
    !hash(expected.repository) ||
    !hash(expected.revision) ||
    !hash(expected.base) ||
    !hash(expected.pin) ||
    !hash(expected.verification) ||
    !id(expected.task) ||
    !id(expected.author)
  )
    return false;
  const { verification, ...base } = expected;
  if (
    !verifySpecialists(
      key,
      first,
      { ...base, revision: base.base },
      "prepare",
    ) ||
    !verifySpecialists(key, last, expected, "review")
  )
    return false;
  const start = JSON.parse((first as { payload: string }).payload),
    end = JSON.parse((last as { payload: string }).payload);
  return (
    end.rows
      .slice(preparationCount)
      .every((row: { start: number }) => row.start >= start.issued) &&
    start.surface === end.surface &&
    start.websiteScope === end.websiteScope &&
    start.experiencePlan === end.experiencePlan &&
    start.choice === end.choice &&
    start.planning === end.planning &&
    start.prototype === end.prototype &&
    JSON.stringify(start.rows) ===
      JSON.stringify(end.rows.slice(0, preparationCount))
  );
}

// Run in a separate trusted policy checkout. Missing provider evidence is a hold.
if (import.meta.main) {
  try {
    const e = process.env;
    const repository = e.GITHUB_REPOSITORY_ID ?? "",
      revision = e.GITHUB_SHA ?? "",
      base = e.OTS_BASE ?? "";
    const expected: unknown = JSON.parse(e.OTS_SPECIALIST_BINDING ?? "");
    if (
      !object(expected) ||
      !exact(expected, new Set(["task", "author", "pin", "verification"])) ||
      !/^[1-9][0-9]{0,19}$/.test(repository) ||
      ![base, revision].every((v) => /^[a-f0-9]{40}$/.test(v)) ||
      !verifySpecialists(
        e.OTS_SPECIALIST_KEY,
        JSON.parse(e.OTS_SPECIALIST_PROOF ?? ""),
        { ...expected, scope: "github", repository, revision, base },
        "review",
      )
    )
      throw Error();
    console.log("Specialist execution verified");
  } catch {
    console.error("Missing or invalid specialist execution evidence");
    process.exitCode = 2;
  }
}
