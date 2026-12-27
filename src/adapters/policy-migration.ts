import { compareBaseline } from "./project-audit.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { identify } from "./local.js";
import {
  architectureSchema,
  evaluateArchitecture,
} from "../domain/architecture.js";
import {
  documentationSchema,
  auditDocumentation,
} from "../domain/documentation.js";
import { adapterVersion } from "../domain/host-protocol.js";
import { engineeringRecord } from "../domain/conformance.js";
import { instructions } from "../domain/instructions.js";
import { inspectArchitecture } from "./architecture.js";
import { inspectDocumentation } from "./documentation.js";
import { environment, generateContainer } from "./dev-container.js";
import { template } from "./governance-ci.js";
import { parseIntegerMessage } from "./strict-json.js";
import { inspectPolicy, managedText } from "./policy-inventory.js";
import { writeStage, type Change } from "./policy-write.js";
import { lookup } from "./governance.js";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const pin = (value: unknown) => hash(JSON.stringify(value));
const json = (x: unknown) => JSON.stringify(x, null, 2) + "\n";
type Stage = "instructions" | "environment" | "ci";

// RC11 generated text at 833685c. Verify the dynamic profile, architecture
// and role prefix separately before recognizing the fixed rules suffix.
function previousInstruction(path: string, text: string, expected: string) {
  if (path === "AGENTS.md")
    return (
      hash(text) ===
      "628e4a0f3118b824f8f3ef5ea92c5d8d0d39330e31659406d1796708391646b4"
    );
  const offset = expected.indexOf(". Respect the exact imports");
  return (
    path === "RULES.md" &&
    offset > 0 &&
    text.startsWith(expected.slice(0, offset)) &&
    hash(text.slice(offset)) ===
      "3fb4b4e273a04c9316b48a202ad1644ea744565152b399bef820d601539cb0ce"
  );
}
async function preview(stage: Stage) {
  const checkout = pin(identify(process.cwd()));
  const registration = lookup(checkout);
  const graph = await inspectArchitecture();
  const profiles = graph.families;
  const evidence = inspectDocumentation();
  const blockers = new Set<string>();
  if (graph.gaps.length || !profiles.length)
    blockers.add("incomplete-architecture");
  const architecture = managedText("docs/architecture.json");
  const documentation = managedText("docs/documentation.json");
  if (!architecture || !documentation) throw Error();
  const adr = architectureSchema.parse(parseIntegerMessage(architecture));
  const reference = documentationSchema.parse(
    parseIntegerMessage(documentation),
  );
  if (evaluateArchitecture(graph.modules, adr).verdict !== "pass")
    blockers.add("architecture-review");
  if (
    registration &&
    (registration.architecture.decision !== adr.decision ||
      !isDeepStrictEqual(registration.architecture.modules, adr.modules) ||
      !isDeepStrictEqual(registration.documentation, reference) ||
      evaluateArchitecture(graph.modules, registration.architecture).verdict !==
        "pass")
  )
    blockers.add("registration-conflict");
  const docs = auditDocumentation(evidence, reference);
  const baseline = compareBaseline(evidence.snapshot, reference);
  if (baseline.scenarios === "different")
    blockers.add("evaluation-design-drift");
  if (baseline.assets === "different") blockers.add("bundle-review-required");
  const files = template();
  const policy = inspectPolicy(files);
  const container = environment();
  const changes: Change[] = [];
  const guidance = new Map(instructions(adr, profiles));
  guidance.set("docs/engineering.json", json(engineeringRecord(profiles)));
  const observed = new Map<string, string | undefined>();
  for (const [path, after] of guidance) {
    const before = managedText(path);
    observed.set(path, before);
    if (before === after) continue;
    if (stage === "instructions") {
      if (before !== undefined && !previousInstruction(path, before, after))
        blockers.add("custom-instructions");
      else changes.push({ path, before, after });
    } else if (stage === "ci") blockers.add("instructions-required");
  }
  // A missing engineering record breaks the generated RULES link. Only let
  // this exact repair proceed. The post-write check must resolve the finding.
  const repairLink =
    stage === "instructions" &&
    changes.some(
      (c) => c.path === "docs/engineering.json" && c.before === undefined,
    ) &&
    docs.findings?.length === 1 &&
    docs.findings[0]?.path === "RULES.md" &&
    docs.findings[0].rule === "invalid-local-target" &&
    !docs.pending?.length;
  if (
    (docs.verdict !== "pass" && !repairLink) ||
    !docs.coverage?.specifications
  )
    blockers.add("documentation-review");
  if (stage === "environment" && !container.pass) {
    if (container.status !== "missing") blockers.add("environment-conflict");
    else {
      const plan = generateContainer(false);
      if (plan.dockerfile)
        changes.push({
          path: ".sdlc-container/Dockerfile",
          before: undefined,
          after: plan.dockerfile,
        });
      changes.push({
        path: plan.file,
        before: undefined,
        after: json(plan.config),
      });
    }
  }
  if (stage === "ci") {
    if (!container.pass) blockers.add("environment-required");
    if (policy.template === "unrecognized") blockers.add("unrecognized-policy");
    else
      for (const [path, after] of files) {
        const before = policy.observed.get(path);
        if (before !== after) changes.push({ path, before, after });
      }
    // Activate the workflow last.
    changes.sort(
      (a, b) =>
        Number(a.path.startsWith(".github/workflows/")) -
        Number(b.path.startsWith(".github/workflows/")),
    );
  }
  const records = [hash(architecture), hash(documentation)];
  // During verification, exclude only paths intentionally changed by the stage.
  const stable = pin([
    checkout,
    registration,
    profiles,
    records,
    evidence.snapshot.files.filter(
      (f) => stage !== "instructions" || !guidance.has(f.path),
    ),
    stage === "environment" ? null : container,
    stage === "ci" ? null : [policy.digest, policy.unexpected],
    stage === "instructions" ? null : [...observed],
  ]);

  const plan = pin([
    adapterVersion,
    checkout,
    registration,
    stage,
    profiles,
    records,
    evidence.snapshot,
    container,
    policy.digest,
    policy.unexpected,
    [...observed],
    changes,
  ]);
  return {
    stage,
    stable,
    records,
    plan,
    changes,
    blockers: [...blockers],
    profiles,
    verifier: policy.template,
  };
}
export async function migrate(stage: Stage, grant: string[]) {
  const view = await preview(stage);
  const { records, changes, plan, blockers, profiles, verifier } = view;
  if (grant.length && !isDeepStrictEqual(grant, [plan, ...records]))
    blockers.push("stale-plan-or-untrusted-records");
  let status = "preview";
  if (blockers.length) status = "blocked";
  else if (grant.length) {
    status = changes.length
      ? await writeStage(changes, async () => {
          const next = await preview(stage);
          return (
            !next.changes.length &&
            !next.blockers.length &&
            view.stable === next.stable
          );
        })
      : "unchanged";
    if (status !== "applied" && status !== "unchanged") blockers.push(status);
  }
  return {
    stage,
    status,
    profiles,
    verifier,
    plan: blockers.length ? null : plan,
    changes: changes.map(({ path, before, after }) => ({
      path,
      action: before === undefined ? "create" : "replace",
      digest: hash(after),
    })),
    written:
      status === "applied"
        ? changes.length
        : status === "recovery-required"
          ? null
          : 0,
    blockers,
    trustedBaseReview: stage === "ci" && changes.length > 0,
    authorized: false,
    externalAction: false,
    releaseReady: false,
  };
}
