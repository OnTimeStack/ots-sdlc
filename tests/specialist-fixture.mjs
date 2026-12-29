// Isolated test key only. Never enroll a fixture authority.
import { generateKeyPairSync, sign, createHash } from "node:crypto";
const hash = (v) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const experienceRoles = ["ux", "design-system", "accessibility", "i18n"];
export function specialistFixture(
  binding,
  keys = generateKeyPairSync("ed25519"),
  mutate = () => {},
) {
  const now = Date.now(),
    rows = [];
  for (const phase of ["discovery", "planning", "review"]) {
    if (phase === "review" && binding.stage === "prepare") break;
    for (const role of phase === "review"
      ? [
          "architecture",
          "documentation",
          "agent-guidance",
          "security",
          "qa",
          "platform",
          ...experienceRoles,
          "integration",
        ]
      : ["product", "technology", "engineering", ...experienceRoles]) {
      const id = (binding.task ?? "DEMO-01") + "-" + phase + "-" + role,
        start = now - 5000 + rows.length * 100;
      rows.push({
        phase,
        role,
        agent: role,
        context: hash(id + "context"),
        receipt: hash(id + "receipt"),
        output: hash(id + "output"),
        start,
        end: start + 60,
        result: "pass",
      });
    }
  }
  const body = {
    version: 1,
    source: "observed",
    access: "read-only",
    isolated: true,
    grants: true,
    task: "DEMO-01",
    author: "implementation",
    pin: hash("plan"),
    verification: hash("tests"),
    stage: "review",
    ...binding,
    surface: "ui",
    websiteScope: "website",
    experiencePlan: hash("synthetic spec"),
    experienceReport:
      binding.stage === "prepare"
        ? null
        : hash(["synthetic checks", binding.revision]),
    choice: hash("choice"),
    prototype: "validated",
    planning: hash("MVP"),
    issued: now - 100,
    expires: now + 300000,
    rows,
  };
  mutate(body);
  const payload = JSON.stringify(body);
  return {
    publicKey: keys.publicKey
      .export({ format: "der", type: "spki" })
      .toString("base64"),
    proof: {
      payload,
      signature: sign(
        null,
        Buffer.from("ots-specialists-v1\n" + payload),
        keys.privateKey,
      ).toString("base64url"),
    },
  };
}

export function preparedFixture(report, keys = generateKeyPairSync("ed25519")) {
  const binding = {
    scope: "checkout",
    repository: report.checkout,
    revision: report.candidate,
    base: report.candidate,
    task: "DEMO-01",
    pin: hash("plan"),
    author: "implementation",
  };
  const first = specialistFixture(
    { ...binding, stage: "prepare" },
    keys,
    (b) => {
      b.issued = b.rows.at(-1).end;
    },
  );
  const record = {
    publicKey: first.publicKey,
    base: binding.base,
    pin: binding.pin,
    task: binding.task,
    author: binding.author,
    preparation: first.proof,
    review: null,
  };
  return {
    record,
    review: (revision, verification, mutate) =>
      specialistFixture({ ...binding, revision, verification }, keys, (b) => {
        const prepared = JSON.parse(first.proof.payload).rows;
        b.rows.splice(0, prepared.length, ...prepared);
        mutate?.(b);
      }).proof,
  };
}
