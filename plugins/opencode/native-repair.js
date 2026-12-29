import { repairPin } from "./native-workflow.js";
// Narrow local experiments only. The operator owns both file pins. No enrollment,
// signing key, shell, dependencies, hidden files or release operations.
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  lstatSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { revision, verifyLocal } from "./native-checks.js";
import {
  inspection,
  safeText,
  requireFact as check,
} from "./native-workflow.js";
import { specialists } from "./native-dispatch.js";
const hash = (text) => createHash("sha256").update(text).digest("hex");
export function evidence(directory, pin) {
  check(
    /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.[cm]?js$/.test(pin.path),
    "invalid source path",
  );
  const path = join(directory, pin.path);
  const st = lstatSync(path);
  check(
    st.isFile() &&
      st.nlink === 1 &&
      realpathSync(path) === path &&
      st.size < 12000,
    "invalid source",
  );
  const text = safeText(readFileSync(path, "utf8"), 12000);
  check(hash(text) === pin.sha256, "source changed");
  return text;
}
export function replacement(text) {
  const code = safeText(
    text
      .trim()
      .replace(/^~~~(?:javascript|js)?\s*/, "")
      .replace(/~~~$/, "")
      .trim(),
    12000,
  );
  check(
    !/[\x60]{3}|^(?:#!|\/\/#)|\b(?:import|require|fetch|eval|Function|process|globalThis|WebAssembly)\b/m.test(
      code,
    ) && /^export\s/m.test(code),
    "unsupported module",
  );
  return code + "\n";
}
export async function reviewCycle(
  ctx,
  policy,
  config,
  project,
  live,
  log,
  tickets,
  context,
  current,
) {
  const { directory, verifier, repair } = project;
  const { append, state } = log;
  const binding = repairPin(state, config, project);
  let source = state.source ?? repair?.source;
  const rounds = [];
  for (let round = 0; round < 3; round++) {
    const candidate = revision(directory);
    const checks = await verifyLocal(directory, {
      node: config.node,
      verifier,
      candidate,
    });
    const gate = inspection(config, directory, "finish");
    check(
      gate.candidate === live.candidate && revision(directory) === candidate,
      "unstable verification",
    );
    append("verification", {
      candidate,
      checks,
      code: gate.code,
      blockers: gate.blockers,
      revision: gate.candidate,
    });
    const canRepair =
      repair?.mode === "isolated-module" &&
      source &&
      verifier &&
      source.path !== verifier.path &&
      gate.registered === false &&
      !gate.supervised;
    const files = canRepair
      ? {
          module: evidence(directory, source),
          contract: evidence(directory, verifier),
        }
      : undefined;
    const input = JSON.stringify({
      context,
      revision: gate.candidate,
      checks,
      blockers: gate.blockers,
      files,
    });
    const reports =
      gate.supervised || gate.registered
        ? []
        : await specialists(
            ctx,
            policy,
            config,
            gate,
            "review",
            input,
            log,
            tickets,
          );
    const after = inspection(config, directory, "finish");
    check(
      after.candidate === gate.candidate && revision(directory) === candidate,
      "review drift",
    );
    rounds.push({
      revision: gate.candidate,
      checks,
      module: files?.module,
      contract: round === 0 ? files?.contract : undefined,
    });
    if (
      !canRepair ||
      round === 2 ||
      checks.reason !== "failed" ||
      checks.exitCode !== 1 ||
      reports.length !== 11
    )
      return { gate, reports, checks, rounds };
    const prep = inspection(config, directory, "prepare");
    check(
      !prep.supervised &&
        prep.registered === false &&
        prep.candidate === gate.candidate &&
        prep.checkout === live.checkout,
      "scope changed",
    );
    const suggestion = await specialists(
      ctx,
      policy,
      config,
      gate,
      "repair",
      JSON.stringify({ files, checks, review: reports.at(-1).text }),
      log,
      tickets,
    );
    const code = replacement(
      suggestion[0].text.replace(/^\x60{3}(?:js|javascript)?\s*|\x60{3}$/g, ""),
    );
    current();
    check(
      revision(directory) === candidate &&
        evidence(directory, source) === files.module &&
        code.trim() !== files.module.trim() &&
        inspection(config, directory).candidate === gate.candidate,
      "repair conflict",
    );
    const next = { path: source.path, sha256: hash(code) };
    const tmp = join(directory, ".ots-" + randomUUID());
    append("repair-start", { before: source, after: next, candidate });
    writeFileSync(tmp, code, { mode: 0o600, flag: "wx", flush: true });
    check(evidence(directory, source) === files.module, "repair conflict");
    renameSync(tmp, join(directory, source.path));
    state.binding = binding;
    state.source = source = next;
    append("repair-applied", { source });
    live = inspection(config, directory);
  }
}
