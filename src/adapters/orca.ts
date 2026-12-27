import { z } from "zod";
import { digest, key } from "../domain/workflow.js";
import { hosts } from "../domain/host-protocol.js";
import {
  delegationPreview,
  queueSpecialist,
  type Intent,
} from "./delegation.js";
import {
  orcaInput,
  selector,
  transport,
  checkRuntime,
  call,
  checkAssignment,
  type OrcaTarget,
  type OrcaCLI,
} from "./orca-cli.js";
import { fingerprint, privateStore } from "./store.js";

export function orcaPreview(input: unknown, now: number) {
  const { batch, target } = orcaInput.parse(input);
  const result = delegationPreview(batch, now);
  const selected = result.specialist;
  const supported =
    batch.policy.host === "orca" &&
    (!selected || hosts.some((h) => h === selected.agent));
  return {
    ...result,
    ...(!supported
      ? {
          mode: "single" as const,
          reason: "unsupported-host",
          specialist: null,
        }
      : {}),
    binding:
      supported && selected
        ? fingerprint([
            "orca-binding-v1",
            result.policy,
            result.evidence,
            selected,
            target,
          ])
        : null,
    liveQualified: false,
  };
}
export function inspectOrca(input: unknown, cli: OrcaCLI, now: number) {
  const blocked = { pass: false, authorized: false, liveQualified: false };
  try {
    const data = orcaInput.parse(input);
    const plan = orcaPreview(data, now);
    if (!plan.specialist) return blocked;
    checkAssignment(transport(cli), data.target, plan.specialist.agent);
    return { ...blocked, pass: true, binding: plan.binding };
  } catch {
    return blocked;
  }
}

type Operation = "start" | "reconcile" | "inspect" | "stop";
type Assignment = Readonly<{
  binding: string;
  target: OrcaTarget;
  intent: Intent;
}>;
type Control = Readonly<{
  binding: string;
  target: OrcaTarget;
  operation: Operation;
  dispatch: string | null;
  request: string | null;
}>;
export type OrcaAuthority = {
  now: () => number;
  // Verify consent, evidence, exact checkout, isolation, revocation and a reserved budget.
  verify: (assignment: Assignment) => boolean;
  // Independently resolve the affected profile set and enforced sandbox ceiling.
  isolation: (assignment: Assignment) => {
    profiles: readonly string[];
    level: Intent["level"];
    binding: string;
  };
  control: (action: Control) => boolean;
  // Verify the full host receipt independently and return only this minimized projection.
  attest: (action: Control, receipt: unknown) => unknown;
};
const proof = z.strictObject({
  binding: digest,
  dispatch: key,
  run: key,
  task: key,
  receipt: digest,
  state: z.enum(["running", "succeeded", "failed", "stopped"]),
  exitConfirmed: z.boolean(),
});
const record = z.strictObject({
  binding: digest,
  dispatch: key.nullable(),
  stopping: z.boolean(),
  last: proof.nullable(),
});
const outcome = (status: string) => ({
  status,
  authorized: false,
  liveQualified: false,
});
const assignmentKey = (t: OrcaTarget) =>
  fingerprint(["orca-task", t.run, t.task]);
const lease = (t: OrcaTarget) => "worktree:" + t.worktree;
const unique = (values: string[]) => new Set(values).size === values.length;
export function openOrca(root: string, cli: OrcaCLI, authority: OrcaAuthority) {
  const invoke = transport(cli);
  const db = privateStore(root, "orca");
  function store(
    id: string,
    before: z.infer<typeof record>,
    action: Control,
    raw: unknown,
  ) {
    const p = proof.parse(authority.attest(action, raw));
    if (p.receipt === p.binding || p.receipt === before.last?.receipt)
      throw Error("Repeated receipt");
    if (
      p.binding !== action.binding ||
      p.run !== action.target.run ||
      p.task !== action.target.task ||
      (action.dispatch !== null && action.dispatch !== p.dispatch) ||
      (action.operation === "stop" && p.state !== "stopped") ||
      (p.state === "stopped" && !p.exitConfirmed) ||
      (p.state === "running" && p.exitConfirmed)
    )
      throw Error("Unconfirmed worker");
    db.transaction(() => {
      const owner = "dispatch:" + p.dispatch;
      const slot = lease(action.target);
      if (
        db.read(slot) !== id ||
        db.read("proof:" + p.receipt) ||
        before.last?.exitConfirmed ||
        (before.last &&
          before.last.state !== "running" &&
          p.state !== before.last.state &&
          p.state !== "stopped")
      )
        throw Error("Stale observation");
      if (p.exitConfirmed) db.save(slot, null);
      if (
        fingerprint(before) !== fingerprint(db.read(id)) ||
        (db.read(owner) ?? id) !== id
      )
        throw Error("Conflicting worker");
      db.save("proof:" + p.receipt, id);
      db.save(owner, id);
      db.save(id, { ...before, dispatch: p.dispatch, last: p });
    });
    return p;
  }
  async function start(raw: unknown, approval: unknown) {
    try {
      const data = orcaInput.parse(raw),
        t = Object.freeze(data.target);
      const id = assignmentKey(t);
      if (db.read(id)) return outcome("reconcile");
      const now = authority.now(),
        plan = orcaPreview(data, now);
      const a = z
        .strictObject({ binding: digest, grant: z.unknown() })
        .parse(approval);
      if (!plan.specialist || !plan.binding || a.binding !== plan.binding)
        return outcome("single");
      const binding = plan.binding;
      const valid = (intent: Intent) => {
        const assignment = Object.freeze({ intent, binding, target: t });
        if (authority.verify(assignment) !== true) return false;
        const fence = authority.isolation(assignment);
        if (
          fence.level !== intent.level ||
          fence.binding !== binding ||
          fingerprint([...fence.profiles].sort()) !==
            fingerprint(data.batch.policy.designs.map((d) => d.profile).sort())
        )
          return false;
        const clock = authority.now();
        return (
          Number.isSafeInteger(clock) && clock >= now && clock < intent.expires
        );
      };
      const result = await queueSpecialist(data.batch, a.grant, now, {
        verify: valid,
        enqueueOnce(intent) {
          const uses = [intent.run, intent.consent, intent.budget];
          if (!unique(uses) || db.read(id)) return false;
          checkAssignment(invoke, t, intent.agent);
          const pending = {
            binding,
            dispatch: null,
            stopping: false,
            last: null,
          };
          // Persist the claim before the first effect. A crash cannot free it for retry.
          const claimed = db.transaction(() => {
            const locks = uses.map((value) => "use:" + value);
            if (
              db.read(id) ||
              db.read(lease(t)) ||
              locks.some((lock) => db.read(lock)) ||
              !valid(intent)
            )
              return false;
            for (const lock of locks) db.save(lock, id);
            db.save(lease(t), id);
            db.save(id, pending);
            return true;
          });
          if (!claimed) return false;
          // Revocation after the claim cannot strand an unused checkout. Keep
          // the spent identifiers, and never clear a lease after a CLI attempt.
          let current = false;
          try {
            current = valid(intent);
          } finally {
            if (!current)
              db.transaction(() => {
                if (
                  db.read(lease(t)) === id &&
                  fingerprint(db.read(id)) === fingerprint(pending)
                ) {
                  db.save(lease(t), null);
                  db.save(id, { binding, revoked: true });
                }
              });
          }
          if (!current) return false;
          const raw = call(
            invoke,
            "orchestration worker-start",
            "--from",
            t.coordinator,
            "--run",
            t.run,
            "--task",
            t.task,
            "--worktree",
            selector(t),
            "--agent",
            intent.agent,
          );
          const action = Object.freeze({
            operation: "start" as const,
            binding,
            target: t,
            dispatch: null,
            request: null,
          });
          return store(id, pending, action, raw).state === "running";
        },
      });
      return outcome(
        result.queued
          ? "running"
          : result.mode === "hold"
            ? "reconcile"
            : "single",
      );
    } catch {
      return outcome("reconcile");
    }
  }
  function supervise(
    input: unknown,
    op: "inspect" | "stop" | "reconcile",
    reference?: string,
  ) {
    try {
      if (!["inspect", "stop", "reconcile"].includes(op))
        return outcome("hold");
      const { target, batch } = orcaInput.parse(input),
        t = Object.freeze(target),
        id = assignmentKey(t);
      const before = record.parse(db.read(id));
      // Re-derive the original binding even after expiry so revocation remains possible.
      if (
        orcaPreview({ target: t, batch }, batch.policy.expires - 1).binding !==
        before.binding
      )
        return outcome("hold");
      const { binding, dispatch, last } = before;
      const request = op === "reconcile" ? z.uuid().parse(reference) : null;
      if (
        last?.exitConfirmed ||
        (dispatch === null) !== (request !== null) ||
        (op === "stop" && before.stopping)
      )
        return outcome("hold");
      const action = Object.freeze({
        operation: op,
        binding,
        target: t,
        dispatch,
        request,
      });
      if (authority.control(action) !== true) return outcome("hold");
      checkRuntime(invoke, t);
      if (authority.control(action) !== true) return outcome("hold");
      let receipt;
      if (request) {
        const result = call(
          invoke,
          "orchestration request-show",
          "--request",
          request,
        );
        if (
          result.requestId !== request ||
          result.state !== "completed" ||
          result.method !== "orchestration.workerStart" ||
          !result.receipt
        )
          return outcome("reconcile");
        receipt = result.receipt;
      } else {
        if (!dispatch) return outcome("hold");
        if (op === "stop") {
          db.transaction(() => {
            if (fingerprint(before) !== fingerprint(db.read(id)))
              throw Error("Changed dispatch");
            if (authority.control(action) !== true)
              throw Error("Changed control grant");
            before.stopping = true;
            db.save(id, before);
          });
        }
        receipt = call(
          invoke,
          op === "stop"
            ? "orchestration worker-stop"
            : "orchestration worker-show",
          "--dispatch",
          dispatch,
        );
      }
      return outcome(store(id, before, action, receipt).state);
    } catch {
      return outcome("reconcile");
    }
  }
  return { start, supervise, close: db.close };
}
