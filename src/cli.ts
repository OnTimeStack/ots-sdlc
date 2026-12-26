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

async function readReference() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if ((size += chunk.length) > 1048576) throw Error();
    chunks.push(chunk);
  }
  const data = new TextDecoder("utf8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
  return parseIntegerMessage(data);
}

async function main() {
  if (process.argv[2] === "ci") {
    const mode = process.argv[3];
    if (process.argv.length > 4 || (mode !== undefined && mode !== "--write"))
      return false;
    try {
      const { governanceCI } = await import("./adapters/governance-ci.js");
      const report = governanceCI(mode === "--write");
      console.log(JSON.stringify(report));
      if (!report.pass) process.exitCode = 1;
    } catch {
      console.log(
        JSON.stringify({
          pass: false,
          authorized: false,
          reason: "unsafe-or-incomplete-ci",
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
  if (process.argv[2] === "auto") {
    const phase = process.argv[3] ?? "inspect";
    const proof =
      phase === "finish" &&
      process.argv.length === 5 &&
      process.argv[4] === "--github";
    if (
      (process.argv.length > 4 && !proof) ||
      !["inspect", "prepare", "finish", "draft"].includes(phase)
    )
      return false;
    try {
      const { govern } = await import("./adapters/governance.js");
      const report = govern(phase, proof ? await readReference() : undefined);
      console.log(JSON.stringify(report));
      if ("pass" in report && !report.pass && phase !== "inspect")
        process.exitCode = report.verdict === "fail" ? 1 : 2;
    } catch {
      console.log(
        JSON.stringify({
          verdict: "unknown",
          pass: false,
          authorized: false,
          reason: "incomplete-scan-or-invalid-registration",
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
  if (process.argv[2] === "documentation") {
    const mode = process.argv[3];
    if (
      process.argv.length > 4 ||
      (mode !== undefined && mode !== "--snapshot" && mode !== "--check")
    )
      return false;
    try {
      const { inspectDocumentation } =
        await import("./adapters/documentation.js");
      const { auditDocumentation } = await import("./domain/documentation.js");
      const evidence = inspectDocumentation();
      const result = auditDocumentation(
        evidence,
        mode === "--check" ? await readReference() : undefined,
      );
      process.exitCode =
        result.verdict === "pass" ? 0 : result.verdict === "fail" ? 1 : 2;
      console.log(
        JSON.stringify(
          mode === "--snapshot" && result.verdict === "pass"
            ? evidence.snapshot
            : result,
          null,
          2,
        ),
      );
    } catch {
      console.log(
        JSON.stringify({
          verdict: "unknown",
          reason: "invalid-reference-or-incomplete-scan",
          authorized: false,
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
  if (process.argv[2] === "architecture") {
    const mode = process.argv[3];
    if (
      process.argv.length > 4 ||
      (mode !== undefined && mode !== "--propose" && mode !== "--check")
    )
      return false;
    try {
      const { inspectArchitecture } =
        await import("./adapters/architecture.js");
      const { evaluateArchitecture, proposeArchitecture } =
        await import("./domain/architecture.js");
      const report = inspectArchitecture();

      let result: unknown = report;
      if (report.gaps.length) {
        process.exitCode = 2;
        if (mode)
          result = { verdict: "unknown", authorized: false, gaps: report.gaps };
      } else if (mode === "--propose") {
        result = proposeArchitecture(report.modules);
        if (Buffer.byteLength(JSON.stringify(result, null, 2)) > 1000000)
          throw Error();
      } else if (mode === "--check") {
        const assessment = evaluateArchitecture(
          report.modules,
          await readReference(),
        );
        process.exitCode =
          assessment.verdict === "pass"
            ? 0
            : assessment.verdict === "fail"
              ? 1
              : 2;
        result = assessment;
      }
      console.log(JSON.stringify(result, null, 2));
    } catch {
      console.log(
        JSON.stringify({
          verdict: "unknown",
          reason: "invalid-record-or-incomplete-scan",
          authorized: false,
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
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
