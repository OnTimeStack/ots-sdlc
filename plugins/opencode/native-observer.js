// Re-read one finished trial from OpenCode. This is local evidence only.
import childProcess from "node:child_process";
import fs from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { supported, valid } from "./catalog.js";
import { digest } from "./lifecycle.js";
import { completed, requireFact as check } from "./native-workflow.js";

const cli = "/Applications/OpenCode.app/Contents/Resources/opencode-cli";
const deny = [{ action: "*", resource: "*", effect: "deny" }];
const messageID = (id) =>
  typeof id === "string" && /^msg_[a-zA-Z0-9_-]{1,96}$/.test(id);

async function read(sessionID, messages = false) {
  // OpenCode returns newest first. Request one extra row to detect prior turns.
  const args = [
    "api",
    messages ? "session.message.list" : "session.get",
    "--param",
    "sessionID=" + sessionID,
    ...(messages ? ["--param", "limit=4"] : []),
    "--log-level",
    "none",
  ];
  const options = {
    cwd: "/",
    env: { HOME: homedir(), PATH: "/usr/bin:/bin" },
    timeout: 10000,
    maxBuffer: 524288,
    encoding: "buffer",
  };
  const bytes = await new Promise((accept, reject) => {
    childProcess.execFile(cli, args, options, (error, stdout) =>
      error ? reject(error) : accept(stdout),
    );
  });
  const result = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes),
  );
  check(result.data && !result.error, "missing API data");
  return result.data;
}

function timeline(session, prompt, answer, idle) {
  const { created, busy, updated, idle: ended } = session.time;
  const start = answer.time.created,
    finish = answer.time.completed;
  const times = [
    created,
    prompt.time.created,
    start,
    finish,
    idle.time.created,
  ];
  const now = Date.now();
  check(
    [...times, busy, updated, ended].every(
      (t) => Number.isSafeInteger(t) && t > 0 && t <= now,
    ) &&
      times.every((t, i) => !i || times[i - 1] <= t) &&
      created < finish &&
      created <= busy &&
      busy <= start &&
      created <= updated &&
      finish <= ended,
    "invalid session timeline",
  );
  return { started: created, completed: finish };
}

export async function observe(directory, job) {
  try {
    const { sessionID, agent, provider, model, receipt, promptID, context } =
      job;
    const { id, digest: expected, completed: timestamp } = receipt;
    check(
      typeof directory === "string" &&
        directory !== "/" &&
        resolve(directory) === directory &&
        typeof sessionID === "string" &&
        /^ses_[a-zA-Z0-9_-]{1,96}$/.test(sessionID) &&
        supported(agent) &&
        valid(provider) &&
        valid(model) &&
        messageID(promptID) &&
        messageID(id) &&
        id !== promptID,
      "invalid assignment",
    );
    const file = fs.lstatSync(cli);
    check(
      fs.realpathSync(cli) === cli &&
        file.isFile() &&
        !(file.mode & 0o022) &&
        (file.uid === 0 || file.uid === process.getuid()),
      "untrusted executable",
    );
    const session = await read(sessionID);
    check(
      session.location?.directory === directory &&
        session.id === sessionID &&
        !session.parentID &&
        session.agent === agent &&
        session.outcome === "succeeded" &&
        session.model?.providerID === provider &&
        session.model.id === model &&
        isDeepStrictEqual(session.permissions, deny),
      "invalid session",
    );
    const rows = await read(sessionID, true);
    check(Array.isArray(rows) && rows.length === 3, "unexpected history");
    const [idle, answer, prompt] = rows;
    check(
      idle.type === "idle" &&
        idle.outcome === "succeeded" &&
        messageID(idle.id) &&
        idle.id !== promptID &&
        idle.id !== id &&
        prompt.type === "user" &&
        prompt.id === promptID &&
        typeof prompt.text === "string" &&
        prompt.text.trim().length > 0 &&
        !prompt.attachments?.length &&
        digest(prompt.text) === context &&
        answer.id === id &&
        (!answer.snapshot ||
          (Array.isArray(answer.snapshot.files) &&
            answer.snapshot.files.length === 0 &&
            answer.snapshot.start === answer.snapshot.end)) &&
        Array.isArray(answer.content) &&
        answer.content.every(
          (p) => p.type !== "text" || typeof p.text === "string",
        ),
      "unexpected messages",
    );
    const result = completed(answer, { agent, provider, model });
    check(
      result.digest === expected &&
        (timestamp === undefined || result.completed === timestamp),
      "changed receipt",
    );
    return {
      agent,
      sessionID,
      model: provider + "/" + model,
      ...timeline(session, prompt, answer, idle),
      observed: true,
      digest: result.digest,
    };
  } catch {
    // Neither process errors nor malformed JSON may surface private content.
    throw Error("OTS: session observation unavailable");
  }
}
