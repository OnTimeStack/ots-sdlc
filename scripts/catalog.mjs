import { z } from "zod";
import { createHash } from "node:crypto";
import { readFileSync, globSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reconcile } from "./inventory.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const read = (name) => readFileSync(root + name, "utf8");
const start = "<!-- capability results -->";
const end = "<!-- end capability results -->";

export function replaceCatalog(document, replacement) {
  const first = document.indexOf(start);
  const last = document.indexOf(end);
  if (
    first < 0 ||
    last < first ||
    first !== document.lastIndexOf(start) ||
    last !== document.lastIndexOf(end)
  )
    throw Error("Invalid catalog markers");
  return (
    document.slice(0, first) + replacement + document.slice(last + end.length)
  );
}

const groups = [
  [
    "Blind operational autonomy",
    "P70",
    "Bind isolated attempts, native observations, negative controls and current specialist evidence.",
    "P70-01",
    "P70-02",
    "Obtain independent live client observations in all three work types.",
  ],
  [
    "Protected Pages deployment",
    "P69",
    "Pin required publishers and check the latest protected revision before deploying static files.",
    "P69-01",
    "P69-02",
    "Validate the real environment, deployment and public bytes separately.",
  ],
  [
    "Documented command compatibility",
    "P68",
    "Check local command targets and exact engine requirements without executing project instructions.",
    "P68-01",
    "P68-02",
    "Rehearse commands separately in a trusted environment.",
  ],
  [
    "Product test execution",
    "P67",
    "Bind isolated suites and protected native results to the inspected revision and profile.",
    "P67-01",
    "P67-02",
    "Check the actual workers, scope and trusted publishers on the candidate SHA.",
  ],
  [
    "Incremental project migration",
    "P66",
    "Preview, bind and recheck each managed change. Reject drift and preserve local guidance.",
    "P66-01",
    "P66-02",
    "Review trusted records and authorize policy cutover separately.",
  ],
  [
    "Existing project audit",
    "P65",
    "Compare policy, agent guidance and product test configuration on each profile.",
    "P65-01",
    "P65-02",
    "Verify test execution, builds and provider enforcement separately.",
  ],
  [
    "Model decision checks",
    "P64",
    "Matched decisions, review controls and evidence isolation.",
    "P64-01",
    "P64-02",
    "Offline scoring tests only. Run models and qualify clients separately.",
  ],
  [
    "Retired orchestration commands",
    "P63",
    "Reject obsolete CLI and library entry points.",
    "P63-01",
    "P63-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "OpenCode compatibility",
    "P62",
    "Check project skills, Git persistence, local MCP, native specialist routing, cost controls and retired installers.",
    "P62-12",
    "P62-13",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Incident feedback",
    "P61",
    "Connect verified findings to private lessons, scoped issues and recurring checks.",
    "P61-01",
    "P61-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Optional observability",
    "P60",
    "Require complete daily signals and guard each scheduled read.",
    "P60-01",
    "P60-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Scoped delegation",
    "P59",
    "Compare specialists across frozen cases and limit handoff authority.",
    "P59-01",
    "P59-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "GitHub Flow delivery",
    "P58",
    "Commit policy, preview integrity, protected pull requests and changelog artifacts",
    "P58-01",
    "P58-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Defensive security evidence",
    "P57",
    "Profile scope, control coverage, freshness and private remediation",
    "P57-01",
    "P57-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Native evaluation gates",
    "P56",
    "Coverage, mutation, decision complexity and latency on frozen workloads",
    "P56-01",
    "P56-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Registered project activation",
    "P55",
    "Approved local defaults and frozen evaluation design",
    "P55-01",
    "P55-02",
    "Local checks only. Verify deployed enforcement independently.",
  ],
  [
    "Project engineering automation",
    "P54",
    "Agent instructions, delivery policy and operational decisions",
    "P54-01",
    "P54-02",
    "Local checks and synthetic data only",
  ],
  [
    "Local installation verification",
    "P53",
    "Protect local customizations and roll back failed upgrades",
    "P53-01",
    "P53-02",
    "Offline contract tests only. Real sessions require independent evidence",
  ],
  [
    "Cross-stack qualification",
    "P52",
    "Lifecycle transitions and campaign provenance",
    "P52-01",
    "P52-02",
    "Offline contract tests only. Real sessions require independent evidence",
  ],
  [
    "Protected host transports",
    "P51",
    "Bound turn observations and session continuity",
    "P51-01",
    "P51-02",
    "Offline contract tests only. Real sessions require independent evidence",
  ],
  [
    "Environment parity",
    "P50",
    "Native and restarted fixture execution with scoped receipts",
    "P50-01",
    "P50-02",
    "Offline contract tests only. Real sessions require independent evidence",
  ],
  [
    "Agent campaign controller",
    "P49",
    "Isolated workspaces and observed recovery across all hosts",
    "P49-01",
    "P49-02",
    "Local tests only. No provider execution or release authority",
  ],
  [
    "Lifecycle checkpoints",
    "P48",
    "Protected transitions and profile coverage",
    "P48-01",
    "P48-02",
    "Local tests only. No provider execution or release authority",
  ],
  [
    "Continuous learning",
    "P47",
    "Reviewed lessons and permanent regressions across profiles",
    "P47-01",
    "P47-02",
    "Synthetic cases and private registry tests",
  ],
  [
    "Publication checks",
    "P46",
    "Measured CI coverage and release evidence",
    "P46-01",
    "P46-02",
    "A passing check cannot publish",
  ],
  [
    "Live qualification policy",
    "P45",
    "Installed skills and independent observation checks",
    "P45-01",
    "P45-02",
    "Policy tests only. No model run",
  ],
  [
    "Agent behavior replay",
    "P44",
    "Controlled discovery, observed artifacts and adversarial recovery",
    "P44-01",
    "P44-02",
    "Synthetic only. No live model or editor qualification",
  ],
  [
    "Automatic project artifacts",
    "P43",
    "Approved records, environment profiles and generated CI",
    "P43-01",
    "P43-02",
    "Static generation only. Native builds and remote enforcement need observation",
  ],
  [
    "Engineering mutations",
    "P42",
    "File regressions and shared policy violations",
    "P42-01",
    "P42-02",
    "Synthetic faults and static gates. No live agent, provider or release",
  ],
  [
    "Workflow conformance",
    "P41",
    "Project structure, lifecycle transitions and interrupted work",
    "P41-01",
    "P41-02",
    "Disposable state and simulated evidence only. Live delivery remains blocked",
  ],
  [
    "Synthetic projects",
    "P40",
    "Disposable projects and offline boundary checks",
    "P40-01",
    "P40-02",
    "Small deterministic scenarios. No deployment or live agent",
  ],
  [
    "Native adapters",
    "P39",
    "Native build, test, coverage, mutation and metric receipts",
    "P39-01",
    "P39-02",
    "Synthetic reports. Real collectors need host authentication",
  ],
  [
    "Engineering contract",
    "P38",
    "Profile equivalence and authenticated applicability",
    "P38-01",
    "P38-02",
    "Synthetic receipts only. No automatic approval",
  ],
  [
    "Capability inventory",
    "P37",
    "Runner classification and guardrail evidence",
    "P37-01",
    "P37-02",
    "Inventory only. No runtime qualification",
  ],
  [
    "Project governance",
    "P33",
    "Project registration, script dependencies and delivery evidence",
    "P33-01",
    "P33-02",
    "Static checks and trusted local records. No release authority",
  ],
  [
    "Deterministic metrics",
    "P30",
    "Per-case limits and baseline regressions",
    "P30-01",
    "P30-02",
    "Frozen evidence only. No model or network",
  ],
  [
    "Documentation governance",
    "P29",
    "Reader guidance, links and change coverage",
    "P29-01",
    "P29-02",
    "Local structural checks only. Accuracy needs review",
  ],
  [
    "Architecture governance",
    "P28",
    "Module evidence and owner decisions",
    "P28-01",
    "P28-04",
    "Language-specific syntax and shared boundary checks. Run native tests separately",
  ],
  [
    "Dev Container",
    "P27",
    "Startup isolation, consumer profiles and write protection",
    "P27-01",
    "P27-03",
    "Offline configuration checks only. No Docker required",
  ],
  [
    "Marketplace packaging",
    "P26",
    "Desktop MCP, Grok Build and shared roles",
    "P26-02",
    "P26-05",
    "Local files only. No listing approval",
  ],
  [
    "Distribution integrity",
    "P23",
    "Required skills, rule, license and declared surface",
    "P23-01",
    "P23-05",
    "Requires a separately trusted inventory",
  ],
  [
    "First use",
    "P22",
    "CLI tour and local documentation",
    "P22-01",
    "P22-03",
    "No live provider",
  ],
  [
    "Host compatibility",
    "P21",
    "MCP negotiation, routing and frame isolation",
    "P21-05",
    "P21-07",
    "Local transport only",
  ],
  [
    "Qualification integrity",
    "P20",
    "Lineage, cancellation and retry isolation",
    "P20-02",
    "P20-03",
    "Synthetic evidence only",
  ],
  [
    "Local profiles",
    "P19",
    "Local profile and MCP probes",
    "P19-01",
    "P19-06",
    "No editor or model",
  ],
  [
    "Signed Git changes",
    "P18",
    "Synthetic signed pairs",
    "P18-01",
    "P18-04",
    "No hosted enforcement",
  ],
  [
    "Release and migration",
    "P16",
    "Bound receipts and cohort rehearsals",
    "P16-01",
    "P16-04",
    "Local release rehearsals only",
  ],
  [
    "Agent and evaluator comparisons",
    "P15",
    "Matched synthetic family panels",
    "P15-06",
    "P15-34",
    "No live provider ranking",
  ],
  [
    "Incident learning",
    "P14",
    "Reviewed regression controls",
    "P14-03",
    "P14-14",
    "Private local simulations",
  ],
  [
    "Progressive rollout",
    "P13",
    "Synthetic aggregate signals",
    "P13-06",
    "P13-17",
    "Simulation only, no deployment",
  ],
  [
    "Product and data quality",
    "P12",
    "Scoped validation cases",
    "P12-31",
    "P12-35",
    "Local controls and simulated decisions",
  ],
  [
    "Experiments",
    "P11",
    "Isolated synthetic comparisons",
    "P11-11",
    "P11-08",
    "Fresh production evidence required",
  ],
  [
    "Sizing, proposals and budgets",
    "P10",
    "Reviewed scope and simulated usage",
    "P10-11",
    "P10-07",
    "No live spending authority",
  ],
  [
    "Distribution checks",
    "P09",
    "Scoped receipts",
    "P09-03",
    "P09-09",
    "Offline rehearsal only",
  ],
  [
    "Host adapters",
    "P08",
    "Bound events",
    "P08-01",
    "P08-13",
    "Simulated hosts only",
  ],
  [
    "Discovery and proposals",
    "P07",
    "Approved scope",
    "P07-06",
    "P07-13",
    "Unpriced local drafts only",
  ],
  [
    "Adversarial review",
    "P06",
    "Frozen observations",
    "P06-01",
    "P06-02",
    "Trusted independent context required",
  ],
  [
    "Effects and comparison",
    "P01",
    "Observed actions",
    "P01-06",
    "P01-01",
    "Independent observer required",
  ],
  [
    "Input and telemetry",
    "P02",
    "Bounded JSON",
    "P02-01",
    "P02-08",
    "Fixed projection only",
  ],
  [
    "Private memory",
    "P03",
    "Scoped fixtures",
    "P03-04",
    "P03-07",
    "Simulated authority",
  ],
  [
    "Workflow and Git",
    "P04",
    "Versioned plan",
    "P04-01",
    "P04-08",
    "Two simulated hosts",
  ],
  [
    "Harness and evals",
    "P05",
    "Bound evidence",
    "P05-25",
    "P05-21",
    "No production estimate",
  ],
];
export function fingerprint() {
  const files = globSync(
    [
      ".devcontainer/*",
      "action.yml",
      ".cursor-plugin/marketplace.json",
      "plugins/grok/.cursor-plugin/plugin.json",
      "plugins/claude/.claude-plugin/*",
      "plugins/claude/commands/*.md",
      "plugins/antigravity/plugin.json",
      "plugins/antigravity/rules/*.md",
      "plugins/{claude,antigravity}/README.md",
      "plugins/{claude,antigravity}/LICENSE",
      "plugins/antigravity/assets/mark.svg",
      "plugins/{claude,antigravity}/skills/*/SKILL.md",
      "plugins/grok/README.md",
      "plugins/grok/LICENSE",
      "plugins/opencode/*",
      "plugins/grok/assets/mark.svg",
      "plugins/grok/skills/*/SKILL.md",
      ".github/workflows/*.yml",
      "LICENSE",
      "NOTICE.md",
      "docs/*.md",
      "docs/*.svg",
      "docs/mark.png",
      "README.md",
      "PRIVACY.md",
      "SECURITY.md",
      "CHANGELOG.md",
      "CONTRIBUTING.md",
      "src/**/*.ts",
      "scripts/*.mjs",
      "scripts/*.py",
      "scripts/*.swift",
      "scripts/orca-reader.Dockerfile",
      "tests/*",
      "examples/*",
      "contracts/*.json",
      "package*.json",
      "tsconfig.json",
      ".nvmrc",
    ],
    { cwd: root },
  )
    .filter(
      (x) =>
        x !== "contracts/capabilities.v1.json" &&
        !/^tests[\\/](?:__pycache__|\.pytest_cache)$/.test(x),
    )
    .sort();
  return createHash("sha256")
    .update(
      JSON.stringify(
        files.map((name) => [
          name,
          name === "README.md"
            ? replaceCatalog(read(name), start + end)
            : name.endsWith(".png")
              ? readFileSync(root + name, "base64")
              : read(name),
        ]),
      ),
    )
    .digest("hex");
}
export function catalog(ids) {
  return groups.map(([runner, prefix, input, positive, negative, limit]) => ({
    runner,
    version: 1,
    input,
    owner: "Core maintainers",
    surface: "macOS arm64 local test process",
    command: "npm run verify",
    output: "JSON with sorted passed IDs and total",
    evidencePaths: [
      "tests/" +
        {
          P01: "core",
          P02: "core",
          P03: "context",
          P04: "workflow",
          P05: "harness",
          P06: "review",
          P07: "discovery",
          P08: "host",
          P09: "release",
          P10: "commerce",
          P11: "experiment",
          P12: "quality",
          P14: "incident",
          P15: "benchmark",
          P16: "cutover",
          P18: "ci",
          P19: "local-profiles",
          P20: "qualification",
          P21: "compatibility",
          P22: "presentation",
          P23: "package-integrity",
          P26: "marketplace",
          P27: "dev-container",
          P28: "architecture",
          P29: "documentation",
          P30: "metrics",
          P33: "governance",
          P48: "checkpoint",
          P50: "environment",
          P51: "transport",
          P52: "cross-stack",
          P53: "upgrade",
          P55: "activation",
          P56: "native-quality",
          P57: "security-evidence",
          P58: "github-flow",
          P59: "delegation",
          P60: "monitoring",
          P61: "feedback",
          P62: "opencode",
          P63: "orca",
          P65: "project-audit",
          P66: "policy-migration",
          P67: "product-evidence",
          P68: "documented-commands",
          P69: "pages",
          P70: "autonomy",
          P64: "model-decisions",
          P54: "engineering",
          P49: "campaign",
          P47: "learning",
          P46: "publication",
          P45: "live-qualification",
          P44: "agent-replay",
          P43: "artifacts",
          P42: "engineering-mutations",
          P41: "lifecycle",
          P40: "fixtures",
          P39: "native",
          P38: "conformance",
          P37: "conformance",
          P13: "rollout",
        }[prefix] +
        ".test.mjs",
      ...(prefix === "P62"
        ? [
            "tests/zed.test.mjs",
            "tests/delta.test.mjs",
            "tests/portfolio-pacing.test.mjs",
            "tests/regions.test.mjs",
            "tests/native-budget.test.mjs",
            "tests/native-checks.test.mjs",
            "tests/native-workflow.test.mjs",
            "tests/client-contract.test.mjs",
            "tests/native-materialize.test.mjs",
            "tests/native-observer.test.mjs",
            "tests/native-phases.test.mjs",
          ]
        : prefix === "P47"
          ? ["tests/incident.test.mjs"]
          : prefix === "P18"
            ? ["tests/local-profiles.test.mjs"]
            : prefix === "P02"
              ? ["tests/inventory.test.mjs"]
              : prefix === "P08"
                ? ["tests/workflow.test.mjs"]
                : []),
    ],
    tools: [
      "Node 24.21.0",
      ...(["P03", "P04", "P05", "P18", "P62"].includes(prefix) ? ["Git"] : []),
    ],
    isolation: "Trusted offline fixtures in disposable directories",
    cost: "Local CPU only",
    cases: ids.filter((id) => id.startsWith(prefix + "-")).sort(),
    positive,
    negative,
    evidence: "Local deterministic tests",
    failure: "Nonzero exit, missing, skipped or duplicate case",
    limit,
  }));
}
const triplet = z.tuple([
  z.literal("pass"),
  z.literal("assertion"),
  z.literal("pass"),
]);
const semver = z.string().regex(/^\d+\.\d+\.\d+$/);
const pilotSchema = z.strictObject({
  platform: z.literal("darwin"),
  machine: z.literal("arm64"),
  network: z.literal("denied"),
  cancel: z.literal("observed"),
  flutterTransport: z.literal("loopback-only"),
  isolation: z.literal("macOS sandbox with disposable SDK copy"),
  observed: z.iso.date(),
  versions: z.strictObject({
    node: z.literal("v24.21.0"),
    python: semver,
    flutter: semver,
  }),
  node: triplet,
  python: triplet,
  flutter: triplet,
});
function matrix(p) {
  if (!pilotSchema.safeParse(p).success)
    throw Error("Missing capability evidence");
  const unavailable = "Unverified on this host";
  return [
    {
      host: "macOS arm64",
      node: "24.21.0 local suite",
      python: p.versions.python + " pilot",
      flutter: p.versions.flutter + " pilot",
    },
    ...["Linux", "Windows"].map((host) => ({
      host,
      node: unavailable,
      python: unavailable,
      flutter: unavailable,
    })),
  ];
}
export function render(report, source) {
  if (report.version !== 1 || report.source !== source)
    throw Error("Stale report");
  if (JSON.stringify(report.matrix) !== JSON.stringify(matrix(report.pilots)))
    throw Error("Unsupported capability claim");
  const inventory = JSON.parse(read("tests/cases.json"));
  if (
    !reconcile(inventory, report.passed) ||
    !reconcile(
      inventory,
      report.runners.flatMap((r) => r.cases),
    ) ||
    JSON.stringify(report.runners) !== JSON.stringify(catalog(report.passed)) ||
    !report.runners.every((r) =>
      [r.positive, r.negative].every((c) => r.cases.includes(c)),
    )
  )
    throw Error("Missing case");
  const counts = report.measured;
  for (const [id, total] of Object.entries({
    structure: 12,
    journey: 120,
    mutation: 192,
    simulation: 60,
    control: 384,
    transition: 84,
    challenge: 768,
    regression: 48,
  })) {
    if (counts?.[id]?.total !== total || counts[id].passed !== total)
      throw Error("Incomplete capability measurements");
  }
  const lines = [
    start,
    `Offline checks covered ${counts.structure.passed} profiles, ${counts.transition.passed} lifecycle transitions, ${counts.challenge.passed} failed or absent checkpoint observations, ${counts.control.passed} missing or failed control scenarios, ${counts.journey.passed} workflow journeys, ${counts.mutation.passed} injected faults, ${counts.regression.passed} regression cases and ${counts.simulation.passed} simulated plugin scenarios. [Publication checks](docs/conformance.md#p46-release-policy) require separate native, container and live evidence.`,
    "",
    `**${report.runners.length} test groups · ${report.passed.length} registered cases.** [Case IDs](tests/cases.json) · [Coverage by group](contracts/capabilities.v1.json)`,
    "",
    "<details>",
    "<summary>Full test inventory, case counts and platform limits</summary>",
    "",
    "All registered cases passed locally on macOS with Node 24.21.0. Each case counts once, even when a group spans multiple files. Pilot observations are dated " +
      report.pilots.observed +
      ".",
    "",
    "| Runner and tests | Input | Cases | Constraint |",
    "| --- | --- | ---: | --- |",
    ...report.runners.map(
      (r) =>
        "| " +
        [
          r.evidencePaths
            .map((path, i) => {
              const label = i === 0 ? r.runner : path.slice("tests/".length);
              return `[${label}](${path})`;
            })
            .join(" · "),
          r.input,
          r.cases.length,
          r.limit,
        ].join(" | ") +
        " |",
    ),
    "",
    "| Local host | Node | Python | Flutter |",
    "| --- | --- | --- | --- |",
    ...report.matrix.map(
      (r) => "| " + [r.host, r.node, r.python, r.flutter].join(" | ") + " |",
    ),
    "",
    "A pilot covers a synthetic assertion and clean recheck. Workflow and adapter handoffs are simulated. CLI installation does not establish editor behavior, live enforcement or remote CI. See `docs/harness.md` in the source tree for methods and limits.",
    "",
    "</details>",
    end,
  ];
  const summary = lines.join("\n");
  const suites = globSync("tests/*.test.mjs", { cwd: root });
  const linked = new Set(report.runners.flatMap((r) => r.evidencePaths));
  if (
    suites.length !== linked.size ||
    suites.some((file) => {
      const path = file.replaceAll("\\", "/");
      return !linked.has(path) || !summary.includes(`](${path})`);
    })
  )
    throw Error("Incomplete test file inventory");
  return summary;
}
export function verifyCatalog() {
  const summary = render(
    JSON.parse(read("contracts/capabilities.v1.json")),
    fingerprint(),
  );
  const document = read("README.md");
  if (document !== replaceCatalog(document, summary))
    throw Error("Summary drift");
}
export function publishLocal(pilots) {
  if (
    process.platform !== "darwin" ||
    process.arch !== "arm64" ||
    process.version !== "v24.21.0" ||
    pilots.platform !== "darwin" ||
    pilots.cancel !== "observed" ||
    pilots.network !== "denied" ||
    !["node", "python", "flutter"].every(
      (k) => JSON.stringify(pilots[k]) === '["pass","assertion","pass"]',
    )
  )
    throw Error("Missing local evidence");
  matrix(pilots);
  const source = fingerprint();
  const result = JSON.parse(
    execFileSync(process.execPath, ["scripts/check.mjs", "--case-map"], {
      cwd: root,
      encoding: "utf8",
    }),
  );
  if (source !== fingerprint()) throw Error("Source drift");
  const report = {
    version: 1,
    source,
    passed: result.passed,
    measured: result.conformance.totals,
    runners: catalog(result.passed),
    pilots,
    matrix: matrix(pilots),
  };
  const document = replaceCatalog(read("README.md"), render(report, source));
  writeFileSync(
    root + "contracts/capabilities.v1.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  writeFileSync(root + "README.md", document);
  return result.caseFiles;
}
