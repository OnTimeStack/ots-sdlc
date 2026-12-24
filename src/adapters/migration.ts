import { cutoverSchema, cohortSchema } from "../domain/cutover.js";
import {
  assess,
  rehearse,
  type CutoverAuthority,
  type RegistryPorts,
} from "../application/cutover.js";
import { privateStore, fingerprint } from "./store.js";

export function cutoverPin(target: unknown) {
  return fingerprint(cutoverSchema.shape.target.parse(target));
}
export function cutoverReport(input: unknown, authority: CutoverAuthority) {
  return assess(cutoverSchema.parse(input), authority, fingerprint);
}
export function cohortPin(input: unknown) {
  return fingerprint(cohortSchema.parse(input));
}
export function openCohort(
  root: string,
  input: unknown,
  authority: CutoverAuthority,
) {
  const cohort = cohortSchema.parse(input);
  const db = privateStore(root, "cohorts");
  try {
    const api = rehearse(cohort, {
      now: () => authority.now(),
      current: (pin) => authority.current(pin),
      verify: (binding, proof) => authority.verify(binding, proof),
      hash: fingerprint,
      transaction: db.transaction,
      save: db.save,
      assign: db.save,
      owner: (id) => db.read(id) as string | null,
      read: (id) => db.read(id) as ReturnType<RegistryPorts["read"]>,
    });
    return {
      status: api.status,
      rollback: api.rollback,
      shadow: (request: unknown) => api.shadow(cutoverSchema.parse(request)),
      switchVersion: (request: unknown, proof: string) =>
        api.switchVersion(cutoverSchema.parse(request), proof),
      close: db.close,
    };
  } catch (e) {
    db.close();
    throw e;
  }
}
