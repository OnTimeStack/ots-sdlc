import { governanceCI } from "./governance-ci.js";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { lstatSync } from "node:fs";
import { z } from "zod";
import { identify, restricted, outsideGit } from "./local.js";
import { readProjectFile } from "./project-files.js";
import { parseIntegerMessage } from "./projection.js";
import { inspectArchitecture } from "./architecture.js";
import { inspectDocumentation } from "./documentation.js";
import {
  architectureSchema,
  evaluateArchitecture,
  proposeArchitecture,
} from "../domain/architecture.js";
import {
  auditDocumentation,
  documentationSchema,
} from "../domain/documentation.js";
import { digest } from "../domain/workflow.js";

const registration = z.strictObject({
  version: z.literal(1),
  checkout: digest,
  selection: z.discriminatedUnion("by", [
    z.strictObject({ by: z.literal("owner") }),
    z.strictObject({ by: z.literal("delegation"), reference: digest }),
  ]),
  architecture: architectureSchema,
  patterns: z.string().trim().min(1).max(500),
  documentation: documentationSchema,
  verified: z.strictObject({ candidate: digest, receipt: digest }).nullable(),
});
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
// Discovery never writes trust state or reads a decision from the candidate tree.
function lookup(checkout: string) {
  const dir = join(homedir(), ".local/share/ots-sdlc/governance");
  const file = join(dir, checkout + ".json");
  if (dir.startsWith(process.cwd() + sep) || dir === process.cwd())
    throw Error();
  if (!lstatSync(file, { throwIfNoEntry: false })) return;
  restricted(dir, true);
  outsideGit(dir);
  restricted(file);
  const r = registration.parse(parseIntegerMessage(readProjectFile(file)));
  if (r.checkout !== checkout) throw Error();
  return r;
}

// Classify ordinary checkouts locally. Never emit remotes or follow Git includes.
function githubProject() {
  if (lstatSync(".github", { throwIfNoEntry: false })) return true;
  if (
    !lstatSync(".git", { throwIfNoEntry: false })?.isDirectory() ||
    !lstatSync(".git/config", { throwIfNoEntry: false })
  )
    return false;
  return /^\s*url\s*=\s*(?:https?:\/\/|ssh:\/\/|git:\/\/)?(?:[^\s/@]+@)?github\.com[/:]/im.test(
    readProjectFile(".git/config"),
  );
}

// The trusted host pipes a fresh API observation. Never read this proof from project files.
function verifiedProtection(input: unknown) {
  const proof = z
    .strictObject({
      pass: z.literal(true),
      repository: z.string().regex(/^[-\w]+\/[\w-][\w.-]*$/),
      check: z.literal("OTS SDLC governance"),
      branch: z.string().min(1),
      sha: z.string().regex(/^[0-9a-f]{40}$/),
      ruleset: z.number().int().positive(),
      run: z.number().int().positive(),
    })
    .safeParse(input);
  if (
    !proof.success ||
    !lstatSync(".git", { throwIfNoEntry: false })?.isDirectory()
  )
    return false;
  const origin = readProjectFile(".git/config")
    .split(/^\s*\[/m)
    .find((v) => /^remote "origin"\]/i.test(v));
  const remote = origin?.match(
    /^\s*url\s*=\s*(?:https?:\/\/|ssh:\/\/|git:\/\/)?(?:[^\s/@]+@)?github\.com[/:]([-\w]+\/[\w.-]+)\s*$/im,
  )?.[1];
  return (
    remote?.replace(/\.git$/i, "").toLowerCase() ===
    proof.data.repository.toLowerCase()
  );
}

export function govern(phase: string, protection?: unknown) {
  const checkout = hash(identify(process.cwd()));
  const a = inspectArchitecture();
  const evidence = inspectDocumentation();

  if (phase === "draft") {
    if (a.gaps.length) throw Error();
    return {
      version: 1,
      checkout,
      selection: null,
      architecture: proposeArchitecture(a.modules),
      patterns: "",
      documentation: evidence.snapshot,
      verified: null,
    };
  }
  const r = lookup(checkout);
  const ci = governanceCI();
  const github = githubProject();
  const candidate = hash([
    checkout,
    evidence.snapshot,
    ci,
    r?.architecture,
    r?.selection,
    r?.patterns,
    r?.documentation,
  ]);
  const architecture = r
    ? evaluateArchitecture(a.modules, r.architecture)
    : {
        verdict: "unknown",
        reason: "owner-decision-required",
        authorized: false,
      };
  const docs = auditDocumentation(evidence, r?.documentation);
  const blockers: string[] = [];
  if (!r) blockers.push("registration-required");
  if (a.gaps.length) blockers.push("incomplete-architecture");
  if (architecture.verdict !== "pass")
    blockers.push(
      architecture.verdict === "fail"
        ? "architecture-drift"
        : "architecture-decision-required",
    );
  if (docs.verdict === "unknown" && !docs.coverage)
    blockers.push("invalid-documentation-reference");
  if (r) {
    const assets = (s: typeof evidence.snapshot) =>
      hash(
        s.files
          .filter((f) => f.kind === "asset")
          .map((f) => [f.path, f.digest]),
      );
    if (assets(r.documentation) !== assets(evidence.snapshot))
      blockers.push("bundle-review-required");
  }
  const preparationBlockers = [...blockers];
  if (github && !verifiedProtection(protection))
    blockers.push("required-check-unverified");
  if (github && !ci.pass) blockers.push("versioned-ci-required");
  if (docs.verdict !== "pass") blockers.push("documentation-" + docs.verdict);
  if (!docs.coverage?.specifications) blockers.push("acceptance-plan-required");
  if (!a.signals.tests) blockers.push("test-evidence-required");
  if (a.signals.browser && !docs.coverage?.diagrams)
    blockers.push("architecture-diagram-required");
  if (r?.verified?.candidate !== candidate)
    blockers.push("current-verification-required");
  const active = phase === "prepare" ? preparationBlockers : blockers;
  const pass = active.length === 0;
  return {
    route: "governance",
    phase,
    checkout,
    candidate,
    registered: !!r,
    authorized: false,
    externalAction: false,
    pass,
    verdict: pass
      ? "pass"
      : architecture.verdict === "fail" || docs.verdict === "fail"
        ? "fail"
        : "unknown",
    blockers: active,
    deliveryBlockers: blockers,
    ci: { ...ci, required: github },
    architecture,
    documentation: docs,
    signals: a.signals,
    gaps: a.gaps,
    portable: a.portable,
    cycles: a.cycles,
    opaque: a.opaque,
    entries: a.entries,
    recommendation: a.recommendation,
    patterns: a.patterns,
    alternatives: a.alternatives,
    review: a.review,
    next:
      phase === "prepare" && pass
        ? "Implement only the authorized scope and resolve the remaining delivery checks."
        : !r
          ? "Review the scope and options. Ask the owner to choose or explicitly delegate. Prepare a private registration."
          : pass
            ? "Verify release authority separately."
            : "Resolve blockers and verify this revision again.",
  };
}
