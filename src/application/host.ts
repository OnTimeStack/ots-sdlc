import {
  capabilities,
  combine,
  hostEvent,
  outcome,
  route,
  publicTools,
  adapterVersion,
  type Host,
  type HostEvent,
  type Tool,
} from "../domain/host-protocol.js";
import { check } from "./check.js";
import { review } from "./review.js";
import { key, digest } from "../domain/workflow.js";

export function invoke(tool: Tool, args: unknown) {
  if (!Object.hasOwn(publicTools, tool)) throw Error("Unsupported tool");
  const data = publicTools[tool].parse(args);
  switch (tool) {
    case "ots_status":
      return {
        protocol: 1,
        version: adapterVersion,
        tools: Object.keys(publicTools),
        privateContext: false,
        specialistEvidence: "external-verifier-required",
        automatic: false,
        authorized: false,
      };
    case "ots_check":
      return check(data);
    case "ots_route":
      return route(data);
    case "ots_review": {
      const result = review(data);
      return {
        technical: result.technical,
        role: result.role,
        coverage: result.coverage,
        areas: result.defects.map((d) => d.area),
        hypotheses: result.hypotheses.length,
        authorized: false,
      };
    }
  }
}
export type Access = {
  grant: boolean;
  fresh: boolean;
  destination: string;
  cancelled: boolean;
  vetoes: unknown;
  model?: { name: string; receipt: string };
};
export type BrokerPorts = {
  now: () => number;
  current: (host: Host, event: HostEvent) => Access;
  invoke: (event: HostEvent) => unknown;
  reconcile: (event: HostEvent, proof: unknown) => unknown;
};
export type Journal = {
  begin: (
    e: HostEvent,
    binding: string,
    recovery: boolean,
  ) => "start" | "duplicate" | "pending" | "conflict";
  finish: (e: HostEvent, binding: string, result: string) => boolean;
  close: () => void;
};
export function broker(
  host: unknown,
  ports: BrokerPorts,
  journal: Journal,
  hash: (v: unknown) => string,
) {
  const h = capabilities(host);
  function submit(value: unknown, recovery?: { proof: unknown }) {
    let reserved = false;
    try {
      const event = hostEvent.parse(value);
      const { signal, deadline, attempt, ...action } = event;
      const binding = hash(action);
      if (!h.signals.includes(signal) || (signal === "hook" && !h.automatic))
        return { status: "unsupported" };
      if (!h.telemetry) return { status: "unqualified" };
      let previous = ports.now();
      function guard() {
        const a = ports.current(structuredClone(h), structuredClone(event));
        const now = ports.now();
        if (
          !Number.isSafeInteger(previous) ||
          previous < 0 ||
          !Number.isSafeInteger(now) ||
          now < previous ||
          now >= deadline ||
          a.cancelled !== false
        )
          return "cancelled";
        previous = now;
        const combined = combine(a.vetoes);
        if (combined !== "continue") return combined;
        if (
          a.grant !== true ||
          a.destination !== event.destination ||
          a.fresh !== true
        )
          return "deny";
        return a;
      }
      const first = guard();
      if (typeof first === "string") return { status: first };
      const state = journal.begin(event, binding, !!recovery);
      if (state === "duplicate" || state === "conflict")
        return { status: state };
      if ((state === "pending") !== !!recovery) return { status: "pending" };
      reserved = true;
      const before = guard();
      if (typeof before === "string") return { status: "pending" };
      const raw = recovery
        ? ports.reconcile(structuredClone(event), recovery.proof)
        : ports.invoke(structuredClone(event));
      const parsed = outcome.safeParse(raw);
      if (!parsed.success || parsed.data.destination !== event.destination)
        return { status: "pending" };
      const valid = {
        pause: ["paused"],
        resume: ["resumed"],
        review: ["pass", "fail"],
        check: ["pass", "fail"],
      };
      if (
        parsed.data.status !== "held" &&
        !valid[event.operation].includes(parsed.data.status)
      )
        return { status: "pending" };
      const last = guard();
      if (typeof last === "string") return { status: "pending" };
      const result = parsed.data;
      if (!journal.finish(event, binding, JSON.stringify(result)))
        return { status: "pending" };
      const model =
        last.model &&
        digest.safeParse(last.model.receipt).success &&
        key.safeParse(last.model.name).success
          ? last.model.name
          : null;
      return {
        ...result,
        binding,
        model,
        host: h.host,
        version: h.version,
        edition: h.edition,
        surface: h.surface,
        simulated: h.simulated,
        authorized: false,
      };
    } catch {
      return { status: reserved ? "pending" : "held" };
    }
  }
  return {
    dispatch: (input: unknown) => submit(input),
    resolve: (input: unknown, proof: unknown) => submit(input, { proof }),
    close: journal.close,
  };
}
