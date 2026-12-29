// Private supervisor adapter. Never launch a project server or package script.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { once } from "node:events";
import { dirname, join, resolve, extname, sep, isAbsolute } from "node:path";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { z } from "zod";
import { bundleReader } from "../dist/adapters/project-files.js";
import { restricted } from "../dist/adapters/local.js";
import { digest } from "../dist/domain/workflow.js";
import { collectLighthouse } from "./lighthouse.mjs";
import { observeOrca } from "./orca-reader.mjs";

const run = promisify(execFile);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
function requireValid(value) {
  if (!value) throw Error("Browser collection held");
}
const binary = z.strictObject({
  path: z.string().refine(isAbsolute),
  sha256: digest,
});
const path = z
  .string()
  .max(200)
  .regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/)
  .refine((v) => !v.split("/").includes("node_modules"));
const phrase = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .regex(/^[^\x00-\x1f]+$/);
export const collectorConfig = z.strictObject({
  version: z.literal(1),
  syntheticOnly: z.literal(true),
  port: z.int().min(1024).max(65535),
  lighthouse: binary,
  chrome: binary,
  reader: z.strictObject({
    kind: z.literal("orca"),
    // Pin the independent operator's scope before collecting any observations.
    additionalScenarios: z.array(digest).max(64)
      .refine((rows) => new Set(rows).size === rows.length),
    docker: binary,
    image: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  }),
  directory: z.union([path, z.literal(".")]),
  files: z.array(path).min(1).max(512),
  pages: z
    .array(
      z.strictObject({
        route: z.string().max(201),
        phrases: z
          .array(phrase)
          .length(2)
          .refine((a) => a[0].toLowerCase() !== a[1].toLowerCase()),
      }),
    )
    .min(1)
    .max(100),
});
const mime = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
};
export function bindPreview(config, web) {
  const c = collectorConfig.parse(config);
  requireValid(
    c.files.every((file) => Object.hasOwn(mime, extname(file))) &&
      new Set(c.files).size === c.files.length,
  );
  requireValid(c.pages.length === web.pages.length);
  return c.pages.map(({ route, phrases }, index) => {
    const file = route.slice(1) + (route.endsWith("/") ? "index.html" : "");
    const expectedUrl = "http://127.0.0.1:" + c.port + route;
    requireValid(
      route.startsWith("/") &&
        c.files.includes(file) &&
        extname(file) === ".html" &&
        sha(expectedUrl) === web.pages[index].target,
    );
    return { expectedUrl, phrases };
  });
}
function trusted(binary, root) {
  const exe = realpathSync(binary.path);
  requireValid(
    !exe.startsWith(root + sep) &&
      lstatSync(exe).isFile() &&
      sha(readFileSync(exe)) === binary.sha256,
  );
  return exe;
}
function preserve(dir, bytes) {
  const id = sha(bytes),
    file = join(dir, id);
  if (!existsSync(file))
    writeFileSync(file, bytes, { mode: 0o600, flag: "wx" });
  restricted(file);
  requireValid(sha(readFileSync(file)) === id);
  return id;
}
const readerEvidence = z.strictObject({
  scenario: digest,
  candidate: digest,
  reader: phrase,
  platform: phrase,
  method: z.literal("screen-reader-session"),
  result: z.literal("pass"),
  artifact: digest,
});

// The two automatic focus observations never stand in for additional
// combinations of platform, language, reader and task in the frozen grant.
export function readerSessions(input, expected, candidate) {
  const rows = z.array(readerEvidence).max(64).parse(input.readerSessions ?? []);
  requireValid(
    rows.length === expected.length &&
    rows.every((r, i) => r.scenario === expected[i] && r.candidate === candidate) &&
    new Set(rows.map((r) => r.artifact)).size === rows.length,
  );
  return rows;
}

export function mergeBrowser(input, browser, expected) {
  const { readerSessions: sessions, ...native } = input;
  const verified = readerSessions(input, expected, browser.candidate);
  requireValid(
    input.candidate === browser.candidate &&
    JSON.stringify(verified) === JSON.stringify(browser.readerSessions),
  );
  const web = input.website;
  requireValid(
    input.surface === "ui" &&
      web.kind === "website" &&
      web.pages.length === browser.pages.length &&
      !Object.hasOwn(input.checks, "screenReader"),
  );
  const pages = web.pages.map((page, i) => {
    requireValid(
      !Object.hasOwn(page, "runs") && page.target === browser.pages[i].target,
    );
    return { ...page, runs: browser.pages[i].runs };
  });
  return {
    ...native,
    website: { ...web, pages },
    checks: { ...input.checks, screenReader: browser.screenReader },
  };
}
export async function collectBrowser({
  dir,
  config,
  web,
  candidate,
  snapshot,
}) {
  const c = collectorConfig.parse(config),
    requests = bindPreview(c, web);
  const root = process.cwd();
  restricted(dir, true);
  requireValid(!dir.startsWith(root + sep) && snapshot() === candidate);
  const lighthouse = trusted(c.lighthouse, root),
    chromePath = trusted(c.chrome, root),
    dockerPath = trusted(c.reader.docker, root);
  const output = join(dir, "artifacts");
  if (!existsSync(output)) mkdirSync(output, { mode: 0o700 });
  restricted(output, true);
  const read = bundleReader(),
    files = new Map();
  for (const file of c.files) files.set(file, read(resolve(c.directory, file)));
  requireValid(snapshot() === candidate);
  const server = createServer((req, res) => {
    const route = req.url.slice(1),
      file = route + (route === "" || route.endsWith("/") ? "index.html" : "");
    if (
      req.headers.host !== "127.0.0.1:" + c.port ||
      req.method !== "GET" ||
      !req.url.startsWith("/") ||
      !files.has(file)
    ) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": mime[extname(file)],
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'",
    });
    res.end(files.get(file));
  });
  const scratch = mkdtempSync(join(dir, "preview-"));
  try {
    const site = join(scratch, "site");
    for (const [name, data] of files) {
      mkdirSync(dirname(join(site, name)), { recursive: true, mode: 0o755 });
      writeFileSync(join(site, name), data, { flag: "wx", mode: 0o644 });
    }
    server.listen(c.port, "127.0.0.1");
    await once(server, "listening");
    const pages = [],
      sessions = [];
    for (const [i, { expectedUrl, phrases }] of requests.entries()) {
      const target = web.pages[i].target;
      const runs = await collectLighthouse({
        candidate,
        snapshot,
        target,
        expectedUrl,
        version: web.version,
        measure: async ({ profile }) => {
          const args = [
            lighthouse,
            expectedUrl,
            "--quiet",
            "--output=json",
            "--output-path=stdout",
            "--only-categories=performance,accessibility,best-practices,seo",
            "--chrome-flags=--headless --disable-background-networking --disable-sync --no-first-run --disable-component-update --proxy-server=127.0.0.1:1 --proxy-bypass-list=127.0.0.1 --host-resolver-rules='MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'",
          ];
          if (profile === "desktop") args.push("--preset=desktop");
          const { stdout } = await run(process.execPath, args, {
            cwd: scratch,
            env: {
              PATH: "/usr/bin:/bin",
              HOME: scratch,
              CHROME_PATH: chromePath,
              LANG: "en_US.UTF-8",
            },
            encoding: "buffer",
            maxBuffer: 64 * 1024 * 1024,
            timeout: 120000,
          });
          return stdout;
        },
        archive: (bytes, id) => preserve(output, bytes) === id,
      });
      const session = await observeOrca({
        expectedUrl,
        phrases,
        site,
        dockerPath,
        image: c.reader.image,
      });
      requireValid(
        session.method === "screen-reader-session" &&
          session.reader === "Orca" &&
          session.platform === "Linux" &&
          session.target === target &&
          snapshot() === candidate,
      );
      sessions.push(session);
      pages.push({ target, runs });
    }
    const artifact = preserve(
      output,
      Buffer.from(JSON.stringify({ candidate, sessions })),
    );
    return {
      candidate,
      pages,
      screenReader: {
        result: "pass",
        method: "screen-reader-session",
        platform: "Linux",
        reader: "Orca",
        artifact,
      },
    };
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}
