import { verifyInventory } from "./coverage.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import {
  experiencePlan,
  experienceReport,
  feedbackInput,
  monitoringWindow,
  delegationBatch,
  securityPolicy,
  securityBatch,
  engineeringScope,
  replaySchema,
  liveBatchSchema,
  publicationSchema,
  engineeringContract,
  documentationSchema,
  architectureSchema,
  harnessSchema,
  reviewSchema,
  hostEvent,
  releaseSchema,
  rolloutSchema,
  healthSchema,
  cutoverSchema,
  cohortSchema,
  benchmarkSchema,
  panelSchema,
  incidentSchema,
  regressionTarget,
  regressionBatch,
  lessonSchema,
  qualitySchema,
  sessionSchema,
  experimentSchema,
  sizingSchema,
  commerceSchema,
  budgetSchema,
  discoverySchema,
  request,
  workflowSchema,
  contextSchema,
} from "../dist/index.js";
const contracts = {
  "experience-plan.v1": experiencePlan,
  "experience-report.v1": experienceReport,
  "feedback.v1": feedbackInput,
  "monitoring-window.v1": monitoringWindow,
  "delegation.v1": delegationBatch,
  "security-policy.v1": securityPolicy,
  "security-evidence.v1": securityBatch,
  "agent-replay.v1": replaySchema,
  "live-qualification.v1": liveBatchSchema,
  "publication.v1": publicationSchema,
  "conformance.v1": engineeringScope,
  "documentation.v1": documentationSchema,
  "architecture.v1": architectureSchema,
  "cutover.v1": cutoverSchema,
  "cohort.v1": cohortSchema,
  "benchmark.v1": benchmarkSchema,
  "panel.v1": panelSchema,
  "regression-target.v1": regressionTarget,
  "regression-batch.v1": regressionBatch,
  "incident.v1": incidentSchema,
  "lesson.v1": lessonSchema,
  "rollout.v1": rolloutSchema,
  "health.v1": healthSchema,
  "quality.v1": qualitySchema,
  "session.v1": sessionSchema,
  "experiment.v1": experimentSchema,
  "sizing.v1": sizingSchema,
  "commerce.v1": commerceSchema,
  "budget.v1": budgetSchema,
  "release.v1": releaseSchema,
  "host.v1": hostEvent,
  "discovery.v1": discoverySchema,
  "review.v1": reviewSchema,
  "harness.v1": harnessSchema,
  "workflow.v1": workflowSchema,
  "evaluation.v1": request,
  "context.v1": contextSchema,
};
for (const [name, schema] of Object.entries(contracts)) {
  const file = new URL("../contracts/" + name + ".json", import.meta.url);
  const content = JSON.stringify(z.toJSONSchema(schema), null, 2) + "\n";
  if (process.argv[2] === "--check") {
    if (readFileSync(file, "utf8") !== content) throw Error("Schema drift");
  } else writeFileSync(file, content);
}
import { verifyCatalog } from "./catalog.mjs";
import { probe } from "./mutation.mjs";
if (process.argv[2] === "--check") {
  verifyCatalog();
  probe();
}
verifyInventory(process.argv[2] !== "--check");

const contract = new URL("../contracts/engineering.v1.json", import.meta.url);
const text = JSON.stringify(engineeringContract(), null, 2) + "\n";
if (process.argv[2] === "--check") {
  if (readFileSync(contract, "utf8") !== text)
    throw Error("Engineering policy drift");
} else writeFileSync(contract, text);
