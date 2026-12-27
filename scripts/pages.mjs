// Generate a self-contained Pages workflow from reviewed GitHub rules.
// Only standard Node modules and the hosted GitHub CLI run on the worker.
import { readFileSync } from "node:fs";

export function checks(rules) {
  if (!Array.isArray(rules) || rules.length >= 100)
    throw Error("Check rule pagination");
  if (!rules.some((r) => r.type === "pull_request"))
    throw Error("Require a pull request");
  const rows = rules
    .filter((r) => r.type === "required_status_checks")
    .flatMap((r) => {
      if (r.parameters.strict_required_status_checks_policy !== true)
        throw Error("Require current checks");
      return r.parameters.required_status_checks.map(
        ({ context, integration_id: id }) => {
          if (
            typeof context !== "string" ||
            !context.trim() ||
            /[\p{C}\p{Zl}\p{Zp}$]/u.test(context) ||
            !Number.isSafeInteger(id) ||
            id < 1
          )
            throw Error("Invalid publisher or check");
          return [context, id];
        },
      );
    });
  if (
    !rows.some(
      ([name, id]) => name === "OTS SDLC governance" && id === 15368,
    ) ||
    new Set(rows.map(([name]) => name)).size !== rows.length
  )
    throw Error("Missing governance or duplicate name");
  return rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function ready(head, sha, expected, rules, page) {
  if (!/^[a-f0-9]{40}$/.test(sha) || head !== sha)
    throw Error("Superseded revision");
  if (JSON.stringify(checks(rules)) !== JSON.stringify(expected))
    throw Error("Review changed branch protection");
  if (page.total_count !== page.check_runs.length || page.total_count > 100)
    throw Error("Incomplete result set");
  let complete = true;
  for (const [name, id] of expected) {
    const matches = page.check_runs.filter((r) => r.name === name);
    if (!matches.length) {
      complete = false;
      continue;
    }
    const [row] = matches;
    if (matches.length !== 1 || row.head_sha !== sha || row.app?.id !== id)
      throw Error("Ambiguous or untrusted check");
    if (row.status !== "completed") {
      complete = false;
      continue;
    }
    if (row.conclusion !== "success")
      throw Error("Required check did not pass");
  }
  return complete;
}

async function gate(attempts) {
  const { execFileSync } = await import("node:child_process");
  const { GITHUB_SHA: sha, GITHUB_REPOSITORY: repo, REQUIRED } = process.env;
  const api = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", "repos/" + repo + "/" + path], {
        encoding: "utf8",
        maxBuffer: 8388608,
        timeout: 30000,
      }),
    );
  for (let i = 0; i < attempts; i++) {
    const rules = api("rules/branches/main?per_page=100");
    const page = api("commits/" + sha + "/check-runs?filter=all&per_page=100");
    const head = api("git/ref/heads/main").object.sha;
    if (ready(head, sha, JSON.parse(REQUIRED), rules, page)) return;
    if (i + 1 < attempts)
      await new Promise((resolve) => setTimeout(resolve, 20000));
  }
  throw Error("Missing or pending checks");
}

export function safePath(path) {
  return (
    path === ".nojekyll" ||
    path.split("/").every((p) => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(p))
  );
}

export async function inventory(root, site) {
  const { readdirSync, readFileSync, lstatSync } = await import("node:fs");
  const { createHash } = await import("node:crypto");
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  if (!lstatSync(root).isDirectory())
    throw Error("Expected a static directory");
  const files = [];
  function visit(dir) {
    for (const name of readdirSync(root + "/" + dir)) {
      const path = dir + name;
      const entry = lstatSync(root + "/" + path);
      if (
        !safePath(path) ||
        (!entry.isDirectory() && (!entry.isFile() || entry.nlink !== 1))
      )
        throw Error("Unsafe Pages entry");
      if (entry.isDirectory()) visit(path + "/");
      else files.push(path);
    }
  }
  visit("");
  if (!files.includes("index.html")) throw Error("Missing index.html");
  if (site === null) return;
  if (!site) throw Error("Missing deployment URL");
  const base = new URL(site.endsWith("/") ? site : site + "/");
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw Error("Invalid Pages URL");
  for (const path of files) {
    if (path === ".nojekyll") continue;
    const expected = hash(readFileSync(root + "/" + path));
    for (let i = 0; i < 5; i++) {
      const url = new URL(path === "index.html" ? "" : path, base);
      url.searchParams.set("revision", process.env.GITHUB_SHA);
      const res = await fetch(url, {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
      if (res.ok && hash(new Uint8Array(await res.arrayBuffer())) === expected)
        break;
      if (i === 4)
        throw Error("Public bytes differ from the approved revision");
      await new Promise((resolve) => setTimeout(resolve, 10000));
    }
  }
  console.log("Verified Pages inventory", files.length);
}

export function workflow(root, rules) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(root) || root === "node_modules")
    throw Error("Use a single static directory");
  const pinned = JSON.stringify(checks(rules)).replaceAll("'", "''");
  const script = (...body) =>
    ["node --input-type=module <<'NODE'", ...body, "NODE"]
      .join("\n")
      .split("\n")
      .map((line) => (line ? "          " + line : ""))
      .join("\n");
  const verify = (n) => script(checks, ready, gate, "await gate(" + n + ");");
  const scan = (url) =>
    script(
      safePath,
      inventory,
      'await inventory("' + root + '", ' + url + ");",
    );
  const checkout = `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          ref: \${{ github.sha }}
          persist-credentials: false`;
  return `# Generated by OTS SDLC. Review required publishers before activation.
name: Deploy website
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions: {}
env:
  REQUIRED: '${pinned}'
jobs:
  package:
    name: Check main and package the website
    if: github.ref == 'refs/heads/main' && vars.OTS_PAGES_ENABLED == 'true'
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      checks: read
    steps:
      - name: Wait for all required checks on this commit
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
${verify(75)}
${checkout}
      - name: Validate static files
        run: |
${scan("null")}
      - uses: actions/upload-pages-artifact@184611a949513b20f61dfa428290541c8711cfdf
        with:
          path: '${root}'
          include-hidden-files: true
          retention-days: 1
          name: site-\${{ github.run_attempt }}

  deploy:
    name: Publish to GitHub Pages
    needs: package
    if: github.ref == 'refs/heads/main' && vars.OTS_PAGES_ENABLED == 'true'
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    concurrency:
      group: pages-production
      cancel-in-progress: false
    outputs:
      site: \${{ steps.publish.outputs.page_url }}
    environment:
      name: github-pages
      url: \${{ steps.publish.outputs.page_url }}
    permissions:
      contents: read
      checks: read
      pages: write
      id-token: write
    steps:
      - name: Recheck the latest revision and publishers before deployment
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
${verify(1)}
      - id: publish
        uses: actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346
        with:
          artifact_name: site-\${{ github.run_attempt }}

  verify:
    name: Compare published files with the approved commit
    needs: deploy
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
${checkout}
      - name: Verify public bytes without executing downloaded code
        env:
          SITE: \${{ needs.deploy.outputs.site }}
        run: |
${scan("process.env.SITE")}
`;
}

if (import.meta.main) {
  if (process.argv.length !== 3)
    throw Error("Expected a static directory name and rules on stdin");
  process.stdout.write(
    workflow(process.argv[2], JSON.parse(readFileSync(0, "utf8"))),
  );
}
