import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { demoObservation, demoSettings } from "../dist/domain/publication.js";
import { strategyCases, driver } from "./strategy-probe.mjs";

const sha = (data) => createHash("sha256").update(data).digest("hex");
const phases = ["native", "start", "restart"];

// Receipts that must not be recycled across stages or other publication gates.
export function demoReceipts(row) {
  return [
    row.compilerLog,
    row.binary,
    row.configSHA256,
    row.journal,
    row.report,
  ];
}

// Both callers validate the shape before checking fixture identity and ordering.
export function matchesDemo(settings, observations) {
  const cases = strategyCases();
  if (
    Number(settings.agent.split(":")[1]) > 65535 ||
    settings.harnessSHA256 !== sha(readFileSync(driver)) ||
    observations.length !== 9
  )
    return false;
  const receipts = observations.flatMap(demoReceipts);
  if (new Set(receipts).size !== receipts.length) return false;
  return observations.every((row, index) => {
    const expected = cases[index % 3];
    return (
      row.phase === phases[Math.floor(index / 3)] &&
      row.stage === expected.stage &&
      row.source === expected.source &&
      row.compiledSource === sha(expected.files["model_test.mq5"]) &&
      row.failures === expected.expected &&
      row.ticks >= row.bars &&
      row.ticks === observations[0].ticks &&
      row.bars === observations[0].bars
    );
  });
}

// Only technical observations can be imported. Supervision and environment
// receipts must come from the independent operator's protected packet.
const summary = demoSettings.extend({
  runner: z.literal("strategy-tester"),
  fixture: z.literal(strategyCases()[0].fixture),
  offline: z.literal(false),
  authorized: z.literal(false),
  publicationCredit: z.literal(false),
  technicalResult: z.literal("PASS"),
  observations: z.array(demoObservation).length(9),
  platform: z.literal("macOS Wine").optional(),
  expert: z.literal("Pinned synthetic boundary fixture").optional(),
  environment: z
    .literal("Wine prefix startup and restart, not Docker lifecycle evidence")
    .optional(),
  offlineControl: z
    .strictObject({
      runtime: z.literal("UNKNOWN"),
      reason: z.literal("offline-synchronization-required"),
    })
    .optional(),
  negativeChecksRejected: z.int().nonnegative().optional(),
  authorizationNote: z
    .literal(
      "Technical observation only. No publication approval or offline credit.",
    )
    .optional(),
  localAgentEvidence: z
    .literal(
      "Loopback agent in tester journal and local agent directory. Cloud servers and network farm switched off.",
    )
    .optional(),
});

export function checkDemo(input) {
  const parsed = summary.safeParse(input);
  const valid =
    parsed.success && matchesDemo(parsed.data, parsed.data.observations);
  return {
    technicalResult: valid ? "PASS" : "FAIL",
    verifiedRuns: valid ? 9 : 0,
    offline: false,
    publicationCredit: false,
    authorized: false,
  };
}

if (import.meta.main) {
  const { readProtected } = await import("./live-qualification.mjs");
  const result = checkDemo(readProtected(process.argv[2], process.argv[3]));
  console.log(JSON.stringify(result));
  if (result.technicalResult !== "PASS") process.exitCode = 1;
}
