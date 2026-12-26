import { posix } from "node:path";
import { familyOf } from "../domain/project-layout.js";
import type { Effect } from "../domain/architecture.js";

export function resolver(
  path: string,
  sources: Set<string>,
  gaps: Set<string>,
) {
  const imports = new Set<string>(),
    effects = new Set<Effect>();
  const dir = posix.dirname(path);
  const suffix = posix.extname(path).toLowerCase();
  const family = familyOf(path);
  const sameFamily = (p: string) =>
    familyOf(p) === family ||
    (["c", "cpp"].includes(family!) && ["c", "cpp"].includes(familyOf(p)!));
  const local = [...sources].filter((p) => p !== path && sameFamily(p));
  const stem = (s: string) =>
    s
      .slice(0, -posix.extname(s).length)
      .replace(/\/(?:__init__|mod|index)$/, "");
  const paths = local.map((p) => [p, stem(p)] as const);
  let probes = 0;
  function add(raw: string, mandatory = false) {
    if (
      ++probes > 512 ||
      raw.length > 180 ||
      !raw ||
      !/^[@a-zA-Z0-9_./:+\\-]+$/.test(raw)
    ) {
      gaps.add("unsupported-import");
      return;
    }
    const python = /^\.pyi?$/.test(suffix);
    const dotted = python || family === "java" || family === "csharp";
    const relative = python
      ? raw.startsWith(".")
      : raw.startsWith("./") ||
        raw.startsWith("../") ||
        (family === "dart" &&
          !raw.startsWith("package:") &&
          !raw.startsWith("dart/")) ||
        (mandatory && ["c", "cpp", "mql5"].includes(family!));
    let spec = raw
      .replaceAll("\\", "/")
      .replaceAll("::", "/")
      .replace(/^package:/, "");
    const library = suffix === ".rs" && spec.startsWith("crate/");
    if (library) spec = spec.slice(6);
    if (dotted) {
      const dots = spec.match(/^\.+/)?.[0].length ?? 0;
      spec =
        "../".repeat(Math.max(0, dots - 1)) +
        spec.slice(dots).replaceAll(".", "/");
    }
    spec = spec.replace(/^self\//, "./").replace(/^super\//, "../");
    // Crate-root imports must not bind to a same-named nested sibling.
    const exact = posix.normalize(
      posix.join(library ? (path.startsWith("src/") ? "src" : ".") : dir, spec),
    );
    if (relative && (exact.startsWith("../") || exact === "..")) {
      gaps.add("unresolved-import");
      return;
    }
    const simple = (s: string) => s.replaceAll("_", "").toLowerCase();
    const match = (list: string[]) => {
      if (!list.length) return false;
      if (list.length > 1) gaps.add("ambiguous-import");
      else imports.add(list[0]!);
      return true;
    };
    if (spec.startsWith("/")) {
      gaps.add("unresolved-import");
      return;
    }
    if (local.includes(exact)) {
      imports.add(exact);
      return;
    }
    if (relative && ["dart", "c", "cpp", "mql5"].includes(family!)) {
      gaps.add("unresolved-import");
      return;
    }
    if (match(paths.filter(([, s]) => s === exact).map(([p]) => p))) return;
    // Directory packages (Go, Dart and local infrastructure modules) have multiple files.
    if ([".go", ".tf"].includes(suffix)) {
      const dirs = new Set(
        local
          .map((p) => posix.dirname(p))
          .filter(
            (d) =>
              d !== "." &&
              (d === exact ||
                (!relative && (d === spec || spec.endsWith("/" + d)))),
          ),
      );
      if (dirs.size > 1) {
        gaps.add("ambiguous-import");
        return;
      }
      if (dirs.size) {
        for (const p of local) if (dirs.has(posix.dirname(p))) imports.add(p);
        return;
      }
    }
    if (library) {
      let parent = posix.dirname(exact);
      while (parent !== "." && parent !== "/") {
        if (match(paths.filter(([, s]) => s === parent).map(([p]) => p)))
          return;
        parent = posix.dirname(parent);
      }
      gaps.add("unresolved-import");
      return;
    }
    if (relative) {
      gaps.add("unresolved-import");
      return;
    }
    let parts = spec.split("/");
    if (suffix === ".dart" && raw.startsWith("package:"))
      parts = ["lib", ...parts.slice(1)];
    while (parts.length) {
      const name = parts.join("/");
      const matches = paths
        .filter(
          ([p, s]) =>
            p === name ||
            s === name ||
            s.endsWith("/" + name) ||
            p.endsWith("/" + name),
        )
        .map(([p]) => p);
      if (match(matches)) return;
      if (parts.length > 1 && suffix !== ".rs") {
        const tail = parts.at(-1)!;
        if (
          match(
            paths
              .filter(([, s]) => simple(posix.basename(s)) === simple(tail))
              .map(([p]) => p),
          )
        )
          return;
      }
      if (!dotted && suffix !== ".rs") break;
      parts.pop();
    }
    if (
      mandatory ||
      library ||
      raw.startsWith("super::") ||
      raw.startsWith("self::")
    ) {
      gaps.add("unresolved-import");
      return;
    }
    const key = raw
      .replaceAll("\\", "/")
      .replaceAll("::", "/")
      .replace(/^package:/, "");
    if (!/^[\w@][\w@./+-]*$/.test(key) || key.includes(".."))
      gaps.add("unsupported-import");
    else imports.add("package:" + key);
  }
  return { add, effects, imports };
}
