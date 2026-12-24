#!/usr/bin/env node
import {
  maxBytes,
  receive,
  parseIntegerMessage,
} from "./adapters/projection.js";

import { serve } from "./adapters/host.js";
import { invoke } from "./application/host.js";
import { measure, laborEstimate } from "./domain/sizing.js";
import { generateContainer } from "./adapters/dev-container.js";
import { ProfileIssue } from "./domain/dev-container.js";

async function main() {
  if (process.argv[2] === "devcontainer") {
    const write = process.argv.length === 4 && process.argv[3] === "--write";
    if (!write && process.argv.length !== 3) return false;
    try {
      console.log(JSON.stringify(generateContainer(write), null, 2));
    } catch (error) {
      console.error(
        JSON.stringify({
          status: "blocked",
          reason:
            error instanceof ProfileIssue
              ? error.message
              : "invalid-or-inaccessible-project",
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
  if (process.argv.length === 3 && process.argv[2] === "session") {
    console.log("{}");
    return true;
  }
  if (process.argv.length === 3 && process.argv[2] === "mcp") {
    await serve();
    return true;
  }
  if (process.argv.length === 3 && process.argv[2] === "capabilities") {
    console.log(JSON.stringify(invoke("ots_status", {})));
    return true;
  }
  if (
    process.argv.length !== 3 ||
    !["review", "check", "measure", "estimate"].includes(process.argv[2] ?? "")
  )
    return false;
  let data = "";
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let bytes = 0;
  for await (const part of process.stdin) {
    bytes += part.length;
    if (bytes > maxBytes) return false;
    data += decoder.decode(part, { stream: true });
  }
  data += decoder.decode();
  if (process.argv[2] === "measure") {
    const result = measure(JSON.parse(data));
    const { explanation, points, ready, question } = result;
    const rows = result.rows.map(
      ({ category, complexity, action, points, active, unresolved }, i) => ({
        row: i + 1,
        category,
        complexity,
        action,
        points,
        active,
        unresolved,
      }),
    );
    console.log(
      JSON.stringify({
        explanation,
        rows,
        points,
        ready,
        question,
        authorized: false,
      }),
    );
    process.exitCode = ready ? 0 : 2;
    return true;
  }
  if (process.argv[2] === "estimate") {
    console.log(JSON.stringify(laborEstimate(JSON.parse(data))));
    return true;
  }
  if (process.argv[2] === "review") {
    if (Buffer.byteLength(data) > maxBytes) return false;
    console.log(
      JSON.stringify(invoke("ots_review", parseIntegerMessage(data))),
    );
    process.exitCode = 2;
    return true;
  }
  return receive([data], (r) => {
    process.stdout.write(JSON.stringify(r) + "\n");
    process.exitCode = r.outcome === "pass" ? 0 : r.outcome === "fail" ? 1 : 2;
  });
}
if (!(await main().catch(() => false))) {
  process.stderr.write("Invalid local request\n");
  process.exitCode = 2;
}
