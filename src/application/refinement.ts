import {
  challengers,
  planners,
  validatePlanning,
  planningSchema,
  type PlanningDecision,
  refinementSchema,
  resolveFeature,
  type Refinement,
} from "../domain/refinement.js";
type Binding = Pick<Refinement, "task" | "pin" | "revision">;
type Assignment = Binding & { access: "read-only" } & (
    | ((typeof challengers)[number] & { phase: "discovery" })
    | ((typeof planners)[number] & { phase: "specification"; decision: string })
  );
export type RefinementPort = {
  enqueue?(assignment: Assignment): boolean;
  snapshot(binding: Binding): unknown;
  planning(binding: Binding & { decision: string }): unknown;
  attestPlanning(evidence: PlanningDecision): boolean;
  // Verify the individual role receipts and owner choice against this exact scope.
  attest(evidence: Refinement, selected: string): boolean;
};
export function requireRefinement(
  binding: Binding,
  author: string,
  port: RefinementPort | undefined,
  hash: (value: unknown) => string,
) {
  if (!port) throw Error("Missing feature authority");
  const evidence = refinementSchema.parse(port.snapshot({ ...binding }));
  const selected = resolveFeature(evidence, author);
  if (
    evidence.task !== binding.task ||
    evidence.revision !== binding.revision ||
    evidence.pin !== binding.pin ||
    hash(evidence.comparison) !== evidence.comparisonPin ||
    port.attest(structuredClone(evidence), selected) !== true
  )
    throw Error("Unverified feature choice");
  return hash({ evidence, selected });
}

export function requirePlanning(
  binding: Binding & { decision: string },
  author: string,
  port: RefinementPort | undefined,
  hash: (value: unknown) => string,
) {
  if (!port) throw Error("Missing prototype authority");
  const evidence = planningSchema.parse(port.planning({ ...binding }));
  validatePlanning(evidence, author);
  if (
    evidence.task !== binding.task ||
    evidence.revision !== binding.revision ||
    evidence.pin !== binding.pin ||
    evidence.decision !== binding.decision ||
    port.attestPlanning(structuredClone(evidence)) !== true
  )
    throw Error("Unverified prototype offer");
  return { decision: hash(evidence), experience: hash(evidence.experience) };
}
