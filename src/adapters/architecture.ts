import { portableModule } from "./portable.js";
import {
  portableSource,
  nativeTest,
  buildFile,
} from "../domain/project-layout.js";
import { createHash } from "node:crypto";
import { browserEdges } from "./browser-scripts.js";
import {
  staticAsset,
  appPage,
  testPath,
  directTest,
} from "../domain/project-layout.js";
import ts from "typescript";
import { isBuiltin } from "node:module";
import { posix } from "node:path";
import {
  bundleReader,
  readProjectFile as read,
  projectFiles,
} from "./project-files.js";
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
const testing = (p: string) =>
  testPath.test(p) || directTest.test(p) || nativeTest.test(p);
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
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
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
      if (
        effect &&
        !(
          effect === "node" &&
          ts.isMethodDeclaration(node.parent) &&
          node.parent.name === node
        )
      )
        effects.add(effect);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return {
    tree,
    imports,
    effects,
    computed,
    module: ts.isExternalModule(tree),
  };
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
      (portableSource.test(path) &&
        !buildFile.test(path) &&
        !staticAsset.test(path)) ||
      appPage.test(path) ||
      extensions.includes(posix.extname(path)) ||
      path === "package.json",
  );
  const sources = new Set(
    files.filter(
      (p) =>
        !appPage.test(p) &&
        p !== "package.json" &&
        !testing(p) &&
        !/\.d\.[cm]?ts$/.test(p),
    ),
  );
  const modules: ModuleEvidence[] = [];
  const portable: string[] = [];
  let bytes = 0,
    tests = 0,
    nodeTests = false,
    esm = false;
  const bundled = (path: string) =>
    staticAsset.test(path) || /^(assets|vendor)\//.test(path);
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
  const pages = new Map<string, string>(),
    trees = new Map<string, ts.SourceFile>();
  const bundle = bundleReader(),
    opaque: string[] = [];
  for (const path of files) {
    if (staticAsset.test(path)) {
      opaque.push(path);
      const hash = createHash("sha256").update(bundle(path)).digest("hex");
      modules.push({ path, imports: ["package:sha256-" + hash], effects: [] });
      continue;
    }
    const text = read(path);
    if ((bytes += Buffer.byteLength(text)) > 8388608) blocked();
    if (appPage.test(path)) {
      pages.set(path, text);
      continue;
    }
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
    if (portableSource.test(path)) {
      if (testing(path)) tests++;
      else {
        portable.push(path);
        modules.push(portableModule(path, text, sources));
        if (/\.rs$/.test(path) && /#\[test\]/.test(text)) tests++;
      }
      continue;
    }
    if (!sources.has(path)) {
      if (testing(path)) {
        tests++;
        if (parse(path, text).imports.has("node:test")) nodeTests = true;
      }
      continue;
    }
    const parsed = parse(path, text);
    trees.set(path, parsed.tree);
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
  const entries = browserEdges(pages, trees, modules, gaps);
  if (modules.some((m) => m.imports.length > 256)) blocked();
  const app = modules.filter((m) => !bundled(m.path));
  const assets = modules.filter((m) => bundled(m.path));
  if (!app.length) gaps.add("no-supported-source");
  const browser = pages.size > 0 || app.some((m) => m.effects.includes("dom"));
  const node = app.some((m) => m.effects.includes("node"));
  return {
    scope: portable.length ? "portable-static" : "static-js-ts",
    portable,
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
    entries,
    opaque,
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
    patterns: [
      "Default to plain functions for one implementation. No extra interface to maintain.",
      ...(browser
        ? [
            "Adapter can isolate browser APIs for testing, at the cost of an extra mapping boundary.",
          ]
        : []),
      ...(app.some((m) => m.imports.length > 1)
        ? [
            "Strategy can swap algorithms behind one contract. Avoid it when variants differ in purpose or there is only one.",
          ]
        : []),
    ],
    recommendation:
      browser && app.some((m) => !m.effects.length)
        ? {
            decision: "functional-core",
            reason:
              "Keep calculations independently testable while isolating browser I/O. Extra wiring is the cost. Compare keeping the current modules first.",
          }
        : {
            decision: "modular",
            reason:
              "Preserve current boundaries until testing or integration costs justify additional layers.",
          },
    alternatives,
    review: reviewSignals(app),
  };
}
