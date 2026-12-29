import { it, describe, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verifyRange } from "../scripts/signed-range.mjs";
import { specialistFixture } from "./specialist-fixture.mjs";
const cwd = mkdtempSync(join(tmpdir(), "signed-test-"));
after(() => rmSync(cwd, { recursive: true, force: true }));
const { privateKey, publicKey: key } = generateKeyPairSync("ed25519");
const publicKey = key
  .export({ format: "der", type: "spki" })
  .toString("base64");
const env = {
  PATH: process.env.PATH,
  HOME: cwd,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
};
function git(...args) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.invalid",
      ...args,
    ],
    { cwd, env, encoding: "utf8" },
  ).trim();
}
git("init", "--template=", "-q", "-b", "main");
git("commit", "--allow-empty", "-qm", "Start");
const base = git("rev-parse", "HEAD");
mkdirSync(join(cwd, "docs"));
const write = (name, data) => writeFileSync(join(cwd, name), data);
write("test.mjs", "export {}");
const host = generateKeyPairSync("ed25519");
function specialists(head, task, keys = host, mutate) {
  return specialistFixture(
    { scope: "range", repository: "123", revision: head, base, task },
    keys,
    mutate,
  );
}
function pair({
  skip = true,
  mixed = false,
  path = "service.js",
  drift = false,
  missingUnit = false,
  link = false,
  task = "DEMO-01",
  parent = base,
} = {}) {
  git("read-tree", parent);
  let inventory = "{}";
  function commit(phase, waive) {
    const tree = git("write-tree");
    const digest = createHash("sha256").update(inventory).digest("hex");
    const data = JSON.stringify([
      waive ? "ots-skip-v1" : "ots-review-v1",
      "123",
      task,
      phase,
      parent,
      tree,
      digest,
    ]);
    const proof = sign(null, Buffer.from(data), privateKey).toString(
      "base64url",
    );
    parent = git(
      "commit-tree",
      tree,
      "-p",
      parent,
      "-m",
      "test: validate signed fixture",
      "-m",
      "OTS-Review: " +
        task +
        " " +
        phase +
        (waive ? "-skipped" : "") +
        " " +
        proof,
    );
  }
  const name = "docs/" + task + ".json";
  write(
    name,
    JSON.stringify({
      version: 1,
      task,
      scope: ["service.js"],
      contract: "test.mjs",
      ...(missingUnit ? { unitContracts: ["absent.mjs"] } : {}),
    }),
  );
  write(".ots-artifacts.json", inventory);
  git("add", name, "test.mjs", ".ots-artifacts.json");
  commit("baseline", skip);
  const baseline = parent;
  if (drift) {
    inventory = "[]";
    write(".ots-artifacts.json", inventory);
  }
  write(path, task + baseline);
  git("add", path, ".ots-artifacts.json");
  if (link)
    git(
      "update-index",
      "--cacheinfo",
      "120000",
      git("rev-parse", ":" + path),
      path,
    );
  commit("implementation", mixed ? !skip : skip);
  const { publicKey: specialistKey, proof } = specialists(parent, task);
  return {
    cwd,
    base,
    head: parent,
    repository: "123",
    publicKey,
    baseline,
    specialistKey,
    specialistProofs: { [task]: proof },
  };
}
describe("Signed change verification", () => {
  it("P18-01 Given a signed skip, when checking the range, then neither signature counts as approval", () => {
    // Given
    const input = pair();
    const sameSigner = specialists(input.head, "DEMO-01", {
      publicKey: key,
      privateKey,
    });
    // When
    const result = verifyRange(input);
    const missing = () => verifyRange({ ...input, specialistProofs: {} });
    const cli = spawnSync(
      process.execPath,
      [resolve("scripts/signed-range.mjs"), input.repository, base, input.head],
      {
        cwd,
        encoding: "utf8",
        env: {
          ...env,
          OTS_REVIEW_PUBLIC_KEY: publicKey,
          OTS_SPECIALIST_KEY: input.specialistKey,
          OTS_SPECIALIST_PROOFS: JSON.stringify(input.specialistProofs),
        },
      },
    );
    // Then
    assert.deepEqual(result, {
      status: "passed",
      tasks: 1,
      signedReviews: 0,
      signedSkips: 2,
    });
    assert.equal(cli.status, 0);
    assert.deepEqual(JSON.parse(cli.stdout), result);
    assert.throws(missing);
    assert.throws(() =>
      verifyRange({
        ...input,
        specialistKey: publicKey,
        specialistProofs: { "DEMO-01": sameSigner.proof },
      }),
    );
  });
  for (const [id, label, fixture] of [
    ["13", "a missing unit contract", () => pair({ missingUnit: true })],
    ["14", "a symlink inside the allowed scope", () => pair({ link: true })],
    ["02", "mixed dispositions", () => pair({ mixed: true })],
    ["03", "another repository", () => ({ ...pair(), repository: "456" })],
    ["04", "a signed out of scope change", () => pair({ path: "other.js" })],
    ["05", "inventory drift", () => pair({ drift: true })],
    [
      "06",
      "an incomplete pair",
      () => {
        const p = pair();
        return { ...p, head: p.baseline };
      },
    ],
    ["07", "a repeated task", () => pair({ parent: pair().head })],
    ["08", "an empty range", () => ({ ...pair(), head: base })],
    [
      "09",
      "an unrelated verification key",
      () => ({
        ...pair(),
        publicKey: generateKeyPairSync("ed25519")
          .publicKey.export({ type: "spki", format: "der" })
          .toString("base64"),
      }),
    ],
  ]) {
    it(
      "P18-" +
        id +
        " Given " +
        label +
        ", when verifying the signed range, then reject the evidence",
      () => {
        // Given
        const input = fixture();
        // When
        const check = () => verifyRange(input);
        // Then
        assert.throws(check);
      },
    );
  }
  it("P18-10 Given two tasks with different choices, when verifying the range, then preserve both dispositions", () => {
    // Given
    const input = pair({ task: "DEMO-02", parent: pair().head, skip: false });
    const first = specialists(input.head, "DEMO-01").proof;
    const proofs = { "DEMO-01": first, ...input.specialistProofs };
    const original = JSON.parse(first.payload).rows[0];
    const duplicates = ["receipt", "context", "output"].map(
      (field) =>
        specialists(input.head, "DEMO-02", host, (batch) => {
          batch.rows[6][field] = original[field];
        }).proof,
    );
    // When
    const result = verifyRange({ ...input, specialistProofs: proofs });
    const missingSkip = () => verifyRange(input);
    const missingReview = () =>
      verifyRange({ ...input, specialistProofs: { "DEMO-01": first } });
    const replay = () =>
      verifyRange({
        ...input,
        specialistProofs: { ...proofs, "DEMO-02": first },
      });
    // Then
    assert.deepEqual(result, {
      status: "passed",
      tasks: 2,
      signedReviews: 2,
      signedSkips: 2,
    });
    assert.throws(missingSkip);
    assert.throws(missingReview);
    assert.throws(replay);
    for (const duplicate of duplicates)
      assert.throws(() =>
        verifyRange({
          ...input,
          specialistProofs: { ...proofs, "DEMO-02": duplicate },
        }),
      );
  });
  for (const [id, event] of [
    ["11", "pull_request"],
    ["12", "push"],
  ]) {
    it(
      "P18-" +
        id +
        " Given a " +
        event +
        " event, when running the action, then enforce pull request binding",
      () => {
        // Given
        const p = pair();
        write(
          "event.json",
          JSON.stringify({
            pull_request: {
              base: { sha: base, repo: { id: 123 } },
              head: { sha: p.head },
            },
          }),
        );
        // When
        const r = spawnSync(process.execPath, [resolve("scripts/github.mjs")], {
          cwd,
          encoding: "utf8",
          env: {
            ...env,
            GITHUB_ACTIONS: "true",
            GITHUB_EVENT_NAME: event,
            GITHUB_WORKSPACE: cwd,
            GITHUB_EVENT_PATH: join(cwd, "event.json"),
            GITHUB_REPOSITORY_ID: "123",
            "INPUT_PUBLIC-KEY": publicKey,
            "INPUT_SPECIALIST-KEY": p.specialistKey,
            "INPUT_SPECIALIST-PROOFS": JSON.stringify(p.specialistProofs),
          },
        });
        // Then
        assert.equal(r.status, event === "pull_request" ? 0 : 1);
        assert.equal(
          JSON.parse(r.stdout).status,
          event === "pull_request" ? "passed" : "unverified",
        );
      },
    );
  }
});
