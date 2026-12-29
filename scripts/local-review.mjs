import { verifyCheckoutReview } from "../dist/adapters/specialist-proof.js";
import { setTimeout as delay } from "node:timers/promises";

// A host owns the inventory and trusted checks. Never discover commands from files.
export async function reviewLoop({
  snapshot,
  checks,
  required,
  publicKey,
  evidence,
  report,
  signal,
  wait = () => delay(1000),
}) {
  const stages = Object.entries(checks);
  if (
    !Array.isArray(required) ||
    !stages.length ||
    required.length !== stages.length ||
    stages.some(([name], index) => name !== required[index]) ||
    stages.some(([name, check]) => !name || typeof check !== "function")
  )
    throw Error("A named review plan is required");
  async function observed(revision) {
    try {
      const { preparation, review, binding } = await evidence(revision);
      return verifyCheckoutReview(publicKey, preparation, review, {
        ...binding,
        scope: "checkout",
        revision,
      });
    } catch {
      return false;
    }
  }
  let previous, priorProof;
  while (!signal?.aborted) {
    const revision = await snapshot();
    if (typeof revision !== "string" || !revision)
      throw Error("Missing revision");
    if (revision !== previous || priorProof !== (await observed(revision))) {
      await report({ revision, status: "running" });
      const failed = [];
      for (const [name, check] of stages) {
        if (signal?.aborted) return false;
        try {
          if ((await check(revision)) !== true) failed.push(name);
        } catch {
          failed.push(name);
        }
      }
      if (signal?.aborted) return false;
      priorProof = await observed(revision);
      if (signal?.aborted) return false;
      if (!priorProof) failed.push("specialist-evidence");
      const stale = (await snapshot()) !== revision;
      const status = stale ? "stale" : failed.length ? "failed" : "passed";
      await report({
        revision,
        status,
        authorized: false,
        specialists: priorProof ? "verified" : "pending",
        failed,
        checks: stages.map(([name]) => name),
      });
      if (!signal) return status === "passed";
      previous = stale ? undefined : revision;
    }
    await wait();
  }
  return false;
}
