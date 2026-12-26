export const baseImage =
  "mcr.microsoft.com/devcontainers/base:bookworm@sha256:06701e75787b0b948709e803f95b42cabf37607b1c308c57471d6f0252149d87";
// Only fixed feature IDs and validated numeric versions cross the project boundary.
const releases = {
  node: "2.1.2",
  python: "1.8.2",
  go: "1.4.1",
  rust: "1.6.1",
  java: "1.8.3",
  dotnet: "2.5.0",
};
type Runtime = keyof typeof releases;
const extraTools = [
  "c",
  "cpp",
  "dart",
  "flutter",
  "mql5",
  "sql",
  "terraform",
  "arduino",
] as const;
export type ExtraTool = (typeof extraTools)[number];
export type ModuleHints = {
  extra?: ExtraTool[];
  node?: { pins: string[]; range?: string; manager?: string; locks: string[] };
  python?: { pins: string[]; range?: string; locks: string[] };
  go?: string;
  rust?: string;
  java?: { version: string; maven: boolean; gradle: boolean };
  dotnet?: string;
  compose: boolean;
};

export class ProfileIssue extends Error {}
function conflict(): never {
  throw new ProfileIssue("conflicting-or-unsupported-version");
}
function numeric(text: string) {
  if (!/^[1-9]\d{0,2}(?:\.(?:0|[1-9]\d{0,2})){0,2}$/.test(text)) conflict();
  return text
    .split(".")
    .reduce((n, v, i) => n + Number(v) * 1000 ** (2 - i), 0);
}

// A partial pin denotes a family. Only select a family entirely within the range.
function select(pins: string[], ranges: string[], fallback: string) {
  // Use base 1000 to order bounded major, minor and patch components.
  const lower: string[] = [];
  let min = 0,
    max = 1e9;
  function restrict(raw: string, op: string) {
    const n = numeric(raw);
    const width = 1000 ** (3 - raw.split(".").length);
    if (op === "<") {
      max = Math.min(max, n);
      return;
    }
    min = Math.max(min, n);
    lower.push(raw);
    if (!op) max = Math.min(max, n + width);
    else if (op === "^" && n >= 1e6)
      max = Math.min(max, (Math.floor(n / 1e6) + 1) * 1e6);
    else if (op !== ">=") conflict();
  }
  for (const pin of pins) restrict(pin, "");
  for (const range of ranges) {
    for (const term of range.trim().split(/[,\s]+/)) {
      const match = /^(>=|<|\^)?(\d+(?:\.\d+){0,2})(?:\.x)?$/.exec(term);
      if (!match) conflict();
      restrict(match[2]!, match[1] ?? "");
    }
  }
  for (const candidate of [
    fallback,
    ...lower.sort((a, b) => a.length - b.length || a.localeCompare(b)),
  ]) {
    const n = numeric(candidate);
    if (n >= min && n + 1000 ** (3 - candidate.split(".").length) <= max)
      return candidate;
  }
  return conflict();
}
function unique(values: string[]) {
  if (new Set(values).size > 1)
    throw new ProfileIssue("conflicting-package-managers");
  return values[0];
}
export function planContainer(modules: ModuleHints[]) {
  const features: Record<string, Record<string, string | boolean>> = {};
  const runtimes: string[] = [];
  const tools = new Set<string>();
  const warnings = new Set<string>();
  function add(
    runtime: Runtime,
    version: string,
    options: Record<string, string | boolean> = {},
  ) {
    if (version !== "latest") numeric(version);
    if (version.split(".").length < 3) warnings.add("floating-runtime");
    features[
      "ghcr.io/devcontainers/features/" + runtime + ":" + releases[runtime]
    ] = { version, ...options };
    runtimes.push(runtime);
  }
  const nodes = modules.flatMap((m) => m.node ?? []);
  if (nodes.length) {
    const opts: Record<string, string | boolean> = {
      installYarnUsingApt: false,
      pnpmVersion: "none",
    };
    const pins = new Map<string, string>();
    for (const node of nodes) {
      const manager = node.manager?.match(
        /^(npm|pnpm|yarn)@(\d+\.\d+\.\d+)(?:\+sha(?:224|512)\.[a-f0-9]+)?$/,
      );
      if (node.manager !== undefined && !manager)
        throw new ProfileIssue("unsupported-package-manager");
      const tool = unique([...node.locks, ...(manager ? [manager[1]!] : [])]);
      if (tool) tools.add(tool);
      if (manager && tool) {
        const pin = manager[2]!;
        numeric(pin);
        if (pins.has(tool) && pins.get(tool) !== pin) conflict();
        pins.set(tool, pin);
        if (tool !== "yarn") opts[tool + "Version"] = pin;
        else warnings.add("verify-yarn-version");
      }
      if (tool === "yarn") opts.installYarnUsingApt = true;
      if (tool && !manager) warnings.add("unpinned-package-manager");
      if (tool === "pnpm" && !pins.has(tool)) opts.pnpmVersion = "latest";
    }
    add(
      "node",
      select(
        nodes.flatMap((n) => n.pins),
        nodes.flatMap((n) => (n.range === undefined ? [] : [n.range])),
        "24",
      ),
      opts,
    );
  }
  const python = modules.flatMap((m) => m.python ?? []);
  if (python.length) {
    for (const py of python) {
      const tool = unique(py.locks);
      if (tool) {
        tools.add(tool);
        warnings.add("verify-python-package-manager");
      }
    }
    add(
      "python",
      select(
        python.flatMap((p) => p.pins),
        python.flatMap((p) => (p.range === undefined ? [] : [p.range])),
        "3.13",
      ),
      { installTools: false },
    );
  }
  let goVersion: string | undefined;
  for (const runtime of ["go", "rust", "java", "dotnet"] as const) {
    const versions = modules.flatMap((m) => {
      const v = m[runtime];
      return v === undefined ? [] : [typeof v === "string" ? v : v.version];
    });
    if (!versions.length) continue;
    const pins = versions.filter(Boolean);
    const version = pins.length
      ? select(pins, [], pins[0]!)
      : runtime === "java"
        ? "21"
        : "latest";
    if (runtime === "java")
      add(runtime, version, {
        installMaven: modules.some((m) => m.java?.maven),
        installGradle: modules.some((m) => m.java?.gradle),
      });
    else if (runtime === "go") {
      goVersion = version;
      add(runtime, version, { installGoTools: false });
    } else add(runtime, version);
  }
  const extra = extraTools.filter((id) =>
    modules.some((m) => m.extra?.includes(id)),
  );
  if (extra.includes("flutter") && !extra.includes("dart"))
    extra.unshift("dart");
  runtimes.push(...extra);
  if (!runtimes.length) throw new ProfileIssue("unknown-stack");
  if (modules.some((m) => m.compose)) warnings.add("review-compose-services");
  const dockerfile =
    extra.length || goVersion
      ? buildRecipe(extra, tools, warnings, goVersion)
      : undefined;
  return {
    ...(dockerfile ? { dockerfile } : {}),
    runtimes,
    tools: [...tools].sort(),
    warnings: [...warnings].sort(),
    config: {
      name: "Development - " + runtimes.join(" + "),
      ...(dockerfile
        ? {
            build: {
              dockerfile: ".sdlc-container/Dockerfile",
              context: ".sdlc-container",
            },
          }
        : { image: baseImage }),
      remoteUser: "vscode",
      features,
    },
  };
}

// All build instructions are fixed by policy. Project data only selects capabilities.
function buildRecipe(
  extra: ExtraTool[],
  tools: Set<string>,
  warnings: Set<string>,
  goVersion?: string,
) {
  const stages: string[] = [],
    setup: string[] = [];
  const packages = new Set<string>();
  if (goVersion) {
    const legacy = /^1\.20(?:\.|$)/.test(goVersion);
    // Tool build requirements are independent of the compiler used by the module.
    stages.push(
      "FROM golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e AS go_tools",
      "ENV GOTOOLCHAIN=local GOBIN=/opt/go-tools",
    );
    for (const module of [
      ...(legacy ? [] : ["golang.org/x/tools/gopls@v0.25.0"]),
      "honnef.co/go/tools/cmd/staticcheck@v0.8.2",
      "github.com/mgechev/revive@v1.18.0",
      ...(legacy ? [] : ["github.com/go-delve/delve/cmd/dlv@v1.28.0"]),
      "github.com/cweill/gotests/gotests@v1.10.0",
      "github.com/josharian/impl@v1.5.0",
      "github.com/fatih/gomodifytags@v1.17.0",
      "github.com/haya14busa/goplay/cmd/goplay@v1.0.0",
      "golang.org/x/lint/golint@v0.0.0-20241112194109-818c5a804067",
      "github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0",
    ]) {
      stages.push("RUN go install " + module);
      tools.add(module.split("@")[0]!.split("/").at(-1)!);
    }
    setup.push("COPY --from=go_tools /opt/go-tools/ /usr/local/bin/");
    if (legacy) {
      stages.push(
        "FROM golang:1.22.12-bookworm@sha256:3d699e4d15d0f8f13c9195c0632a16702b8cbdece2955af1c23b37ae5d55a253 AS go_legacy",
        "ENV GOTOOLCHAIN=local GOBIN=/opt/legacy",
        "RUN go install golang.org/x/tools/gopls@v0.15.3",
        "RUN go install github.com/go-delve/delve/cmd/dlv@v1.22.1",
      );
      tools.add("gopls");
      tools.add("dlv");
      setup.push("COPY --from=go_legacy /opt/legacy/ /usr/local/bin/");
    }
  }
  if (extra.includes("terraform")) {
    stages.push("FROM hashicorp/terraform:1.10.5 AS terraform");
    setup.push("COPY --from=terraform /bin/terraform /usr/local/bin/terraform");
    tools.add("terraform");
  }
  if (extra.includes("sql")) {
    for (const item of ["sqlite3", "postgresql-client"]) packages.add(item);
    warnings.add("verify-database-dialect");
  }
  if (extra.some((id) => ["c", "cpp", "arduino"].includes(id))) {
    for (const item of [
      "build-essential",
      "clang",
      "cmake",
      "ninja-build",
      "gdb",
    ])
      packages.add(item);
  }
  if (extra.includes("arduino")) {
    packages.add("arduino-core-avr");
    warnings.add("verify-board-and-hardware");
  }
  if (extra.includes("mql5")) {
    packages.add("clang-format");
    packages.add("clang");
    packages.add("g++");
    packages.add("python3");
    warnings.add("external-metaeditor-and-strategy-tester-required");
  }
  if (extra.includes("flutter")) {
    for (const item of [
      "git",
      "curl",
      "unzip",
      "xz-utils",
      "zip",
      "libglu1-mesa",
    ])
      packages.add(item);
    setup.push(
      "RUN git clone --depth 1 --branch 3.35.0 https://github.com/flutter/flutter.git /opt/flutter && chown -R vscode:vscode /opt/flutter",
      "ENV PATH=/opt/flutter/bin:$PATH",
    );
    tools.add("flutter");
    warnings.add("verify-flutter-target-sdk");
  } else if (extra.includes("dart")) {
    stages.push("FROM dart:3.9.0 AS dart");
    setup.push(
      "COPY --from=dart /usr/lib/dart /usr/lib/dart",
      "ENV PATH=/usr/lib/dart/bin:$PATH",
    );
    tools.add("dart");
  }
  stages.push("FROM " + baseImage);
  if (packages.size) {
    const list = [...packages].sort();
    for (const pkg of list) tools.add(pkg);
    stages.push(
      "RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends " +
        list.join(" ") +
        " && rm -rf /var/lib/apt/lists/*",
    );
  }
  warnings.add("verify-build-dependencies");
  return [...stages, ...setup, ""].join("\n");
}
