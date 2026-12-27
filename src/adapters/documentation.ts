import { documentedCommands } from "./documented-commands.js";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import { Marked, type Tokens } from "marked";
import {
  bundleReader,
  projectFiles,
  readProjectFile,
} from "./project-files.js";
import {
  kind,
  type DocSnapshot,
  type Page,
  type DocFinding,
  type DocumentationEvidence,
} from "../domain/documentation.js";

const markdown = new Marked({ gfm: true });
function slug(text: string) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/ /g, "-");
}
function parse(text: string) {
  const tokens = markdown.lexer(text);
  const headers = tokens.filter(
    (t): t is Tokens.Heading => t.type === "heading",
  );
  const title =
    headers.filter((h) => h.depth === 1).length === 1 &&
    headers[0]?.depth === 1 &&
    !!headers[0]?.text.trim();
  const intro = tokens
    .slice(tokens.indexOf(headers[0]!) + 1)
    .find((t) => ["paragraph", "heading", "code"].includes(t.type));
  const sections = headers.filter((h) => {
    if (h.depth === 1) return false;
    for (let i = tokens.indexOf(h) + 1; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.type === "heading" && t.depth <= h.depth) return false;
      if (
        ["paragraph", "code", "table", "list"].includes(t.type) &&
        t.raw.trim()
      )
        return true;
    }
    return false;
  });
  const page: Page = {
    title,
    intro:
      intro?.type === "paragraph" &&
      intro.text.replace(/!?\[[^\]]*\]\([^)]*\)/g, "").trim().length >= 24,
    headings: sections.map((t) => t.text),
    prose: "",
    code: [],
    targets: [],
    routes: [],
    scenarios: 0,
    cases: [],
    diagram: false,
  };
  function record(value: unknown) {
    page.scenarios++;
    page.cases.push(
      createHash("sha256").update(JSON.stringify(value)).digest("hex"),
    );
  }
  const refs: { ref: string; navigation: boolean }[] = [];
  const anchors = new Set<string>();
  for (const { text: h } of headers) {
    const key = slug(h);
    let id = key,
      n = 0;
    while (anchors.has(id)) id = key + "-" + ++n;
    anchors.add(id);
  }
  markdown.walkTokens(tokens, (t) => {
    if (t.type === "link" || t.type === "image")
      refs.push({ ref: t.href, navigation: t.type === "link" });
    if (t.type === "html" && !t.raw.trim().startsWith("<!--"))
      for (const [tag, href] of t.raw.matchAll(
        /<(?:img|a)\s+[^>]*?\b(?:href|src)\s*=\s*["']([^"']+)["']/gi,
      ))
        refs.push({ ref: href!, navigation: /^<a\s/i.test(tag) });
    if (t.type === "code") {
      if (t.lang === "mermaid" && t.text.trim()) page.diagram = true;
      else if (
        /^(?:sh|shell|bash|zsh|console|powershell|cmd)?$/.test(t.lang ?? "")
      ) {
        for (const line of t.text.split("\n")) {
          const command = line.trim().replace(/^\$ /, "");
          if (command && !command.startsWith("#")) page.code.push(command);
        }
      }
    }
    if ((t.type === "text" && !t.tokens) || t.type === "codespan")
      page.prose += " " + t.text;
    if (
      (t.type === "paragraph" ||
        (t.type === "list_item" &&
          !t.tokens?.some((child) => child.type === "paragraph"))) &&
      /\bgiven\b.+\bwhen\b.+\bthen\b/i.test(t.text)
    )
      record(t.text.trim());
    if (
      t.type === "table" &&
      /^given$/i.test(t.header[0]?.text.trim()) &&
      /^when$/i.test(t.header[1]?.text.trim()) &&
      /^(then|expected)/i.test(t.header[2]?.text.trim())
    )
      for (const row of t.rows) {
        const test = row
          .slice(0, 3)
          .map((c: { text: string }) => c.text.trim());
        if (test.length === 3 && test.every(Boolean)) record(test);
      }
  });

  return { page, refs, anchors };
}
export function inspectDocumentation(): DocumentationEvidence {
  const members = new Set<string>();
  const directories = new Set<string>();
  const files = projectFiles((path) => !!kind(path), members, directories);
  const sources = new Map<string, string>();
  const snapshot: DocSnapshot = { version: 1, files: [] };
  const pages = new Map<string, Page>();
  const parsed = new Map<string, ReturnType<typeof parse>>();
  const findings: DocFinding[] = [];
  let mediaInput = false,
    bytes = 0;
  const scripts = new Map<string, string>();
  const bundle = bundleReader();
  for (const path of files) {
    if (kind(path) === "asset") {
      snapshot.files.push({
        path,
        kind: "asset",
        digest: createHash("sha256").update(bundle(path)).digest("hex"),
      });
      continue;
    }
    const text = readProjectFile(path);
    if ((bytes += Buffer.byteLength(text)) > 8388608) throw Error("limit");
    const type = kind(path)!;
    snapshot.files.push({
      path,
      kind: type,
      digest: createHash("sha256")
        .update(
          type === "document"
            ? text
                .replace(/<!--[^]*?-->/g, "")
                .replace(/\s+/g, " ")
                .trim()
            : text,
        )
        .digest("hex"),
    });
    if (/\.[cm]?[jt]s$/.test(path)) sources.set(path, text);
    if (path === "package.json") {
      const pkg = JSON.parse(text);
      for (const [k, v] of Object.entries(pkg.scripts ?? {}))
        if (typeof v === "string" && v.trim()) scripts.set(k, v.trim());
    }
    if (type === "page" && /<input\b[^>]*\btype\s*=\s*["']?file\b/i.test(text))
      mediaInput = true;
    if (type === "document") {
      const doc = parse(text);
      parsed.set(path, doc);
      pages.set(path, doc.page);
    }
  }
  for (const [path, { refs, page }] of parsed) {
    for (const { ref, navigation } of refs) {
      if (/^https?:\/\//i.test(ref)) {
        const url = new URL(ref);
        const route = decodeURIComponent(url.pathname);
        if (
          navigation &&
          (url.hostname === "127.0.0.1" ||
            url.hostname === "localhost" ||
            url.protocol === "https:")
        )
          page.routes.push(route.endsWith("/") ? route + "index.html" : route);
        continue;
      }
      if (/^mailto:/i.test(ref)) continue;
      const [raw, fragment] = ref.split("#");
      const name = decodeURIComponent(raw!.split("?")[0]!);
      const target = name
        ? posix
            .normalize(posix.join(posix.dirname(path), name))
            .replace(/\/$/, "")
        : path;
      if (
        !ref ||
        /^(?:\/|[a-z]+:)/i.test(name) ||
        name.includes("\\") ||
        target === ".." ||
        target.startsWith("../") ||
        !members.has(target)
      ) {
        findings.push({ rule: "invalid-local-target", path });
        continue;
      }
      if (navigation) {
        page.targets.push(target);
        page.routes.push(target);
      }
      if (
        fragment &&
        parsed.has(target) &&
        !parsed.get(target)!.anchors.has(decodeURIComponent(fragment))
      )
        findings.push({ rule: "missing-heading", path });
    }
  }
  const commands = documentedCommands(
    pages,
    new Set([...members].filter((name) => !directories.has(name))),
    directories,
    sources,
    scripts,
    findings,
  );
  return { snapshot, pages, mediaInput, findings, commands };
}
