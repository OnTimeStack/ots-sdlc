import { z } from "zod";
import { digest } from "./workflow.js";
import { adapterVersion } from "./host-protocol.js";
import { replaySchema } from "./agent-replay.js";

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
