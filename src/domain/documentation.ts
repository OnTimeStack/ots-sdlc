import {
  stacks,
  familyOf,
  presentation,
  nativeTest,
  buildFile,
} from "./project-layout.js";
import {
  staticAsset,
  appPage,
  testPath,
  nodeTestEntry,
  directTest,
} from "./project-layout.js";
import { z } from "zod";

const file = z
  .string()
  .max(200)
  .regex(/^[\w@][\w@.+-]*(?:\/[\w@][\w@.+-]*)*$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const documentationSchema = z.strictObject({
  version: z.literal(1),
  files: z
    .array(
      z.strictObject({
        path: file,
        digest,
        kind: z.enum([
          "document",
          "source",
          "test",
          "page",
          "manifest",
          "asset",
        ]),
      }),
    )
    .min(1)
    .max(512),
});
export type DocSnapshot = z.infer<typeof documentationSchema>;
export function kind(
  path: string,
): DocSnapshot["files"][number]["kind"] | undefined {
  if (staticAsset.test(path)) return "asset";
  if (/\.md$/i.test(path)) return "document";
  if (/^(assets|vendor)\//.test(path)) return;
  if (appPage.test(path)) return "page";
  if (buildFile.test(path)) return "manifest";
  if (familyOf(path) || presentation.test(path))
    return nativeTest.test(path) ||
      testPath.test(path) ||
      nodeTestEntry.test(path)
      ? "test"
      : "source";
}
export type Page = {
  title: boolean;
  intro: boolean;
  headings: string[];
  prose: string;
  code: string[];
  targets: string[];
  routes: string[];
  scenarios: number;
  cases: string[];
  diagram: boolean;
};
export type DocFinding = { rule: string; path: string };
export type DocumentationEvidence = {
  snapshot: DocSnapshot;
  pages: Map<string, Page>;
  mediaInput: boolean;
  findings: DocFinding[];
  commands?: {
    references: number;
    unverified: number;
    execution: "unverified";
  };
};
const root = "README.md";
const aggregate = /^make (?:test|check)\b/;
const commandMatches = (c: string) =>
  aggregate.test(c) ||
  Object.values(stacks).some(({ command }) => command.test(c));
export const spec = /(?:^|\/)(?:[A-Z][A-Z0-9_-]*-\d+|PLAN|SPEC)\.md$/;
export function auditDocumentation(
  evidence: DocumentationEvidence,
  previous?: unknown,
) {
  const { snapshot, pages, mediaInput } = evidence;
  const findings = [...evidence.findings];
  const add = (rule: string, path = root) => findings.push({ rule, path });
  const readme = pages.get(root);
  const files = snapshot.files;
  const apps = files.filter((f) => f.kind === "page");
  const tests = files.some((f) => f.kind === "test");
  const software = files.some((f) => f.kind !== "document");
  const reachable = new Set<string>([root]);
  for (const path of reachable) {
    for (const link of pages.get(path)?.targets ?? [])
      if (pages.has(link)) reachable.add(link);
  }
  const guides = [...reachable].flatMap((p) => pages.get(p) ?? []);
  if (!readme) add("missing-readme");
  else {
    if (!readme.title) add("project-title");
    if (!readme.intro) add("purpose-before-setup");
    const has = (pattern: RegExp) =>
      guides.some((g) => g.headings.some((h) => pattern.test(h)));
    const usage =
      /\b(local use|usage|using|quick ?start|get(?:ting)? started|examples?|workflow|try|how to use|choose|edit)\b/i;
    const served =
      readme.code.some((c) => /^python3? -m http\.server\b/.test(c)) &&
      readme.routes.some((route) => route.endsWith("/index.html"));
    if (software && !served && !readme.headings.some((h) => usage.test(h)))
      add("first-use");
    if (
      software &&
      !served &&
      !has(
        /\b(local use|install\w*|setup|run|start|getting started|quick ?start|build)\b/i,
      )
    )
      add("setup");
    if (software && !guides.some((g) => g.code.some((s) => !commandMatches(s))))
      add("runnable-example");
    if (
      tests &&
      (!has(/\b(tests?|testing|verify|verification|checks)\b/i) ||
        !guides.some((g) => g.code.some((c) => commandMatches(c))))
    )
      add("verification-command");
    if (
      tests ||
      files.some((f) => f.kind === "source" && familyOf(f.path) === "rust")
    ) {
      const samples = guides.flatMap((g) => g.code).filter(commandMatches);
      for (const [family, { command: check }] of Object.entries(stacks)) {
        const source = files.find(
          (f) => f.kind === "source" && familyOf(f.path) === family,
        );
        if (source && !samples.some((c) => check.test(c)))
          add("missing-stack-test-command", source.path);
      }
    }
    for (const file of files.filter(
      (f) => f.kind === "test" && directTest.test(f.path),
    )) {
      if (
        !guides.some((g) =>
          g.code.some(
            (c) =>
              c.replace(/^node (?:\.\/)?/, "").split(/\s+/)[0] === file.path &&
              c.startsWith("node "),
          ),
        )
      )
        add("missing-test-instructions", file.path);
    }
    if (files.filter((f) => f.kind === "source").length >= 2) {
      if (!has(/\b(architecture|how it works|system boundary|design)\b/i))
        add("architecture");
      if (
        !has(
          /\b(source map|layout|modules|structure|components|project map)\b/i,
        )
      )
        add("project-layout");
    }
    if (
      apps.length &&
      !/\b(limit\w*|support\w*|require\w*|maximum|up to)\b/i.test(readme.prose)
    )
      add("browser-limits");
    if (
      mediaInput &&
      !readme.headings.some((h) =>
        /\b(privacy|data handling|data flow)\b/i.test(h),
      )
    )
      add("file-privacy");
    for (const { path } of apps) {
      if (
        !readme.routes.some(
          (route) =>
            route === path ||
            route.endsWith("/" + path) ||
            (route.startsWith("/") &&
              route === "/" + path.replace(/^(public|static)\//, "")),
        )
      )
        add("entry-point", path);
    }
    for (const [path, page] of pages) {
      if (!spec.test(path)) continue;
      if (!reachable.has(path)) add("unlinked-spec", path);
      if (!page.scenarios) add("acceptance-scenarios", path);
      if (
        tests &&
        apps.length &&
        (!page.headings.some((h) =>
          /\b(automated|unit|integration)\b/i.test(h),
        ) ||
          !page.headings.some((h) => /\b(browser|manual|human)\b/i.test(h)))
      )
        add("separate-browser-checks", path);
      if (
        !page.headings.some((h) =>
          /\b(tests?|checks|verification|validation)\b/i.test(h),
        )
      )
        add("verification-method", path);
    }
  }
  const changed: string[] = [],
    pending: string[] = [];
  let unknown = false;
  if (previous !== undefined) {
    const parsed = documentationSchema.safeParse(previous);
    if (
      !parsed.success ||
      parsed.data.files.some((f) => kind(f.path) !== f.kind) ||
      new Set(parsed.data.files.map((f) => f.path)).size !==
        parsed.data.files.length ||
      !parsed.data.files.some((f) => f.path === root && f.kind === "document")
    ) {
      return {
        verdict: "unknown",
        reason: "invalid-reference",
        authorized: false,
      };
    }
    const before = new Map(parsed.data.files.map((f) => [f.path, f]));
    const after = new Map(files.map((f) => [f.path, f]));
    const edited = new Set(
      files
        .filter(
          (f) =>
            f.kind === "document" &&
            reachable.has(f.path) &&
            f.digest !== before.get(f.path)?.digest,
        )
        .map((f) => f.path),
    );
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(path),
        current = after.get(path);
      if (old?.kind === current?.kind && old?.digest === current?.digest)
        continue;
      const kind = (current ?? old)!.kind;
      if (kind === "document") continue;
      changed.push(path);
      const mapped = guides.some((g) => g.targets.includes(path));
      const related = [...edited].some((p) => {
        const page = pages.get(p)!;
        if (kind === "page") return p === root;
        if (mapped) return page.targets.includes(path);
        if (kind === "test")
          return (
            page.targets.includes(path) ||
            page.headings.some((h) =>
              /\b(tests?|testing|verify|checks)\b/i.test(h),
            )
          );
        return page.targets.includes(path) || p === root;
      });
      if (!related) pending.push(path);
    }
    unknown = pending.length > 0;
  }
  return {
    verdict: findings.length ? "fail" : unknown ? "unknown" : "pass",
    authorized: false,
    scope: "documentation-structure",
    findings,
    commands: evidence.commands,
    changed,
    pending,
    coverage: {
      documents: pages.size,
      diagrams: guides.filter((p) => p.diagram).length,
      entryPoints: apps.length,
      specifications: [...pages.keys()].filter((p) => spec.test(p)).length,
    },
    review: [
      "Check task accuracy, audience and release claims.",
      "Verify commands and diagrams separately. A document edit alone cannot prove accuracy.",
    ],
  };
}
