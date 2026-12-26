import ts from "typescript";
import { isBuiltin } from "node:module";
import { posix } from "node:path";
import { readProjectFile as read, projectFiles } from "./project-files.js";
function blocked(): never {
  throw Error("incomplete-scan");
}
import {
  type Effect,
  type ModuleEvidence,
  reviewSignals,
  alternatives,
  cycles,
} from "../domain/architecture.js";

const extensions = [
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
];
const testing = /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[^.]+$/i;
const signals = new Map<string, Effect>([
  ["document", "dom"],
  ["window", "dom"],
  ["navigator", "dom"],
  ["getContext", "canvas"],
  ["drawImage", "canvas"],
  ["OffscreenCanvas", "canvas"],
  ["fetch", "network"],
  ["XMLHttpRequest", "network"],
  ["WebSocket", "network"],
  ["localStorage", "storage"],
  ["sessionStorage", "storage"],
  ["indexedDB", "storage"],
  ["VideoEncoder", "media"],
  ["VideoFrame", "media"],
  ["AudioContext", "media"],
  ["process", "node"],
  ["Buffer", "node"],
]);
function parse(path: string, text: string) {
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  if (
    (tree as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] })
      .parseDiagnostics.length
  )
    blocked();
  const imports = new Set<string>(),
    effects = new Set<Effect>();
  let computed = false;
  function dependency(node: ts.Node | undefined) {
    if (node && ts.isStringLiteralLike(node)) imports.add(node.text);
    else computed = true;
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) dependency(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) dependency(node.expression);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require"))
    )
      dependency(node.arguments[0]);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      dependency(node.argument.literal);
    if (ts.isIdentifier(node)) {
      const effect = signals.get(node.text);
      if (effect) effects.add(effect);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return { imports, effects, computed, module: ts.isExternalModule(tree) };
}
function localTarget(from: string, spec: string, paths: Set<string>) {
  const path = posix.join(posix.dirname(from), spec);
  if (paths.has(path)) return path;
  // Only TS sources can refer to emitted JS that is absent from the source tree.
  const ext = posix.extname(path);
  if (ext && !/\.[cm]?tsx?$/.test(from)) return undefined;
  const substitutes: Record<string, string[]> = {
    ".js": [".ts", ".tsx"],
    ".mjs": [".mts"],
    ".cjs": [".cts"],
    ".jsx": [".tsx"],
  };
  const candidates = ext
    ? (substitutes[ext] ?? []).map(
        (suffix) => path.slice(0, -ext.length) + suffix,
      )
    : extensions.flatMap((suffix) => [path + suffix, path + "/index" + suffix]);
  const matches = candidates.filter((p) => paths.has(p));
  return matches.length === 1 ? matches[0] : undefined;
}
export function inspectArchitecture() {
  const files = projectFiles(
    (path) =>
      extensions.includes(posix.extname(path)) || path === "package.json",
  );
  const sources = new Set(
    files.filter(
      (p) =>
        p !== "package.json" && !testing.test(p) && !/\.d\.[cm]?ts$/.test(p),
    ),
  );
  const modules: ModuleEvidence[] = [];
  let bytes = 0,
    tests = 0,
    nodeTests = false,
    esm = false;
  const bundled = (path: string) => /^(assets|vendor)\//.test(path);
  const gaps = new Set<string>();
  const known = [
    "next",
    "react",
    "vue",
    "@angular/core",
    "svelte",
    "express",
    "fastify",
    "@nestjs/core",
  ];
  const declared = new Set<string>(),
    imported = new Set<string>();
  for (const path of files) {
    const text = read(path);
    if ((bytes += Buffer.byteLength(text)) > 8388608) blocked();
    if (path === "package.json") {
      const pkg = JSON.parse(text);
      for (const name of known)
        if (
          typeof pkg.dependencies?.[name] === "string" ||
          typeof pkg.devDependencies?.[name] === "string"
        )
          declared.add(name);

      continue;
    }
    if (!sources.has(path)) {
      if (testing.test(path)) {
        tests++;
        if (parse(path, text).imports.has("node:test")) nodeTests = true;
      }
      continue;
    }
    const parsed = parse(path, text);
    if (parsed.computed) gaps.add("computed-import");
    if (!bundled(path)) esm ||= parsed.module;
    const imports = new Set<string>();
    for (const spec of parsed.imports) {
      if (spec.startsWith("./") || spec.startsWith("../")) {
        const target = localTarget(path, spec, sources);
        if (target) imports.add(target);
        else gaps.add("unresolved-import");
      } else if (isBuiltin(spec)) {
        parsed.effects.add("node");
        imports.add("builtin:" + spec.replace(/^node:/, ""));
      } else if (
        /^(@[\w-]+\/)?[\w-]+(?:\/[\w.-]+)*$/.test(spec) &&
        spec.length < 180
      ) {
        imports.add("package:" + spec);
        if (!bundled(path))
          for (const name of known)
            if (spec === name || spec.startsWith(name + "/"))
              imported.add(name);
      } else gaps.add("unsupported-import");
    }
    modules.push({
      path,
      imports: [...imports].sort(),
      effects: [...parsed.effects].sort(),
    });
  }
  if (modules.some((m) => m.imports.length > 256)) blocked();
  const app = modules.filter((m) => !bundled(m.path));
  const assets = modules.filter((m) => bundled(m.path));
  if (!app.length) gaps.add("no-supported-source");
  const browser = app.some((m) => m.effects.includes("dom"));
  const node = app.some((m) => m.effects.includes("node"));
  return {
    scope: "static-js-ts",
    authorized: false,
    formalArchitecture: "unverified",
    observedShape:
      browser && esm && !node
        ? "browser-modules"
        : esm
          ? "modules"
          : "undetermined",
    frameworks: {
      declared: [...declared].sort(),
      imported: [...imported].sort(),
    },
    cycles: cycles(modules),
    signals: {
      browser,
      node,
      esm,
      tests,
      nodeTests,
      bundledFiles: assets.length,
      bundledNode: assets.some((m) => m.effects.includes("node")),
    },
    gaps: [...gaps].sort(),
    modules,
    alternatives,
    review: reviewSignals(app),
  };
}
