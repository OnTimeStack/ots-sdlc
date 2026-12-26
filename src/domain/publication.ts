import { z } from "zod";
import { digest } from "./workflow.js";
import { liveBatchSchema } from "./live.js";
import { releaseSchema } from "./release.js";
import { stacks, type Family } from "./project-layout.js";

const execution = z.strictObject({
  receipt: digest,
  observed: z.tuple([
    z.literal("pass"),
    z.literal("assertion"),
    z.literal("pass"),
  ]),
  runner: z.enum(["fixture", "strategy-tester"]),
  strategy: z
    .array(
      z.strictObject({
        source: digest,
        compile: digest,
        run: digest,
        offline: z.literal(true),
        trading: z.literal(false),
        failures: z.int().nonnegative(),
      }),
    )
    .length(3)
    .optional(),
});
const profile = z.strictObject({
  profile: z.enum(Object.keys(stacks) as Family[]),
  fixture: digest,
  native: execution,
  environment: z.strictObject({
    image: digest,
    build: digest,
    start: execution,
    restart: execution,
  }),
  binding: digest,
  controls: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[A-Z]+-?\d+$/),
        receipt: digest,
      }),
    )
    .min(1)
    .max(128),
});
// The connected route is deliberately disjoint from legacy offline receipts.
export const demoObservation = z.strictObject({
  stage: z.enum(["baseline", "mutant", "restored"]),
  phase: z.enum(["native", "start", "restart"]),
  source: digest,
  compiledSource: digest,
  binary: digest,
  compilerLog: digest,
  configSHA256: digest,
  journal: digest,
  report: digest,
  failures: z.int().nonnegative(),
  ticks: z.int().positive(),
  bars: z.int().positive(),
  localAgent: z.literal(true),
  cloud: z.literal(false),
  remote: z.literal(false),
  trading: z.literal(false),
  offline: z.literal(false),
  trades: z.literal(0),
  deals: z.literal(0),
});
export const demoSettings = z.strictObject({
  mode: z.literal("supervised-connected-demo"),
  harnessSHA256: digest,
  terminalSHA256: digest,
  symbol: z.literal("EURUSD"),
  period: z.literal("H1"),
  model: z.literal(2),
  startDate: z.literal("2024-06-01"),
  endDate: z.literal("2024-06-07"),
  agent: z.string().regex(/^127\.0\.0\.1:[1-9]\d{0,4}$/),
});
const connectedExecution = execution.extend({
  runner: z.literal("strategy-tester"),
  strategy: z.array(demoObservation).length(3),
});
const connectedProfile = profile.extend({
  profile: z.literal("mql5"),
  demo: demoSettings.extend({
    supervision: digest,
    account: z.literal("demo"),
    connected: z.literal(true),
    isolated: z.literal(true),
    synchronized: z.literal(true),
    proxy: z.literal(false),
    visual: z.literal(false),
    operatorConsent: z.literal(true),
    paidServices: z.literal(false),
    dllImports: z.literal(false),
    optimization: z.literal(false),
  }),
  native: connectedExecution,
  environment: profile.shape.environment.extend({
    start: connectedExecution,
    restart: connectedExecution,
  }),
});
export const publicationSchema = z.strictObject({
  version: z.literal(1),
  source: digest,
  observed: z.int().positive(),
  profiles: z.array(z.union([profile, connectedProfile])).max(128),
  live: liveBatchSchema,
  release: releaseSchema,
});
