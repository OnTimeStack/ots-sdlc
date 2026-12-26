import ts from "typescript";
import { posix } from "node:path";
import type { ModuleEvidence } from "../domain/architecture.js";
import { staticAsset } from "../domain/project-layout.js";

// Resolve classic script globals in one page at a time. No compiler host
// fallback to disk, type packages, configuration, or code from the checkout.
export function browserEdges(
  pages: Map<string, string>,
  trees: Map<string, ts.SourceFile>,
  modules: ModuleEvidence[],
  gaps: Set<string>,
) {
  const byPath = new Map(modules.map((m) => [m.path, m]));
  const entries: { page: string; scripts: string[] }[] = [];
  let budget = 0;
  for (const [page, html] of pages) {
    const scripts: string[] = [],
      classic = new Map<string, ts.SourceFile>();
    const content = html.replace(/<!--[\s\S]*?-->/g, "");
    if (/<base\b/i.test(content)) gaps.add("unsupported-base");
    let found = 0;
    for (const [, attrs, body] of content.matchAll(
      /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi,
    )) {
      found++;
      const attr = (name: string) =>
        new RegExp(
          "(?:^|\\s)" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s]+))",
          "i",
        )
          .exec(attrs!)
          ?.slice(1)
          .find((s) => s !== undefined);
      if ((attrs!.match(/(?:^|\s)src\s*=/gi) ?? []).length > 1)
        gaps.add("ambiguous-script");
      const type = attr("type")?.toLowerCase();
      if (type === "application/json" || type === "application/ld+json")
        continue;
      const src = attr("src");
      if (!src) {
        if (body?.trim() || /\bsrc\b/i.test(attrs!))
          gaps.add("inline-or-unsupported-script");
        continue;
      }
      const root = page.includes("/") ? posix.dirname(page) : ".";
      const path = posix.join(root, src);
      if (
        !byPath.has(path) ||
        /^(?:\/\/|[a-z]+:)/i.test(src) ||
        path.startsWith("../")
      ) {
        gaps.add("unresolved-script");
        continue;
      }
      if (scripts.includes(path)) gaps.add("duplicate-script");
      scripts.push(path);
      if (type === "module" || staticAsset.test(path)) continue;
      const tree = trees.get(path);
      if (!tree || ts.isExternalModule(tree)) {
        gaps.add("invalid-classic-script");
        continue;
      }
      classic.set(path, tree);
    }
    if (found !== (content.match(/<script\b/gi) ?? []).length)
      gaps.add("unparsed-script");
    entries.push({ page, scripts });
    if (!classic.size) continue;
    for (const tree of classic.values())
      if ((budget += tree.text.length) > 8388608) throw Error();
    const program = ts.createProgram(
      [...classic.keys()],
      { allowJs: true, noResolve: true, noLib: true, types: [] },
      {
        getSourceFile: (p) => classic.get(p),
        fileExists: (p) => classic.has(p),
        readFile: (p) => classic.get(p)?.text,
        getDefaultLibFileName: () => "",
        writeFile: () => {},
        getCurrentDirectory: () => "",
        getDirectories: () => [],
        getCanonicalFileName: (p) => p,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
      },
    );
    const checker = program.getTypeChecker();
    for (const [path, tree] of classic) {
      const m = byPath.get(path)!;
      const refs = new Set(m.imports);
      function visit(n: ts.Node) {
        if (ts.isIdentifier(n)) {
          const symbol = ts.isShorthandPropertyAssignment(n.parent)
            ? checker.getShorthandAssignmentValueSymbol(n.parent)
            : checker.getSymbolAtLocation(n);
          for (const d of symbol?.declarations ?? []) {
            const source = d.getSourceFile().fileName;
            if (source !== path && classic.has(source)) refs.add(source);
          }
        }
        ts.forEachChild(n, visit);
      }
      visit(tree);
      m.imports = [...refs].sort();
    }
  }
  return entries;
}
