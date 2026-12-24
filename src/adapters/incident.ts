import {
  registry,
  type IncidentAuthority,
  type Registry,
} from "../application/incident.js";
import { key } from "../domain/workflow.js";
import { privateStore, fingerprint } from "./store.js";
export function openIncidents(
  root: string,
  tenant: string,
  authority: IncidentAuthority,
) {
  const id = fingerprint(key.parse(tenant));
  if (authority.current() !== tenant) throw Error("Wrong incident scope");
  const db = privateStore(root, "incidents");
  const api = registry(tenant, {
    current: () => authority.current(),
    now: () => authority.now(),
    verify: (pin, proof) => authority.verify(pin, proof),
    hash: fingerprint,
    update(run) {
      return db.transaction(() => {
        const s: Registry = (db.read(id) as Registry | null) ?? {
          clock: 0,
          groups: {},
          excluded: [],
        };
        const result = run(s);
        db.save(id, s);
        return result;
      });
    },
  });
  return { ...api, close: db.close };
}
