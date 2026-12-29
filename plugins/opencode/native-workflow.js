import { metadata } from "./native-capture.js";
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  realpathSync,
  lstatSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { digest } from "./lifecycle.js";
import { supported } from "./catalog.js";

// A role can nominate a missing fact. It cannot grant or withhold consent.
export function discoveryHandoff(reports) {
  const candidate = reports.some(({ text }) => /^OWNER:[ \t]*\S/mu.test(text));
  return candidate
    ? {
        kind: "owner-candidate",
        instruction:
          "Check proposed OWNER facts against the entire conversation. Discard answered, delegated or technical questions. Ask one plain-language question only if the owner alone can resolve a material product constraint. Otherwise ask which direction the owner chooses.",
      }
    : {
        kind: "direction",
        instruction:
          "Ask the owner which product direction to take. If a material human constraint still rules out a safe recommendation, ask only for that missing fact.",
      };
}

export function requireFact(condition, reason) {
  if (!condition) throw Error("OTS: " + reason);
}
export function safeText(text, max = 8000) {
  requireFact(
    typeof text === "string" &&
      text.trim().length &&
      Buffer.byteLength(text) <= max &&
      !/(?:[\x00-\x08\x0b-\x1f]|\bBearer\s+\S+|\bsk-[\w-]{15,}|-----BEGIN .*KEY|\b(?:password|access[_-]?token|authorization|token|secret|api[_-]?key)[\\\s"']*[:=]|\/(?:Users|home)\/|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(
        text,
      ),
    "unsafe or oversized input",
  );
  return text;
}
export function matchProject(config, directory) {
  if (
    !config ||
    typeof directory !== "string" ||
    !directory.startsWith(config.directory + "/")
  )
    return;
  return config.projects?.find((p) => p.directory === directory);
}
export function inspection(config, directory, phase = "") {
  requireFact(
    realpathSync(directory) === directory &&
      realpathSync(config.directory) === config.directory &&
      directory.startsWith(config.directory + "/"),
    "project changed",
  );
  for (const p of [config.node, config.cli])
    requireFact(
      realpathSync(p) === p &&
        lstatSync(p).isFile() &&
        !p.startsWith(config.directory + "/"),
      "trusted engine required",
    );
  let raw,
    code = 0;
  try {
    raw = execFileSync(
      config.node,
      [config.cli, "auto", ...(phase ? [phase] : [])],
      {
        cwd: directory,
        env: { HOME: homedir(), PATH: "/usr/bin:/bin" },
        timeout: 45000,
        maxBuffer: 2097152,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch (error) {
    requireFact(
      [1, 2].includes(error.status) && error.stdout?.length,
      "engine unavailable",
    );
    raw = error.stdout;
    code = error.status;
  }
  const report = JSON.parse(raw),
    g = report.governance;
  requireFact(
    report.engine === config.engine &&
      /^[a-f0-9]{64}$/.test(g?.checkout) &&
      /^[a-f0-9]{64}$/.test(g?.candidate) &&
      g.specialists?.required === true,
    "unverified engine or checkout",
  );
  return {
    engine: report.engine,
    route: report.route,
    code,
    checkout: g.checkout,
    candidate: g.candidate,
    registered: report.registered,
    blockers: g.blockers,
    documentation: g.documentation?.findings
      ?.map(({ rule }) => rule)
      .filter((rule) => typeof rule === "string" && /^[a-z0-9-]+$/.test(rule))
      .slice(0, 24),
    supervised: g.specialists.supervised,
    ready: g.specialists.implementationReady,
    review: g.specialists.review,
    pass: report.pass === true && code === 0,
    requests: {
      discovery: g.discoveryRequests,
      planning: g.planningRequests,
      review: g.reviewRequests,
    },
  };
}
export function briefs(state, stage) {
  const jobs = state.requests[stage];
  requireFact(
    !state.supervised &&
      state.registered === false &&
      Array.isArray(jobs) &&
      jobs.length === (stage === "review" ? 11 : 7) &&
      new Set(jobs.map((j) => j.role)).size === jobs.length,
    "independent dispatch required",
  );
  return jobs.map((j) => {
    const agent = "ots-" + stage + "-" + j.role;
    requireFact(
      supported(agent) &&
        j.candidate === state.candidate &&
        j.access === "read-only",
      "invalid assignment",
    );
    return { agent, focus: safeText(j.focus ?? j.context) };
  });
}
export function journal(root, key, capture) {
  const dir = join(root, digest(key));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const check = (p, file) => {
    const s = lstatSync(p);
    requireFact(
      realpathSync(p) === p &&
        s.uid === process.getuid() &&
        !(s.mode & 0o077) &&
        (file
          ? s.isFile() && s.nlink === 1 && s.size <= 4000000
          : s.isDirectory()),
      "private state required",
    );
  };
  check(dir, false);
  const file = join(dir, "state.json");
  let state = { key, events: [], jobs: {} };
  if (lstatSync(file, { throwIfNoEntry: false })) {
    check(file, true);
    const data = JSON.parse(readFileSync(file));
    requireFact(
      digest(data.state) === data.check &&
        digest(data.state.key) === digest(key),
      "corrupt state",
    );
    state = data.state;
  }
  const append = (type, fields = {}) => {
    const tmp = join(dir, randomUUID());
    state.events.push({ at: Date.now(), type, ...fields });
    const body = JSON.stringify({ state, check: digest(state) });
    requireFact(Buffer.byteLength(body) <= 4000000, "state capacity");
    writeFileSync(tmp, body, { mode: 0o600, flag: "wx", flush: true });
    renameSync(tmp, file);
    if (capture) {
      try {
        if (capture(metadata(state, type, fields))) return;
      } catch {
        /* Keep mandatory journal updates independent. */
      }
      console.warn("OTS: diagnostic coverage incomplete");
    }
  };
  return { state, append, dir };
}
export function completed(message, job) {
  return receipt(message, job, false);
}
// Terminal output is never fed into a new model request. Preserve only
// metadata and a digest over the actual client response.
export function terminalReceipt(message, job) {
  return receipt(message, job, true);
}
function receipt(message, job, terminal) {
  requireFact(
    message?.type === "assistant" &&
      message.finish === "stop" &&
      !message.error &&
      message.time?.completed &&
      message.agent === job.agent &&
      message.model?.providerID === job.provider &&
      message.model.id === job.model &&
      message.tokens?.output > 0 &&
      message.content.every((p) => ["text", "reasoning"].includes(p.type)),
    "incomplete assistant response",
  );
  const text = message.content
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("\n")
    .trim();
  requireFact(Buffer.byteLength(text) <= 32768, "unsafe or oversized input");
  // Only the punctuation on a negative prose heading followed by a new
  // paragraph and a list is removed. Field values remain subject to safeText.
  const screened = terminal
    ? text.replace(
        /^(?:[a-z ,.-]{0,90}\b)?(?:without|no|not) (?:formal|release|delivery|publication|deployment) authorization:(?=\r?\n\r?\n[-*] [a-z])/im,
        (heading) => heading.slice(0, -1),
      )
    : text;
  safeText(screened, 32768);
  return {
    ...(terminal ? {} : { text }),
    id: message.id,
    digest: digest(text),
    tokens: message.tokens,
    cost: message.cost,
    completed: message.time.completed,
  };
}
export async function batch(jobs, run, parallel = 3) {
  const results = [];
  for (let i = 0; i < jobs.length; i += parallel) {
    const group = await Promise.allSettled(
      jobs.slice(i, i + parallel).map(run),
    );
    const error = group.find((j) => j.status === "rejected");
    if (error) throw error.reason;
    results.push(...group.map((j) => j.value));
  }
  return results;
}
export function classify(text, previous, changed) {
  if (changed) return "review";
  if (!previous) return "discovery";
  if (previous === "review") return "review";
  // A direction may initiate analysis only. It is never a write grant.
  if (
    previous === "discovery" &&
    /^(?:I choose |I prefer |Proceed with |Go with |Let.s go with |Escolho |Prefiro |Siga com |Segue com |Vamos (?:de|com) |Pode seguir com |Aceito |Adote |(?:A )?Opção |Elijo |Prefiero |Opción |(?:Yes|Sim|Sí)[, ]).+/iu.test(
      text.trim().normalize("NFC"),
    ) &&
    !/[?]/.test(text)
  )
    return "planning";
  return previous;
}
export function truncated(rows, job) {
  const [user, a] = rows;
  return Boolean(
    rows.length >= 2 &&
    user.type === "user" &&
    user.id === job.promptID &&
    digest(user.text) === job.context &&
    a?.type === "assistant" &&
    a.time?.completed &&
    a.finish === "length" &&
    !a.error &&
    Number.isFinite(a.cost) &&
    a.cost >= 0 &&
    Number.isSafeInteger(a.tokens?.input) &&
    a.tokens.input > 0 &&
    (a.tokens.output > 0 || a.tokens.reasoning > 0) &&
    a.model?.id === job.model &&
    a.model.providerID === job.provider &&
    a.agent === job.agent &&
    a.content.every((p) => ["reasoning", "text"].includes(p.type)) &&
    rows.slice(2).every((m) => m.type === "synthetic"),
  );
}

export function settled(outcome, refused) {
  return outcome === "succeeded" || (outcome === "failed" && refused === true);
}
export function repairPin(state, config, project) {
  const binding = digest([
    config.budget,
    project.directory,
    project.verifier,
    project.repair,
  ]);
  requireFact(
    !state.source ||
      (state.binding === binding &&
        project.repair?.source?.path === state.source.path),
    "repair grant changed",
  );
  return binding;
}
export function verifiedTimeline(rounds, reports) {
  if (!rounds?.length) return "";
  const attempts = rounds.map(({ revision, checks, written }, i) => ({
    order: i + 1,
    revision,
    written,
    localExit: checks.exitCode,
    status: checks.reason,
  }));
  const counts =
    reports.length === 11
      ? "ten separate local specialists followed by integration for each revision"
      : "no complete local review group";
  return (
    " Trusted host observations in chronological order: " +
    JSON.stringify(attempts) +
    ". The host observed " +
    counts +
    ". " +
    (attempts.length > 1
      ? "Describe each repair using only the observed files and checks. A test addition alone does not replace the original module. Compare code only if both versions are provided. Never invent an edit or a cause. Do not use the final implementation to describe the original. The exit code belongs only to the local command. A completed review is not a passing verdict. "
      : "") +
    "Distinguish these actual local checks from missing broader tests and pending official approval. Do not infer an interface or deployment. Start with these facts."
  );
}
