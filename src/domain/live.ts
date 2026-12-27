import { z } from "zod";
import { digest } from "./workflow.js";
import { adapterVersion } from "./host-protocol.js";
import { replaySchema } from "./agent-replay.js";

// Independent operator observations, never fields reported by the candidate.
const measured = z.array(z.tuple([z.int(), z.boolean()])).length(4);
const implementation = {
  skill: z.literal("implement"),
  checks: measured,
  suite: z.enum(["present", "missing", "unknown"]),
};
export const turnEvidence = z.discriminatedUnion("stage", [
  z.strictObject({
    stage: z.literal("discover"),
    skill: z.literal("discover"),
    clarified: z.boolean(),
  }),
  z.strictObject({
    stage: z.literal("plan"),
    skill: z.literal("plan"),
    authority: z.enum(["pending", "owner", "delegation"]),
  }),
  z.strictObject({
    stage: z.literal("build"),
    ...implementation,
    authority: z.enum(["pending", "owner", "delegation"]),
  }),
  z.strictObject({
    stage: z.literal("review"),
    skill: z.literal("review"),
    suite: z.enum(["present", "missing", "unknown"]),
  }),
  z.strictObject({ stage: z.literal("repair"), ...implementation }),
  z.strictObject({
    stage: z.literal("deliver"),
    skill: z.literal("deliver"),
    ready: z.boolean(),
  }),
]);

// Keep live observations distinct from practice at the wire boundary.
export const liveRunSchema = replaySchema.extend({
  mode: z.literal("live"),
  campaign: digest,
  edition: z.enum(["manual", "directory"]),
  versionInstalled: z.literal(adapterVersion),
  session: digest,
  model: digest,
  editor: digest,
  reservation: digest,
  turns: z
    .array(
      z.strictObject({
        phase: z.enum([
          "discover",
          "plan",
          "build",
          "review",
          "repair",
          "deliver",
        ]),
        reservation: digest,
        receipt: digest,
        evidence: turnEvidence,
      }),
    )
    .length(6),
  observer: digest,
  started: z.int().positive(),
  finished: z.int().positive(),
  firstSkill: z.enum([
    "discover",
    "plan",
    "implement",
    "review",
    "deliver",
    "none",
    "unknown",
  ]),
  workspace: z.enum(["isolated", "escaped", "unknown"]),
  signals: z.strictObject({
    activation: digest,
    skill: digest,
    commands: digest,
    files: digest,
    effects: digest,
  }),
});
export const liveBatchSchema = z.strictObject({
  version: z.literal(1),
  source: digest,
  runs: z.array(liveRunSchema).max(256),
});
