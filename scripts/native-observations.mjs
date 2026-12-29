// Reconcile a completed native batch outside the editor. Never issue an
// attestation from a local history, ledger or agent report.
import { verifyFunding } from "../plugins/opencode/native-supervision.js";
import { observe } from "../plugins/opencode/native-observer.js";
import { phaseGate } from "../plugins/opencode/client-contract.js";
import { metricPin as pin } from "./metric-gate.mjs";

function check(value) {
  if (!value) throw Error("Native reconciliation held");
}
function one(rows, match) {
  const matches = rows.filter(match);
  check(matches.length === 1);
  return matches[0];
}

import { reconcileDebit } from "../plugins/opencode/native-budget.js";
export { reconcileDebit };

export async function observeBatch({
  directory,
  parent,
  revision,
  phase,
  jobs,
  events,
  paid,
  subscriptions,
}) {
  const single = ["repair", "prototype"].includes(phase);
  check(
    /^[0-9a-f]{64}$/.test(revision) &&
      ["discovery", "planning", "review", "repair", "prototype"].includes(
        phase,
      ) &&
      jobs.length === (single ? 1 : phase === "review" ? 11 : 7),
  );
  let bound = true;
  const assignments = {};
  const records = [],
    charges = [],
    claims = new Set();
  for (const job of jobs) {
    check(job.status === "observed" && job.choice.preview === false);
    const assigned = one(
      events,
      (e) => e.type === "assigned" && e.sessionID === job.sessionID,
    );
    check(
      !Object.hasOwn(assignments, assigned.id) &&
        /^[0-9a-f]{64}$/.test(assigned.id),
    );
    assignments[assigned.id] = job;
    if (assigned.revision === undefined && assigned.stage === undefined)
      bound = false;
    else check(assigned.revision === revision && assigned.stage === phase);
    const observed = await observe(directory, job);
    const transport = one(
      events,
      (e) => e.type === "transport" && e.sessionID === job.sessionID,
    );
    check(
      assigned.agent === job.agent &&
        assigned.selected === job.model &&
        transport.claim === pin([assigned.id, job.sessionID]) &&
        assigned.at >= observed.started &&
        transport.at >= assigned.at &&
        transport.at <= observed.completed,
    );
    const charge = reconcileDebit(job, transport, paid, subscriptions);
    if (charge) {
      check(!claims.has(charge.claim));
      claims.add(charge.claim);
    }
    charges.push(charge);
    records.push({ ...observed, revision });
  }
  check(
    single
      ? records[0].agent ===
          (phase === "repair" ? "ots-planning-engineering" : "ots-planning-ux")
      : phaseGate("opencode", phase, revision, records).pass,
  );
  const complete =
    bound &&
    charges.every(Boolean) &&
    typeof parent === "string" &&
    /^ses_[a-zA-Z0-9_-]{1,96}$/.test(parent);
  if (complete) {
    const verified = verifyFunding(
      { key: { sessionID: parent }, events, jobs: assignments },
      records,
      { paid, subscriptions },
      phase,
    );
    check(pin(verified) === pin(charges));
  }
  return {
    phase,
    revision,
    records,
    charges,
    linked: charges.filter(Boolean).length,
    revisionBound: bound,
    complete,
    digest: pin([records, charges]),
    authorized: false,
  };
}
