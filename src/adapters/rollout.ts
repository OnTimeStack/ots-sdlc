import { definition, healthSchema, outcome } from "../domain/rollout.js";
import {
  progress,
  type ObservationAuthority,
  type RolloutState,
} from "../application/rollout.js";
import { privateStore, fingerprint } from "./store.js";
export function rolloutPin(input: unknown) {
  return fingerprint(definition(input));
}
export function decideOutcome(
  input: unknown,
  value: unknown,
  now: number,
  extended = false,
) {
  const p = definition(input);
  return outcome(p, healthSchema.parse(value), fingerprint(p), now, extended);
}
export function openRollout(
  root: string,
  input: unknown,
  authority: ObservationAuthority,
) {
  const plan = definition(input),
    pin = fingerprint(plan),
    id = fingerprint([plan.tenant, plan.release]);
  if (authority.current() !== pin) throw Error("Unapproved plan");
  const db = privateStore(root, "rollouts");
  const api = progress(plan, {
    current: () => authority.current(),
    now: () => authority.now(),
    verify: (binding, proof) => authority.verify(binding, proof),
    hash: fingerprint,
    update(fn) {
      return db.transaction(() => {
        const state: RolloutState = (db.read(id) as RolloutState | null) ?? {
          pin,
          stage: 0,
          entered: plan.start,
          clock: 0,
          last: 0,
          paused: false,
          breach: false,
          decision: "pending",
          closed: false,
          extended: false,
          transition: 0,
          escalate: false,
          signal: null,
          latest: null,
          events: {},
          history: [],
        };
        const result = fn(state);
        db.save(id, state);
        return result;
      });
    },
  });
  return { ...api, close: db.close };
}
