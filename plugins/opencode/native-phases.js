import { execFileSync } from "node:child_process";
import { readdirSync, realpathSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { digest } from "./lifecycle.js";
import { requireFact as check, inspection, classify } from "./native-workflow.js";

export function openProject(config, project) {
  const dir = project.directory;
  check(
    dir.startsWith(config.directory + "/") &&
      realpathSync(dir) === dir &&
      realpathSync(config.directory) === config.directory &&
      lstatSync(dir).uid === process.getuid(),
    "scope mismatch",
  );
  if (
    project.localDevelopment === true &&
    project.initializeGit === true &&
    !readdirSync(dir).length
  ) {
    // No enrollment, template, checkout action or project-provided executable.
    execFileSync("/usr/bin/git", ["init", "--quiet", "--template="], {
      cwd: dir,
      stdio: "ignore",
      timeout: 10000,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      },
    });
  }
  return inspection(config, dir);
}
// Existing projects may preview an idea in a synthetic conversation. This
// route has no implementation transition, including after a walkthrough.
export function advisoryStage(state, text, changed, live) {
  const stage = classify(text, state.stage, changed);
  if (stage !== "planning" && stage !== "prototype") return stage;
  if (live.supervised || live.registered !== false || !state.turns?.at(-1)?.answer)
    return "planning";
  if (state.stage !== "planning" && state.stage !== "prototype") return "planning";
  return decisions(text, state.stage).tryPrototype ? "prototype" : "planning";
}
export function nextLocal(state, text) {
  const prev = state.stage;
  if (!prev) return "discovery";
  if (prev === "review") return "review";
  if (!state.turns?.at(-1)?.answer) {
    check(
      prev !== "implementation" ||
        (state.consent && state.turns.at(-1).text === text),
      "cannot replace a pending decision",
    );
    return prev;
  }
  const t = text.trim().normalize("NFC");
  if (/\b(?:change direction|start over|recomeçar|reiniciar)\b/iu.test(t))
    return "discovery";
  if (prev === "discovery") return classify(t, prev, false);
  if (prev === "implementation") {
    check(!state.build?.finished, "completed trial is immutable");
    check(
      state.consent && state.turns.at(-1).text === t,
      "new write consent required",
    );
    return prev;
  }
  if (prev === "planning" || prev === "prototype") {
    const m = decisions(t, prev);
    if (m.build) return "implementation";
    if (m.tryPrototype) return "prototype";
    return "planning";
  }
  return "discovery";
}
export function decisions(text, prev) {
  // Analysis can be requested conversationally. A new local write needs three
  // explicit decisions after the owner has seen planning. Never infer consent.
  const t = text.trim().normalize("NFC").toLowerCase();
  // Parse the entire response. A fourth clause or an unrecognized
  // qualification must never be swallowed by a partial keyword match.
  const clauses = t
    .replace(/functional core,? imperative shell/g, "functional core")
    .replace(/[.!]$/, "")
    .split(/[.!;,]\s*|\n+/u)
    .map((clause) => clause.trim());
  const decline = clauses.some((c) =>
    /^(?:skip (?:the )?prototype|decline (?:the )?prototype|sem prot[oó]tipo|dispenso (?:o )?prot[oó]tipo|pular (?:o )?prot[oó]tipo)$/u.test(c),
  );
  const validated = prev === "prototype" && clauses.some((c) =>
    /^(?:i validated the prototype|validei o prot[oó]tipo|aprovo o prot[oó]tipo)$/u.test(c),
  );
  const architecture = clauses.some((c) =>
    /^(?:i choose|i accept|use|escolho|aceito|adote|aprovo) (?:(?:a|the|an) )?(?:arquitetura )?(?:modular|functional[ -]core|hexagonal|clean|limpa|presentation-domain-data|núcleo funcional)(?: architecture)?$/u.test(c),
  );
  const write = clauses.some((c) =>
    /^(?:please |you may |i authorize you to )?(?:implement locally|build locally|pode implementar(?: localmente)?|implemente localmente|autorizo a implementa[cç][aã]o local)$/u.test(c),
  );
  const unsure =
    t.includes("`") ||
    /[?"“”<>]|\b(?:if|unless|later|not|don['’]t|can['’]t|never|maybe|example|quote|would|could|se|talvez|n[aã]o|depois|aguarde|exceto|revoke|cancel|cancele|hip[oó]tese|ainda|mas|but|ignore|stop|pare)\b/u.test(
      t,
    );
  return {
    build:
      !unsure &&
      write &&
      architecture &&
      clauses.length === 3 &&
      (decline || validated),
    tryPrototype:
      !unsure &&
      !decline &&
      !validated &&
      /\b(?:show|try|test|ver|testar|mostre|quero|experimentar)\b.*\b(?:prot[oó]tipo|prototype)\b/u.test(
        t,
      ),
  };
}
export function binding(config, project, live) {
  return digest([config.budget, project, live.checkout, live.engine]);
}
export function references(text, id) {
  return (
    typeof id === "string" &&
    /^[\w.-]+$/.test(id) &&
    text.split(/[^\w.-]+/).some((token) => token === id || token === id + ".")
  );
}
export function checkTestSurface(tests) {
  check(
    tests.includes("node:assert/strict") &&
      tests.includes("../src/domain.mjs") &&
      /assert\.\w+\(/.test(tests) &&
      !/\bprocess\s*\.|child_process|\beval\s*\(|\bfetch\s*\(/.test(tests),
    "unverified checks",
  );
}
export function safety(files) {
  const names = Object.keys(files);
  const required = [
    "README.md",
    "AGENTS.md",
    "docs/spec.md",
    "docs/plan.md",
    "docs/manifest.json",
    "tests/check.mjs",
    "src/domain.mjs",
  ];
  check(
    required.every((p) => names.includes(p)),
    "missing project artifacts",
  );
  check(
    !Object.values(files).some((text) =>
      /\b(?:(?:last )?(?:reviewed|verified|approved)(?: on)?|audit completed)\s*:?\s*\d/i.test(
        text,
      ),
    ),
    "unsupported review claim",
  );
  const tests = files["tests/check.mjs"];
  checkTestSurface(tests);
  check(
    !/\b(?:document|window|fetch|process|globalThis|require)\b|\bimport\s/.test(
      files["src/domain.mjs"],
    ),
    "domain must be independent",
  );
  check(
    files["README.md"].includes("node tests/check.mjs") &&
      files["README.md"].includes("src/"),
    "missing run instructions",
  );
  const manifest = JSON.parse(files["docs/manifest.json"]);
  check(
    Array.isArray(manifest.requirements) &&
      manifest.requirements.length > 0 &&
      manifest.requirements.every(
        (r) =>
          typeof r.id === "string" &&
          r.id.length > 0 &&
          r.test === "tests/check.mjs" &&
          references(tests, r.id),
      ),
    "unlinked requirements",
  );
  for (const [path, value] of Object.entries(files)) {
    checkCapabilities(path, value);
    if (path.endsWith(".html"))
      check(
        /content-security-policy/i.test(value) &&
          value.includes("default-src 'none'") &&
          value.includes("connect-src 'none'"),
        "missing page policy",
      );
  }
  return true;
}
export function artifactMap(output) {
  const files = Object.create(null);
  let current,
    body = [];
  const save = () => {
    check(current && body.join("\n").trim(), "empty artifact");
    files[current] = body.join("\n") + "\n";
    current = undefined;
    body = [];
  };
  for (const line of output.replaceAll("\r\n", "\n").trim().split("\n")) {
    if (/^@@ end[ \t]*$/.test(line)) {
      save();
      continue;
    }
    if (line.startsWith("@@")) {
      const header = /^@@ (?:path )?([a-zA-Z0-9_./-]+)[ \t]*$/.exec(line);
      check(
        (header &&
          /^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9]+$/.test(
            header[1],
          )) ||
          (header && /^[a-zA-Z0-9_-]+$/.test(header[1])),
        "invalid artifact path",
      );
      if (current) save();
      current = header[1];
      check(
        !Object.hasOwn(files, current) &&
          current !== "__proto__" &&
          current !== "end",
        "duplicate artifact",
      );
    } else if (current) body.push(line);
    else check(!line.trim(), "unbound content");
  }
  check(!current && Object.keys(files).length > 0, "incomplete artifacts");
  return { ...files };
}
export function readOwned(directory, files) {
  for (const [name, text] of Object.entries(files)) {
    const path = join(directory, name);
    check(
      path.startsWith(directory + "/") &&
        realpathSync(path) === path &&
        lstatSync(path).isFile() &&
        lstatSync(path).nlink === 1 &&
        readFileSync(path, "utf8") === text,
      "changed project files",
    );
  }
}

// A loopback address in a Markdown code span is a local run instruction.
// Do not accept links, other schemes, arbitrary paths, hosts or executable URLs.
export function checkCapabilities(path, value) {
  const checked =
    path === "README.md"
      ? value.replace(
          /`http:\/\/127\.0\.0\.1:8000\/(?:index\.html)?`/g,
          "local preview",
        )
      : value;
  check(
    !/\b(?:eval|fetch|importScripts|WebSocket|XMLHttpRequest|sendBeacon|EventSource|Worker|serviceWorker)\s*[(.]|https?:\/\/|\bchild_process\b|<iframe|<object|<embed|<base\s|<form[^>]*action\s*=/i.test(
      checked,
    ),
    "unsupported external capability",
  );
}
