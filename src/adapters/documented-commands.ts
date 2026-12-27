import { posix } from "node:path";
import ts from "typescript";
import { adapterVersion } from "../domain/version.js";
import type { DocFinding, Page } from "../domain/documentation.js";

// Only compare literal checks on the same package identifier. Never import a
// verifier or evaluate expressions from an untrusted checkout.
function incompatible(text: string) {
  if (!text.includes("ots-sdlc")) return false;
  const file = ts.createSourceFile(
    "reference.js",
    text,
    ts.ScriptTarget.Latest,
  );
  const names = new Set<string>(),
    versions = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement)) continue;
    const call = statement.expression;
    if (
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      !["assert.equal", "assert.strictEqual"].includes(
        call.expression.getText(file),
      )
    )
      continue;
    const [prop, value] = call.arguments;
    if (
      !prop ||
      !value ||
      !ts.isPropertyAccessExpression(prop) ||
      !ts.isIdentifier(prop.expression) ||
      !ts.isStringLiteral(value)
    )
      continue;
    const key = prop.expression.text;
    if (prop.name.text === "name" && value.text === "ots-sdlc") names.add(key);
    if (prop.name.text === "version" && value.text !== adapterVersion)
      versions.add(key);
  }
  return [...names].some((key) => versions.has(key));
}

type Target = "file" | "directory" | "either";
export function documentedCommands(
  pages: Map<string, Page>,
  files: Set<string>,
  directories: Set<string>,
  sources: Map<string, string>,
  scripts: Map<string, string>,
  findings: DocFinding[],
) {
  const report = {
    references: 0,
    unverified: 0,
    execution: "unverified" as const,
  };
  const checked = new Set<string>();
  const problems = new Set<string>();
  function issue(rule: string, path: string) {
    if (problems.has(rule + ":" + path)) return;
    problems.add(rule + ":" + path);
    findings.push({ rule, path });
  }
  let lines = 0;
  function inspect(line: string, path: string, depth = 0) {
    if (depth > 16) {
      report.unverified++;
      return;
    }
    if (++lines > 4096 || line.length > 8192) throw Error("command-limit");
    // Outside this small grammar even a plausible path is not evidence.
    const complex = /[;&|\x60$*?\\{}()]/.test(line);
    const words = line
      .split(/\s+/)
      .map((w) => w.replace(/^(['"])(.+)\1$/, "$2"));
    let matched = false,
      unknown = complex;
    function reference(raw: string | undefined, kind: Target = "file") {
      if (!raw || !/^(?:\.\/)?[\w.@+-]+(?:\/[\w.@+-]+)*\/?$/.test(raw)) {
        unknown = true;
        return;
      }
      if (raw.endsWith("/") && kind === "file") {
        issue("missing-command-target", path);
        return;
      }
      const name = posix.normalize(raw).replace(/\/$/, "");
      if (name === ".." || name.startsWith("../")) {
        issue("unsafe-command-target", path);
        return;
      }
      if (/^(dist|build|coverage)(\/|$)/.test(name)) {
        unknown = true;
        return;
      }
      if (
        (kind !== "directory" && files.has(name)) ||
        (kind !== "file" && (name === "." || directories.has(name)))
      ) {
        matched = true;
        report.references++;
        const source = sources.get(name);
        if (source !== undefined && !checked.has(name)) {
          checked.add(name);
          if (incompatible(source)) issue("incompatible-engine-version", name);
        }
      } else issue("missing-command-target", path);
    }
    function flag(option: string, kind: Target = "file") {
      const i = words.indexOf(option);
      if (i >= 0) reference(words[i + 1], kind);
      else {
        const pair = words.find((w) => w.startsWith(option + "="));
        if (pair) reference(pair.slice(option.length + 1), kind);
      }
    }
    const [tool, arg] = words;
    const pkg =
      /^(?:npm|pnpm|yarn)\s+(?:run\s+([-\w:.]+)|(test|start|verify|check))(?=\s|$)/.exec(
        line,
      );
    if (pkg) {
      const name = (pkg[1] ?? pkg[2])!;
      const script = scripts.get(name);
      if (!script) issue("missing-npm-script", path);
      else {
        matched = true;
        report.references++;
        if (!checked.has("script:" + name)) {
          checked.add("script:" + name);
          inspect(script, "package.json", depth + 1);
        }
      }
    } else if (tool === "node") {
      if (arg === "--test") {
        for (const file of words.slice(2))
          if (!file.startsWith("-") && /\.[cm]?[tj]sx?$/.test(file))
            reference(file);
      } else if (!arg?.startsWith("-")) reference(arg);
    } else if (
      /^(?:(?:uv|poetry) run )?(?:pytest|python3? -m pytest)\b/.test(line)
    ) {
      for (const file of words.slice(words.indexOf("pytest") + 1))
        if (!file.startsWith("-") && /\.py(?:$|::)|\//.test(file))
          reference(file.split("::")[0], "either");
    } else if (/^python3? -m unittest\b/.test(line)) flag("-s", "directory");
    else if (/^python3? /.test(line) && arg?.endsWith(".py")) reference(arg);
    else if (tool === "go" && arg === "test") {
      for (const file of words.slice(2))
        if (file.startsWith("./"))
          reference(file.replace(/\/\.\.\.$/, ""), "either");
    } else if (tool === "cargo") flag("--manifest-path");
    else if (/^(?:\.\/)?(?:mvnw?|gradlew?)$/.test(tool!)) {
      if (tool!.startsWith("./")) reference(tool);
      flag("-f");
      flag("--file");
      flag("--project-dir", "directory");
    } else if (tool === "dotnet" && arg === "test") {
      if (words[2] && !words[2].startsWith("-")) reference(words[2], "either");
    } else if (/^(?:fvm )?(?:dart|flutter) test\b/.test(line)) {
      for (const file of words.slice(words.indexOf("test") + 1))
        if (
          !file.startsWith("-") &&
          (/\.dart$/.test(file) || file.includes("/"))
        )
          reference(file, "either");
    } else if (tool === "ctest") flag("--test-dir", "directory");
    else if (tool === "pg_prove" && arg && !arg.startsWith("-"))
      reference(arg, "either");
    else if (tool === "psql") {
      flag("-f");
      flag("--file");
    } else if (tool === "sqlite3") {
      for (const match of line.matchAll(/['"]\.read\s+([^\s'"]+)['"]/g))
        reference(match[1]);
    } else if (/^(terraform|tofu) test\b/.test(line))
      flag("-test-directory", "directory");
    else if (/^terminal(?:64)?(?:\.exe)?$/i.test(tool!)) {
      const config = words.find((w) => /^\/config:/i.test(w));
      if (config) reference(config.slice(8));
    }
    if (
      ["sqlite3", "psql", "node", "python", "python3"].includes(tool!) &&
      words.includes("<") &&
      !complex
    )
      flag("<");
    if (!matched || unknown) report.unverified++;
  }
  for (const [path, page] of pages) {
    if (path !== "README.md" && !path.startsWith("docs/")) continue;
    for (const match of page.prose.matchAll(
      /\b(?:use|install|requires?)\s+(?:(?:[\w,-]+|\d+(?:\.\d+)+)\s+){0,12}\bOTS SDLC\s+v?(\d+\.\d+\.\d+(?:-[\w.-]*\w)?)\b/gi,
    ))
      if (
        match[1] !== adapterVersion &&
        !/^\s*(?:\+|or (?:higher|later|newer)\b)/i.test(
          page.prose.slice(match.index! + match[0].length),
        )
      )
        issue("incompatible-engine-version", path);
    for (const line of page.code) inspect(line, path);
  }
  return report;
}
