import { checkBrowserArchive } from "./browser-evidence.js";
import { websiteControls } from "../domain/website.js";
import { experienceControls } from "../domain/experience.js";
import { challengers, planners } from "../domain/refinement.js";
import { specialistPlan } from "../domain/review.js";
import { adapterVersion } from "../domain/host-protocol.js";
import { projectAudit, localBaseline } from "./project-audit.js";
import { artifacts } from "./artifacts.js";
import { environment } from "./dev-container.js";
import { governanceCI } from "./governance-ci.js";
import { createHash, createPublicKey, verify } from "node:crypto";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { lstatSync, readdirSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { identify, restricted, outsideGit } from "./local.js";
import { readProjectFile, bundleReader } from "./project-files.js";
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
  spec,
  documentationSchema,
} from "../domain/documentation.js";
import { key, digest } from "../domain/workflow.js";

import { monitoringChoices, monitoringPlan } from "../domain/monitoring.js";
import { verifySpecialists, verifyCheckoutReview } from "./specialist-proof.js";
const envelope = z.strictObject({
  payload: z.string().max(16384),
  signature: z.string().length(86),
});
const authority = z.strictObject({
  publicKey: z.string().length(60),
  supervisor: digest.optional(),
  task: key,
  pin: digest,
  base: digest,
  author: key,
  preparation: envelope.nullable(),
  review: envelope.nullable(),
});
const registration = z.strictObject({
  version: z.literal(1),
  checkout: digest,
  setup: z.enum(["project", "project-ci"]).optional(),
  monitoring: monitoringChoices.optional(),
  selection: z.discriminatedUnion("by", [
    z.strictObject({ by: z.literal("owner") }),
    z.strictObject({ by: z.literal("delegation"), reference: digest }),
  ]),
  architecture: architectureSchema,
  patterns: z.string().trim().min(1).max(500),
  documentation: documentationSchema,
  specialists: authority.optional(),
  verified: z.strictObject({ candidate: digest, receipt: digest }).nullable(),
});
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
// Bind raw working files, including hidden configuration, before accepting
// execution evidence. Ignore only dependency trees and local control output.
export function checkoutContent() {
  const read = bundleReader();
  const entries: Array<[string, number, string]> = [];
  let count = 0;
  function walk(dir: string, depth: number) {
    if (depth > 24) throw Error();
    for (const name of readdirSync(dir || ".").sort()) {
      if (++count > 16384) throw Error();
      const path = join(dir, name);
      if (
        path === ".git" ||
        path === ".local-review" ||
        name === "node_modules"
      )
        continue;
      const info = lstatSync(path);
      if (info.isDirectory()) walk(path, depth + 1);
      else if (info.isFile())
        entries.push([
          path,
          info.mode & 0o111,
          createHash("sha256").update(read(path)).digest("hex"),
        ]);
      else throw Error();
    }
  }
  walk("", 0);
  return hash(entries);
}
// Discovery never writes trust state or reads a decision from the candidate tree.
export function lookup(checkout: string) {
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

// Only an explicitly pinned observer can supply this registration's envelopes.
// Removing any trusted input withdraws the corresponding grant immediately.
function supervised(a?: z.infer<typeof authority>) {
  if (!a?.supervisor) return a;
  const home = join(homedir(), ".local/share/ots-sdlc/supervision");
  const dir = join(home, a.supervisor);
  try {
    if (home.startsWith(process.cwd() + sep)) throw Error();
    restricted(home, true);
    restricted(dir, true);
    outsideGit(dir);
    const read = (name: string) => {
      const path = join(dir, name + ".json");
      restricted(path);
      return parseIntegerMessage(readProjectFile(path));
    };
    const grant = read("grant");
    if (
      hash(grant) !== a.supervisor ||
      z.object({ mode: z.literal("registered"), expires: z.int() }).parse(grant)
        .expires <= Date.now()
    )
      throw Error();
    const { signature, ...proof } = z
      .strictObject({
        signature: z.string().length(86),
        stamp: z.literal(a.supervisor),
        preparation: envelope,
        review: envelope.nullable(),
        inputs: z.strictObject({
          choice: digest,
          prototype: digest,
          collector: digest.optional(),
          verification: digest.optional(),
          browser: digest.optional(),
        }),
      })
      .parse(read("proof"));
    const signer = createPublicKey({
      key: Buffer.from(a.publicKey, "base64"),
      type: "spki",
      format: "der",
    });
    if (
      !verify(
        null,
        Buffer.from("ots-observer-v1\nproof\n" + JSON.stringify(proof)),
        signer,
        Buffer.from(signature, "base64url"),
      )
    )
      throw Error();
    if (
      hash(read("choice")) !== proof.inputs.choice ||
      hash(read("prototype")) !== proof.inputs.prototype
    )
      throw Error();
    const website =
      JSON.parse(proof.preparation.payload).websiteScope === "website";
    if (website) {
      if (
        !proof.inputs.collector ||
        hash(read("collector")) !== proof.inputs.collector ||
        z.object({ collector: digest }).parse(grant).collector !==
          proof.inputs.collector
      )
        throw Error();
      if (proof.review) {
        const browser = read("browser");
        if (hash(browser) !== proof.inputs.browser) throw Error();
        checkBrowserArchive(dir, browser);
      }
    }
    const review =
      proof.review &&
      proof.inputs.verification &&
      hash(read("verification")) === proof.inputs.verification
        ? proof.review
        : null;
    return { ...a, preparation: proof.preparation, review };
  } catch {
    return { ...a, preparation: null, review: null };
  }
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

export async function govern(
  phase: string,
  protection?: unknown,
  provision = false,
  provisionCI = false,
) {
  const checkout = hash(identify(process.cwd()));
  const a = await inspectArchitecture();
  let evidence = inspectDocumentation();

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
  // Only a checkout-bound external grant may enable implicit writes.
  if (phase === "prepare" && !provision && r?.setup) {
    provision = true;
    provisionCI = r.setup === "project-ci";
  }

  let ci = governanceCI(a.families);
  let github = githubProject();
  const architecture = r
    ? evaluateArchitecture(a.modules, r.architecture)
    : {
        verdict: "unknown",
        reason: "owner-decision-required",
        authorized: false,
      };
  let docs = auditDocumentation(evidence, r?.documentation);
  const blockers: string[] = [];
  if (!r) blockers.push("registration-required");
  if (a.gaps.length) blockers.push("incomplete-architecture");
  if (architecture.verdict !== "pass")
    blockers.push(
      architecture.verdict === "fail"
        ? "architecture-drift"
        : "architecture-decision-required",
    );
  const scenarios = (s: typeof evidence.snapshot) =>
    s.files.filter((f) => spec.test(f.path)).map((f) => [f.path, f.digest]);
  const design = scenarios(evidence.snapshot);
  if (r && hash(design) !== hash(scenarios(r.documentation)))
    blockers.push("evaluation-design-drift");
  if (
    provision &&
    phase === "prepare" &&
    r &&
    !blockers.length &&
    !(provisionCI && (ci.conflicts.length || ci.unexpected)) &&
    !artifacts(r.architecture, r.documentation, a.families, false, false)
      .conflicts.length &&
    !lstatSync("README.md", { throwIfNoEntry: false }) &&
    hash(evidence.snapshot) === hash(r.documentation)
  ) {
    writeFileSync(
      "README.md",
      "# Project guide\n\nDraft. Describe the user outcome, prerequisites and limits.\n\n## Local use\nAdd a verified first run.\n\n## Architecture and layout\nDocument the selected boundaries.\n\n## Tests\nLink the acceptance plan and provide verified commands.\n",
      { flag: "wx" },
    );
    evidence = inspectDocumentation();
    docs = auditDocumentation(evidence, r.documentation);
    blockers.push("documentation-baseline-required");
  }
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
  if (
    design.length &&
    docs.findings?.some((f) =>
      ["unlinked-spec", "acceptance-scenarios"].includes(f.rule),
    )
  )
    blockers.push("invalid-evaluation-design");
  const preparationBlockers = [...blockers];
  const canWrite =
    provision && phase === "prepare" && !preparationBlockers.length;
  let records = r
    ? artifacts(
        r.architecture,
        r.documentation,
        a.families,
        !!docs.coverage?.specifications,
        false,
      )
    : null;
  if (records?.conflicts.length) preparationBlockers.push("artifact-conflict");
  if (provisionCI && (ci.conflicts.length || ci.unexpected))
    preparationBlockers.push("ci-conflict");
  const profile = environment(canWrite && !preparationBlockers.length);
  if (provision && !profile.pass)
    preparationBlockers.push("devcontainer-required");
  if (canWrite && r && records && !preparationBlockers.length) {
    const created = artifacts(
      r.architecture,
      r.documentation,
      a.families,
      !!docs.coverage?.specifications,
      true,
    );
    if (provisionCI) ci = governanceCI(a.families, true);
    if (created.written.length || ci.written) {
      const written = ci.written;
      ci = { ...governanceCI(a.families), written };
      github = githubProject();
      evidence = inspectDocumentation();
      docs = auditDocumentation(evidence, r.documentation);
      records = {
        ...artifacts(
          r.architecture,
          r.documentation,
          a.families,
          !!docs.coverage?.specifications,
          false,
        ),
        written: created.written,
      };
    }
  }
  if (provisionCI && !ci.pass)
    preparationBlockers.push("versioned-ci-required");
  if (records?.conflicts.length || records?.missing.length)
    blockers.push("engineering-artifacts-required");
  const baseline = localBaseline(evidence.snapshot);
  if (!r && baseline.scenarios === "different")
    blockers.push("evaluation-design-drift");
  if (!r && baseline.assets === "different")
    blockers.push("bundle-review-required");
  const candidate = hash([
    adapterVersion,
    profile,
    checkout,
    r ? checkoutContent() : null,
    records?.conflicts,
    records?.missing,
    records?.digest,
    evidence.snapshot,
    { ...ci, written: 0 },
    r?.architecture,
    r?.selection,
    r?.patterns,
    r?.setup,
    r?.monitoring,
    r?.documentation,
  ]);
  if (!profile.pass) blockers.push("devcontainer-required");
  if (github && !verifiedProtection(protection))
    blockers.push("required-check-unverified");
  if (github && !ci.pass) blockers.push("versioned-ci-required");
  if (docs.verdict !== "pass") blockers.push("documentation-" + docs.verdict);
  if (!docs.coverage?.specifications) blockers.push("acceptance-plan-required");
  if (!a.signals.tests || a.missingTests.length)
    blockers.push("test-evidence-required");
  if (a.signals.browser && !docs.coverage?.diagrams)
    blockers.push("architecture-diagram-required");
  const acks = supervised(r?.specialists);
  const binding = acks && {
    scope: "checkout" as const,
    repository: checkout,
    base: acks.base,
    task: acks.task,
    pin: acks.pin,
    author: acks.author,
  };
  const prepared = !!(
    acks &&
    binding &&
    verifySpecialists(
      acks.publicKey,
      acks.preparation,
      { ...binding, revision: acks.base },
      "prepare",
    )
  );
  const reviewed = !!(
    prepared &&
    acks &&
    binding &&
    r?.verified?.candidate === candidate &&
    verifyCheckoutReview(acks.publicKey, acks.preparation, acks.review, {
      ...binding,
      revision: candidate,
      verification: r.verified.receipt,
    })
  );
  // Scaffolding is separately authorized. It never grants implementation authority.
  if (r && (!prepared || acks?.base !== candidate))
    preparationBlockers.push("specialist-preparation-required");
  if (r && !reviewed) blockers.push("specialist-review-required");
  if (r?.verified?.candidate !== candidate)
    blockers.push("current-verification-required");
  for (const item of [
    "engineering-artifacts-required",
    "devcontainer-required",
    "versioned-ci-required",
    "acceptance-plan-required",
  ]) {
    if (blockers.includes(item) && !preparationBlockers.includes(item))
      preparationBlockers.push(item);
  }
  const active = phase === "prepare" ? preparationBlockers : blockers;
  const pass = active.length === 0;
  return {
    route: "governance",
    specialists: {
      required: true,
      supervised: !!r?.specialists?.supervisor,
      preparation: prepared ? "verified" : "pending",
      review: reviewed ? "verified" : "pending",
      implementationReady: phase === "prepare" && prepared && pass,
      discovery: challengers.length,
      planning: planners.length,
      reviewers: specialistPlan.length,
      experience: {
        required: true,
        controls: experienceControls,
        website: {
          controls: websiteControls,
          collector: "supervisor-static-preview",
          screenReader: "orca-firefox",
          lighthouse: {
            mobile: 3,
            desktop: 3,
            performance: "median",
            otherCategories: "minimum",
            seo: "indexable-only",
          },
        },
        browserDetected: !!a.signals.browser,
      },
    },
    ...(phase === "inspect" || phase === "prepare"
      ? {
          planningRequests: planners.map((item) => ({
            ...item,
            candidate,
            when: "feature",
            access: "read-only" as const,
            authorized: false,
          })),
          prototypeOfferRequiredForFeatures: true,
          discoveryRequests: challengers.map((item) => ({
            ...item,
            candidate,
            when: "feature",
            access: "read-only" as const,
            authorized: false,
          })),
        }
      : {}),
    ...(phase === "finish" || phase === "audit"
      ? {
          reviewRequests: specialistPlan.map((item) => ({
            ...item,
            candidate,
            access: "read-only" as const,
            authorized: false,
          })),
        }
      : {}),
    skill:
      phase === "audit"
        ? "ots-review"
        : phase === "inspect" || !r
          ? "ots-discover"
          : architecture.verdict !== "pass" || !docs.coverage?.specifications
            ? "ots-plan"
            : phase === "prepare" ||
                blockers.some(
                  (b) =>
                    ![
                      "current-verification-required",
                      "specialist-review-required",
                      "required-check-unverified",
                    ].includes(b),
                )
              ? "ots-implement"
              : blockers.includes("current-verification-required") || !reviewed
                ? "ots-review"
                : "ots-deliver",
    phase,
    checkout,
    candidate,
    registered: !!r,
    setup: r?.setup ?? "explicit",
    evaluation: {
      method: "Eval-Driven Design",
      design: design.length ? hash(design) : null,
    },
    monitoring: monitoringPlan(r?.monitoring ?? {}, a.families),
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
    devcontainer: profile,
    audit: projectAudit(
      ci,
      a.families,
      a.missingTests,
      !a.gaps.length,
      !!r,
      profile.status,
      !github
        ? "not-detected"
        : blockers.includes("required-check-unverified")
          ? "unverified"
          : "reported",
      baseline,
    ),
    artifacts: records,
    ci: { ...ci, required: github },
    architecture,
    documentation: docs,
    signals: a.signals,
    gaps: a.gaps,
    portable: a.portable,
    families: a.families,
    missingTests: a.missingTests,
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
          ? "Check for a prior owner decision before requesting a choice. Offer private registration only with consent."
          : pass
            ? "Verify release authority separately."
            : "Resolve blockers and verify this revision again.",
  };
}
