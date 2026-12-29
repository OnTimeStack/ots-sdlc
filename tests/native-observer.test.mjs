import { describe, it } from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import fs from "node:fs";
import { homedir } from "node:os";
import { digest } from "../plugins/opencode/lifecycle.js";
import { observe } from "../plugins/opencode/native-observer.js";

const directory = "/work/trial";
const cli = "/Applications/OpenCode.app/Contents/Resources/opencode-cli";

function fixture(t) {
  const agent = "ots-review-qa";
  const model = { id: "sample", providerID: "openai" };
  const session = {
    id: "ses_example",
    location: { directory },
    agent,
    model: { ...model },
    permissions: [{ action: "*", resource: "*", effect: "deny" }],
    outcome: "succeeded",
    time: { created: 10, busy: 11, updated: 15, idle: 16 },
  };
  const prompt = {
    type: "user",
    id: "msg_question",
    time: { created: 12 },
    text: "Review the example.",
  };
  const answer = {
    type: "assistant",
    id: "msg_answer",
    agent,
    model,
    finish: "stop",
    time: { created: 13, completed: 15 },
    tokens: { input: 5, output: 8 },
    content: [
      { type: "reasoning", text: "Internal" },
      { type: "text", text: " One" },
      { type: "text", text: "Two " },
    ],
    snapshot: { start: "same", end: "same", files: [] },
  };
  const idle = {
    type: "idle",
    id: "msg_idle",
    outcome: "succeeded",
    time: { created: 16 },
  };
  const rows = [idle, answer, prompt];
  const job = {
    sessionID: session.id,
    agent,
    promptID: prompt.id,
    context: digest(prompt.text),
    model: model.id,
    provider: model.providerID,
    receipt: { id: answer.id, digest: digest("One\nTwo") },
  };
  t.mock.method(fs, "realpathSync", (p) => p);
  t.mock.method(fs, "lstatSync", () => ({
    isFile: () => true,
    uid: 0,
    mode: 0o755,
  }));
  const calls = [];
  const exec = t.mock.method(
    childProcess,
    "execFile",
    (file, args, options, done) => {
      calls.push({ file, args, options });
      const data = args[1] === "session.get" ? session : rows;
      done(null, Buffer.from(JSON.stringify({ data })));
    },
  );
  return {
    job,
    session,
    rows,
    prompt,
    answer,
    idle,
    calls,
    exec,
    run: () => observe(directory, job),
  };
}

describe("Read-only OpenCode execution observer", () => {
  it("P62-112 Given a completed local trial, when reading its independent history, then return only bounded execution metadata", async (t) => {
    // Given
    const { job, run, calls } = fixture(t);
    // When
    const observed = await run();
    // Then
    assert.deepEqual(observed, {
      agent: job.agent,
      sessionID: job.sessionID,
      model: "openai/sample",
      started: 10,
      completed: 15,
      observed: true,
      digest: job.receipt.digest,
    });
    assert.deepEqual(
      calls.map((c) => c.args),
      [
        [
          "api",
          "session.get",
          "--param",
          "sessionID=ses_example",
          "--log-level",
          "none",
        ],
        [
          "api",
          "session.message.list",
          "--param",
          "sessionID=ses_example",
          "--param",
          "limit=4",
          "--log-level",
          "none",
        ],
      ],
    );
    for (const { file, options } of calls) {
      assert.equal(file, cli);
      assert.equal(options.cwd, "/");
      assert.deepEqual(options.env, { HOME: homedir(), PATH: "/usr/bin:/bin" });
      assert.ok(
        !options.shell && options.timeout > 0 && options.timeout <= 10000,
      );
      assert.ok(options.maxBuffer > 0 && options.maxBuffer <= 524288);
    }
  });
  it("P62-113 Given a mismatched session, when checking scope, then stop before reading any messages", async (t) => {
    // Given
    const { session, job, run, calls } = fixture(t);
    const baseline = structuredClone(session);
    // When
    const check = async (fields) => {
      delete session.parentID;
      Object.assign(session, baseline, fields);
      await assert.rejects(run());
    };
    // Then
    for (const fields of [
      { location: { directory: directory + "-other" } },
      { id: "ses_other" },
      { agent: "ots-review-security" },
      { model: { ...baseline.model, providerID: "other" } },
      { parentID: "ses_other" },
      { outcome: "failed" },
      { permissions: [] },
    ])
      await check(fields);
    assert.equal(
      calls.filter((c) => c.args[1] === "session.message.list").length,
      0,
    );
    const before = calls.length;
    await assert.rejects(
      observe(directory, { ...job, sessionID: "ses_wrong&other=1" }),
    );
    assert.equal(calls.length, before);
  });
  it("P62-114 Given changed messages, when recomputing both digests, then refuse substitutions even with the expected session", async (t) => {
    // Given
    const { job, run, prompt, answer } = fixture(t);
    // When
    const replace = async (obj, key, value) => {
      const old = obj[key];
      obj[key] = value;
      await assert.rejects(run());
      obj[key] = old;
    };
    // Then
    prompt.text += " ";
    await assert.rejects(run());
    prompt.text = prompt.text.slice(0, -1);
    await replace(prompt, "id", "msg_other");
    await replace(prompt, "attachments", [{}]);
    await replace(answer, "id", "msg_other");
    await replace(answer.model, "id", "other");
    await replace(answer, "agent", "ots-review-ux");
    await replace(answer.content[1], "text", "Different");
    await replace(job.receipt, "digest", digest("Two"));
    await replace(job.receipt, "completed", 12);
  });
  it("P62-115 Given incomplete or non-read-only execution, when checking the timeline, then withhold observation", async (t) => {
    // Given
    const { run, rows, idle, answer, prompt } = fixture(t);
    // When
    const reject = async (...history) => {
      rows.splice(0, rows.length, ...history);
      await assert.rejects(run());
    };
    // Then
    rows.push(prompt);
    await assert.rejects(run());
    await reject({ ...idle, outcome: "failed" }, answer, prompt);
    await reject(answer, prompt);
    for (const patch of [
      { finish: "length" },
      { error: "aborted" },
      { time: { created: 14, completed: 13 } },
      { time: { created: 13, completed: Date.now() + 60000 } },
      { content: [...answer.content, { type: "tool" }] },
      { snapshot: { files: ["changed"] } },
    ])
      await reject(idle, { ...answer, ...patch }, prompt);
  });
  it("P62-116 Given unavailable or malformed API output, when observation fails, then suppress private process data", async (t) => {
    // Given
    const { exec, run } = fixture(t);
    // When
    const fail = async (error, data) => {
      exec.mock.mockImplementation((file, args, options, done) =>
        done(error, Buffer.from(data)),
      );
      await assert.rejects(run(), {
        message: "OTS: session observation unavailable",
      });
    };
    // Then
    exec.mock.mockImplementation((file, args, options, done) =>
      done(new Error("private process detail"), Buffer.from("private output")),
    );
    await assert.rejects(run(), {
      message: "OTS: session observation unavailable",
    });
    await fail(null, "malformed private response");
    await fail(null, JSON.stringify({ error: "private error" }));
  });
});
