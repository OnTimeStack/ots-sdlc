import { z } from "zod";
import { digest, key } from "./workflow.js";
import { executionClients, adapterVersion } from "./host-protocol.js";
export const guardrails = [
  "G01",
  "G02",
  "G03",
  "G04",
  "G05",
  "G06",
  "G07",
  "G08",
] as const;
export const checks = [
  "inventory",
  "privacy",
  "rights",
  "controls",
  ...guardrails,
] as const;
const common = { version: z.literal(adapterVersion), artifact: digest };
const scope = z.union([
  z.strictObject({
    ...common,
    host: z.literal("local"),
    edition: z.literal("core"),
    surface: z.literal("cli"),
    hostVersion: key,
    capability: z.literal("check"),
  }),
  z.strictObject({
    ...common,
    host: z.enum(executionClients),
    edition: z.enum(["manual", "directory"]),
    surface: z.enum(["cli", "editor"]),
    hostVersion: key,
    capability: z.enum([
      "install",
      "skills",
      "routing",
      "handoff",
      "hooks",
      "mcp",
      "review",
    ]),
  }),
]);
const evidence = z.strictObject({
  scope,
  id: z.enum([...checks, "live"]),
  proof: digest,
  status: z.enum(["observed", "simulated", "failed"]),
  issued: z.int().nonnegative(),
  expires: z.int().positive(),
});
export const releaseSchema = z.strictObject({
  protocol: z.literal(1),
  target: scope,
  receipts: z.array(evidence).max(64),
});
export type Receipt = z.infer<typeof evidence>;

const identity = {
  name: z.literal("ots-sdlc"),
  version: z.literal(adapterVersion),
  description: z.string().min(1).max(240),
};
export const descriptors = {
  ".cursor-plugin/plugin.json": z.strictObject({
    ...identity,
    author: z.strictObject({ name: z.literal("OTS SDLC contributors") }),
    license: z.literal("MIT"),
  }),
  ".claude-plugin/plugin.json": z.strictObject({
    ...identity,
    author: z.strictObject({ name: z.literal("OTS SDLC contributors") }),
  }),
  ".codex-plugin/plugin.json": z.strictObject({
    ...identity,
    skills: z.literal("./skills/"),
  }),
  "plugin.json": z.strictObject({
    ...identity,
    $schema: z.literal("https://antigravity.google/schemas/v1/plugin.json"),
    displayName: z.literal("OTS SDLC"),
  }),
};
