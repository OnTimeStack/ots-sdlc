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

async function readReference(expected?: string) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if ((size += chunk.length) > 1048576) throw Error();
    chunks.push(chunk);
  }
  if (expected !== undefined) {
    const { createHash } = await import("node:crypto");
    if (
      createHash("sha256").update(Buffer.concat(chunks)).digest("hex") !==
      expected
    )
      throw Error();
  }
  const data = new TextDecoder("utf8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
  return parseIntegerMessage(data);
}

async function main() {
  if (
    process.argv.length === 6 &&
    process.argv[2] === "orca" &&
    process.argv[3] === "inspect"
  ) {
    const { inspectOrca } = await import("./adapters/orca.js");
    const result = inspectOrca(
      await readReference(),
      { executable: process.argv[4]!, dataRoot: process.argv[5]! },
      Math.floor(Date.now() / 1000),
    );
    console.log(JSON.stringify(result));
    if (!result.pass) process.exitCode = 2;
    return true;
  }
  if (
    process.argv.length === 4 &&
    process.argv[2] === "orca" &&
    ["probe", "preview"].includes(process.argv[3]!)
  ) {
    const { orcaPreview, orcaProbe } = await import("./index.js");
    const input = await readReference();
    const result =
      process.argv[3] === "probe"
        ? orcaProbe(input)
        : orcaPreview(input, Math.floor(Date.now() / 1000));
    console.log(JSON.stringify(result));
    if ("pass" in result ? !result.pass : !result.binding) process.exitCode = 2;
    return true;
  }
  if (
    process.argv.length === 4 &&
    process.argv[2] === "feedback" &&
    process.argv[3] === "preview"
  ) {
    const { feedbackPreview } = await import("./adapters/feedback.js");
    const { route, pin, issue, authorized } = feedbackPreview(
      await readReference(),
    );
    console.log(
      JSON.stringify({ route, pin, issue, authorized, externalAction: false }),
    );
    return true;
  }
  if (
    process.argv[2] === "delegate" &&
    process.argv[3] === "preview" &&
    process.argv.length === 4
  ) {
    const { delegationPreview } = await import("./adapters/delegation.js");
    const report = delegationPreview(
      await readReference(),
      Math.floor(Date.now() / 1000),
    );
    console.log(JSON.stringify(report));
    if (!report.specialist) process.exitCode = 2;
    return true;
  }
  if (
    process.argv[2] === "security" &&
    process.argv.length === 4 &&
    ["plan", "check"].includes(process.argv[3]!)
  ) {
    const { securityPlan, assessSecurity } =
      await import("./adapters/security.js");
    const input = await readReference();
    const result =
      process.argv[3] === "plan"
        ? securityPlan(input)
        : assessSecurity(input, Math.floor(Date.now() / 1000));
    console.log(JSON.stringify(result));
    if ("pass" in result && !result.pass) process.exitCode = 2;
    return true;
  }
  if (process.argv[2] === "operations" && process.argv.length === 3) {
    const { operations } = await import("./domain/operations.js");
    const report = operations(await readReference());
    console.log(JSON.stringify(report));
    if (
      ("hold" in report && report.hold) ||
      ("pass" in report && !report.pass) ||
      ("suggestion" in report && !report.suggestion)
    )
      process.exitCode = 2;
    return true;
  }
  if (process.argv[2] === "checkpoint" && process.argv.length === 4) {
    const { checkpoint, operationSchema } =
      await import("./adapters/checkpoint.js");
    const { z } = await import("zod");
    const { digest } = await import("./domain/workflow.js");
    const operation = operationSchema.parse(process.argv[3]);
    const expected = digest.parse(process.env.OTS_CHECKPOINT_SHA256);
    const tree = digest.parse(process.env.OTS_CHECKPOINT_TREE);
    const packet = z
      .strictObject({
        scope: z.looseObject({ tree: z.literal(tree) }),
        activation: z
          .strictObject({
            firstSkill: z.literal("discover"),
            pin: digest,
            receipt: digest,
          })
          .nullable(),
        facts: z.array(z.unknown()).max(4096),
      })
      .parse(await readReference(expected));
    // The protected observer authenticates the whole envelope, including every fact.
    const reportReceipts = new Set(
      packet.facts.map(
        (row) => z.looseObject({ receipt: digest }).parse(row).receipt,
      ),
    );
    if (reportReceipts.size !== packet.facts.length) throw Error();
    const report = checkpoint(
      operation,
      packet.scope,
      packet.facts,
      Date.now(),
      {
        scope: () => true,
        fact: () => true,
        activation: (pin) =>
          packet.activation?.pin === pin &&
          !reportReceipts.has(packet.activation.receipt),
      },
    );
    console.log(JSON.stringify(report));
    if (report.hold) process.exitCode = report.status === "FAIL" ? 1 : 2;
    return true;
  }
  if (process.argv[2] === "conformance") {
    if (process.argv.length === 3) {
      const { engineeringContract } = await import("./domain/conformance.js");
      console.log(JSON.stringify(engineeringContract(), null, 2));
    } else if (process.argv.length === 4 && process.argv[3] === "--plan") {
      const { planConformance } = await import("./adapters/conformance.js");
      console.log(
        JSON.stringify(planConformance(await readReference()), null, 2),
      );
    } else return false;
    return true;
  }
  if (process.argv[2] === "migrate") {
    const [stage, mode, ...grant] = process.argv.slice(3);
    if (
      (stage !== "instructions" && stage !== "environment" && stage !== "ci") ||
      (mode !== undefined &&
        (mode !== "--apply" ||
          grant.length !== 3 ||
          grant.some((p) => !/^[0-9a-f]{64}$/.test(p))))
    )
      return false;
    try {
      const { migrate } = await import("./adapters/policy-migration.js");
      const result = await migrate(stage, grant);
      console.log(JSON.stringify(result));
      if (result.blockers.length) process.exitCode = 1;
    } catch {
      console.log(
        JSON.stringify({
          status: "blocked",
          plan: null,
          blockers: ["unsafe-or-incomplete-migration"],
          authorized: false,
          externalAction: false,
          releaseReady: false,
        }),
      );
      process.exitCode = 2;
    }
    return true;
  }
  if (process.argv[2] === "ci") {
    const mode = process.argv[3];
    if (process.argv.length > 4 || (mode !== undefined && mode !== "--write"))
      return false;
    try {
      const { governanceCI } = await import("./adapters/governance-ci.js");
      const { inspectArchitecture } =
        await import("./adapters/architecture.js");
      const graph = await inspectArchitecture();
      const report = governanceCI(
        graph.families,
        mode === "--write" && !graph.gaps.length,
      );
      if (graph.gaps.length) {
        console.log(
          JSON.stringify({
            ...report,
            pass: false,
            reason: "incomplete-architecture",
          }),
        );
        process.exitCode = 2;
      } else {
        console.log(JSON.stringify(report));
        if (!report.pass) process.exitCode = 1;
      }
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
    const provisionCI = process.argv.length === 6 && process.argv[5] === "--ci";
    const provision =
      phase === "prepare" &&
      (process.argv.length === 5 || provisionCI) &&
      process.argv[4] === "--write";
    const proof =
      phase === "finish" &&
      process.argv.length === 5 &&
      process.argv[4] === "--github";
    if (
      (process.argv.length > 4 && !proof && !provision) ||
      !["inspect", "prepare", "finish", "draft", "audit"].includes(phase)
    )
      return false;
    try {
      const { govern } = await import("./adapters/governance.js");
      const report = await govern(
        phase,
        proof ? await readReference() : undefined,
        provision,
        provisionCI,
      );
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
      const report = await inspectArchitecture();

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
