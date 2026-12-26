import { z } from "zod";
import { key, digest } from "./workflow.js";
import { stacks, type Family } from "./project-layout.js";

export const regressionTarget = z.strictObject({
  version: z.literal(1),
  scope: key,
  task: key,
  attempt: digest,
  tree: digest,
  evaluator: digest,
  profiles: z
    .array(z.enum(Object.keys(stacks) as Family[]))
    .min(1)
    .max(Object.keys(stacks).length),
  expires: z.int().positive(),
});
export const regressionBatch = z.strictObject({
  version: z.literal(1),
  plan: digest,
  rows: z
    .array(
      z.strictObject({
        check: digest,
        receipt: digest,
        reproduced: z.boolean(),
        corrected: z.boolean(),
        neighbor: z.boolean(),
      }),
    )
    .min(1)
    .max(4096),
});
export type RegressionTarget = z.infer<typeof regressionTarget>;
