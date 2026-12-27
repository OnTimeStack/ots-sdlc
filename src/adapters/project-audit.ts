import { isDeepStrictEqual } from "node:util";
import {
  spec,
  documentationSchema,
  type DocSnapshot,
} from "../domain/documentation.js";
import { managedText } from "./policy-inventory.js";
import { parseIntegerMessage } from "./strict-json.js";
import { lstatSync } from "node:fs";
import { adapterVersion } from "../domain/host-protocol.js";
import type { governanceCI } from "./governance-ci.js";

export function compareBaseline(snapshot: DocSnapshot, reference: DocSnapshot) {
  const selected = (view: DocSnapshot, kind: "assets" | "scenarios") =>
    view.files.filter((f) =>
      kind === "assets" ? f.kind === "asset" : spec.test(f.path),
    );
  const compare = (kind: "assets" | "scenarios") =>
    isDeepStrictEqual(selected(snapshot, kind), selected(reference, kind))
      ? "matching"
      : "different";
  return { scenarios: compare("scenarios"), assets: compare("assets") };
}

export function localBaseline(snapshot: DocSnapshot) {
  try {
    const file = managedText("docs/documentation.json");
    if (file)
      return compareBaseline(
        snapshot,
        documentationSchema.parse(parseIntegerMessage(file)),
      );
  } catch {
    /* An invalid local record cannot attest the baseline. */
  }
  return { scenarios: "unverified", assets: "unverified" };
}

// Static local evidence only. No inferred vendor version, test result or release decision.
export function projectAudit(
  ci: ReturnType<typeof governanceCI>,
  profiles: string[],
  missingTests: string[],
  complete: boolean,
  registered: boolean,
  environment: string,
  protection: string,
  baseline: ReturnType<typeof localBaseline>,
) {
  const state = (path: string) =>
    ci.missing.includes(path)
      ? "missing"
      : ci.conflicts.includes(path)
        ? "different"
        : "current";
  const record = (path: string) =>
    state(path) === "current"
      ? "present"
      : state(path) === "missing"
        ? "missing"
        : "invalid";
  const instructions = ["AGENTS.md", "RULES.md", "CLAUDE.md", "GEMINI.md"].map(
    (path) => ({
      path,
      state: ci.guidance
        ? state(path)
        : lstatSync(path, { throwIfNoEntry: false })
          ? "unverified"
          : "missing",
    }),
  );
  const policy =
    !complete || !profiles.length
      ? "unknown"
      : ci.unexpected || ci.conflicts.length
        ? "different"
        : ci.pass
          ? "current"
          : "incomplete";
  const job = [ci.workflow, ".github/ots-sdlc/product-tests.mjs"].map(state);
  return {
    version: adapterVersion,
    baseline,
    registered,
    policy,
    verifier: ci.template,
    unexpectedPolicyFiles: ci.unexpected,
    architecture: record("docs/architecture.json"),
    documentation: record("docs/documentation.json"),
    engineering: state("docs/engineering.json"),
    instructions,
    environment,
    containerBuild: "unverified",
    protection,
    profiles: profiles.map((profile) => ({
      profile,
      tests: missingTests.includes(profile)
        ? "missing"
        : complete
          ? "present"
          : "unverified",
      productJob: job.includes("missing")
        ? "missing"
        : policy === "current"
          ? "configured"
          : "unverified",
      execution: "unverified",
    })),
    next:
      policy === "unknown"
        ? "complete-inventory"
        : policy !== "current"
          ? "review-policy-migration"
          : "verify-runtime-and-provider",
    authorized: false,
  };
}
