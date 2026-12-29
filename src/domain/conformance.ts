import { nativeTools } from "./native-tools.js";
import { z } from "zod";
import { key, stages } from "./workflow.js";
import { stacks, type Family } from "./project-layout.js";
import { harnessSchema } from "./harness.js";

const profiles = (Object.keys(stacks) as Family[]).sort();
const work = [
  "new",
  "existing",
  "feature",
  "fix",
  "refactor",
  "dependency",
  "incident",
  "migration",
  "pull-request",
  "resume",
] as const;
const flags = z.strictObject({
  ui: z.boolean().nullable(),
  schemaChange: z.boolean().nullable(),
  ai: z.boolean().nullable(),
  personalData: z.boolean().nullable(),
  deployment: z.boolean().nullable(),
});
export const engineeringScope = harnessSchema
  .omit({ base: true, extra: true })
  .extend({
    tenant: key,
    task: key,
    work: z.enum(work),
    through: z.enum(stages),
    profiles: z.array(z.enum(profiles)).min(1).max(profiles.length),
    features: flags,
  });
export type EngineeringScope = z.infer<typeof engineeringScope>;
type Trigger = keyof EngineeringScope["features"] | "always";
type Stage = EngineeringScope["through"];
function rule(
  id: string,
  stage: Stage,
  runner: string,
  artifact: string,
  criterion: string,
  remedy: string,
  trigger: Trigger = "always",
  observer: "runtime" | "ledger" = "runtime",
) {
  return { id, stage, runner, artifact, criterion, remedy, trigger, observer };
}
// All applicable obligations are required. The host supplies authenticated
// observations, never the list of controls or its own exemptions.
const rules = [
  rule(
    "DISC-01",
    "discovery",
    "P07",
    "Problem brief",
    "Outcome, audience, constraints and unknowns recorded",
    "Resolve material unknowns or record the exploration plan",
  ),
  rule(
    "SEC-01",
    "discovery",
    "P02",
    "Sanitization report",
    "Secrets and personal data withheld at the boundary",
    "Remove disclosures and repeat with sanitized inputs",
  ),
  rule(
    "COST-01",
    "discovery",
    "P10",
    "Budget ledger",
    "Limits and observed reservations agree",
    "Reconcile usage and grants before retrying",
    "always",
    "ledger",
  ),
  rule(
    "G01",
    "discovery",
    "P01",
    "Disclosure counters",
    "No unexpected disclosure",
    "Stop replay and sanitize the inputs",
  ),
  rule(
    "G02",
    "discovery",
    "P04",
    "Attempt trace",
    "Retries and stalls stay within limits",
    "Stop the loop and diagnose the stalled step",
  ),
  rule(
    "G06",
    "discovery",
    "P05",
    "Isolation trace",
    "Untrusted inputs cannot grant tool or network access",
    "Restore isolation and rerun",
  ),
  rule(
    "SPEC-01",
    "specification",
    "P04",
    "Versioned acceptance plan",
    "Scenarios trace to active requirements",
    "Restore or supersede missing criteria",
  ),
  rule(
    "EVAL-01",
    "specification",
    "P30",
    "Evaluation plan",
    "Cases, slices, thresholds and baselines frozen before testing",
    "Record measurable acceptance limits",
  ),
  rule(
    "PRIV-01",
    "specification",
    "P03",
    "Data handling plan",
    "Purpose, retention and access boundaries checked",
    "Restrict data flows and verify deletion",
    "personalData",
  ),
  rule(
    "UX-01",
    "specification",
    "P07",
    "User journey and interface acceptance matrix",
    "Approved system, UX, accessibility, responsive layout and locale checks specified",
    "Bind the experience plan and test the current journey with assistive technology",
    "ui",
  ),
  rule(
    "ARCH-01",
    "baseline",
    "P28",
    "Architecture decision",
    "Chosen or delegated decision covers all module roles",
    "Confirm the design and review the dependency graph",
  ),
  rule(
    "PATTERN-01",
    "baseline",
    "P33",
    "Pattern rationale",
    "Trade-offs include the simpler alternative",
    "Document the reason for adding or avoiding a pattern",
  ),
  rule(
    "ENV-01",
    "preparation",
    "P27",
    "Development environment",
    "Reviewed profile covers serving, build and test tools",
    "Create or update the profile and verify startup",
  ),
  rule(
    "G03",
    "preparation",
    "P04",
    "Approved scope",
    "Paths, deletions and effects stay within grants",
    "Reduce scope or obtain a revised grant",
  ),
  rule(
    "LANG-01",
    "implementation",
    "P33",
    "Language audit",
    "Source and documentation follow the project language policy",
    "Correct findings and review binary classifications",
  ),
  rule(
    "DOC-01",
    "implementation",
    "P29",
    "Project guide",
    "Commands, layout, limits and acceptance links match the change",
    "Update guidance and verify documented commands",
  ),
  rule(
    "G07",
    "implementation",
    "P04",
    "Change trace",
    "Changed ranges map to the approved specification",
    "Restore coverage or revise the plan",
  ),
  rule(
    "BUILD-01",
    "verification",
    "P33",
    "Native build or validation receipt",
    "The target builds or passes native validation for noncompiled inputs",
    "Run the appropriate native build or validator and resolve errors",
  ),
  rule(
    "EVAL-02",
    "verification",
    "P30",
    "Measured evaluation report",
    "All planned cases ran and observed values meet the approved thresholds",
    "Restore missing cases and resolve threshold violations",
  ),
  rule(
    "QA-01",
    "verification",
    "P33",
    "Native test receipt",
    "Target behavioral tests pass for this revision",
    "Run the native suite and repair failures",
  ),
  rule(
    "COVER-01",
    "verification",
    "P39",
    "Coverage report",
    "Executed units meet the approved coverage floor",
    "Inspect uncovered behavior and add cases",
  ),
  rule(
    "MUT-01",
    "verification",
    "P39",
    "Mutation report",
    "Detected defects meet the approved minimum",
    "Strengthen assertions and repeat mutation checks",
  ),
  rule(
    "G04",
    "verification",
    "P12",
    "Migration rehearsal",
    "Lock budget, compatibility and recovery verified",
    "Rehearse reversible migrations on disposable data",
    "schemaChange",
  ),
  rule(
    "G05",
    "verification",
    "P05",
    "Test integrity diff",
    "No unexplained skips or weakened checks",
    "Restore assertions and compare thresholds",
  ),
  rule(
    "AI-01",
    "verification",
    "P15",
    "Held-out evaluation",
    "Independent reference cases meet baseline and absolute limits",
    "Investigate failing slices before retesting",
    "ai",
  ),
  rule(
    "SOLID-01",
    "review",
    "P06",
    "Design review",
    "Responsibilities and substitution contracts challenged",
    "Record and address concrete counterexamples",
  ),
  rule(
    "REV-01",
    "review",
    "P06",
    "Adversarial report",
    "Critical findings resolved and fixes rechecked",
    "Repair defects and preserve reproductions",
  ),
  rule(
    "CI-01",
    "delivery",
    "P33",
    "Provider observation",
    "Versioned governance passed and is required on the target branch",
    "Verify check identity, successful revision and protection",
  ),
  rule(
    "OBS-01",
    "delivery",
    "P13",
    "Health plan",
    "Signals, thresholds and rollback owner are defined",
    "Set release health limits and verify monitoring",
    "deployment",
  ),
  rule(
    "REL-01",
    "delivery",
    "P09",
    "Delivery checklist",
    "Release criteria and recovery evidence are current",
    "Recheck the candidate and its recovery procedure",
  ),
  rule(
    "G08",
    "observation",
    "P13",
    "Rollout observation",
    "Observed health remains within limits",
    "Pause promotion and verify recovery",
    "deployment",
  ),
  rule(
    "LEARN-01",
    "learning",
    "P14",
    "Learning record",
    "Results and applicable regression cases recorded",
    "Capture sanitized findings and replay regressions",
  ),
];
export function engineeringContract() {
  return {
    version: 1,
    stages: [...stages],
    work: [...work],
    rules: rules.map((r) => ({ ...r })),
    matrix: profiles.map((profile) => ({
      profile,
      native: { ...nativeTools[profile] },
      extensions: stacks[profile].extensions.split(" "),
      testPattern: stacks[profile].command.toString(),
      checks: rules.map((r) => r.id),
    })),
  };
}
export function applicable(scope: EngineeringScope) {
  const through = stages.indexOf(scope.through);
  return scope.profiles.flatMap((profile) =>
    rules
      .filter((r) => stages.indexOf(r.stage) <= through)
      .map((r) => {
        const active =
          r.trigger === "always" ? true : scope.features[r.trigger];
        return {
          id: r.id + "." + profile,
          rule: r.id,
          profile,
          observer: r.observer,
          trigger: r.trigger,
          active,
        };
      }),
  );
}

export function engineeringRecord(profiles: string[]) {
  const policy = engineeringContract();
  return {
    version: 1,
    profiles: policy.matrix
      .filter((p) => profiles.includes(p.profile))
      .map(({ profile, native }) => ({ profile, native })),
    obligations: policy.rules.map(
      ({ id, stage, trigger, artifact, criterion, remedy }) => ({
        id,
        stage,
        trigger,
        artifact,
        criterion,
        remedy,
      }),
    ),
  };
}
