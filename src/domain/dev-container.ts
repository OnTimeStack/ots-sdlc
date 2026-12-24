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
export type ModuleHints = {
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
    else add(runtime, version);
  }
  if (!runtimes.length) throw new ProfileIssue("unknown-stack");
  if (modules.some((m) => m.compose)) warnings.add("review-compose-services");
  return {
    runtimes,
    tools: [...tools].sort(),
    warnings: [...warnings].sort(),
    config: {
      name: "Development - " + runtimes.join(" + "),
      image:
        "mcr.microsoft.com/devcontainers/base:bookworm@sha256:06701e75787b0b948709e803f95b42cabf37607b1c308c57471d6f0252149d87",
      remoteUser: "vscode",
      features,
    },
  };
}
