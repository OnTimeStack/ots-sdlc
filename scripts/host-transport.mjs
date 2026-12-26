// Only the operator controls executable paths, UI bindings, credentials and the sandbox.
// This module never loads a command from the candidate or from agent output.
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { hosts } from "../dist/index.js";
import { digest } from "../dist/domain/workflow.js";
import { checkDirectory } from "./plugins.mjs";
import { bundle, listing } from "./marketplace.mjs";
import { metricPin } from "./metric-gate.mjs";

export const turnOrder = Object.freeze([
  "discover",
  "plan",
  "build",
  "review",
  "repair",
  "deliver",
]);
const uuid = z.uuid();
const hostName = z.enum(hosts);
const writable = new Set(["build", "repair"]);
export function transport(host, phase, workspace, plugin, thread) {
  hostName.parse(host);
  if (
    !turnOrder.includes(phase) ||
    (phase === "discover") !== (thread === null)
  )
    throw Error("Invalid phase");
  if (thread !== null) uuid.parse(thread);
  const write = writable.has(phase);
  const base = { host, phase, workspace, thread, write };
  if (host === "antigravity")
    return {
      ...base,
      surface: "editor",
      action: thread ? "continue" : "new",
      plugin,
    };
  let args;
  if (host === "claude") {
    args = [
      "--print",
      "--restricted",
      "--strict-mcp-config",
      "--plugin-dir",
      plugin,
      "--permission-mode",
      "dontAsk",
      "--output-format",
      "stream-json",
      "--verbose",
      "--tools",
      write ? "Read,Glob,Grep,Skill,Write,Edit" : "Read,Glob,Grep,Skill",
      "--max-turns",
      "12",
      ...(thread ? ["--resume", thread] : []),
    ];
  } else if (host === "codex") {
    args = [
      "exec",
      "--sandbox",
      write ? "workspace-write" : "read-only",
      "--no-subagents",
      "--web-search",
      "disabled",
      ...(thread ? ["resume"] : []),
      "--ignore-user-config",
      "--skip-git-repo-check",
      "--json",
      "-c",
      'marketplaces.ots-local.source_type="local"',
      "-c",
      "marketplaces.ots-local.source=" + JSON.stringify(join(plugin, "../..")),
      "-c",
      'plugins."ots-sdlc@ots-local".enabled=true',
      ...(thread ? [thread] : []),
      "-",
    ];
  } else {
    args = [
      "agent",
      "--print",
      "--sandbox",
      "enabled",
      "--workspace",
      workspace,
      "--output-format",
      "stream-json",
      ...(!write ? ["--mode", "plan"] : []),
      ...(thread ? ["--resume", thread] : []),
    ];
  }
  return {
    ...base,
    surface: "cli",
    args,
    delivery: host === "grok" ? "argument" : "stdin",
  };
}
export async function directoryCheck(root) {
  const expected = listing(await bundle());
  return () => {
    if (realpathSync(root) !== root) throw Error("Invalid installation");
    checkDirectory(root, expected);
    return true;
  };
}
const live = new WeakSet();
export function connected(driver) {
  return live.has(driver);
}
const ready = z.strictObject({
  host: hostName,
  source: digest,
  authenticated: z.literal(true),
  isolated: z.literal(true),
  includedOnly: z.literal(true),
  observerReady: z.literal(true),
  expires: z.int().positive(),
});
export async function connectTransports(root, ports, source, practice = true) {
  z.boolean().parse(practice);
  digest.parse(source);
  const check = await directoryCheck(root);
  check();
  const drivers = {};
  for (const host of hosts) {
    const port = ports[host],
      plugin = join(root, "plugins", host);
    const operations = [
      "open",
      "preflight",
      "consume",
      "challenge",
      "observe",
      "isolated",
      "finish",
      "allowance",
      "close",
      host === "antigravity" ? "editor" : "cli",
    ];
    if (
      port?.practice !== practice ||
      operations.some((k) => typeof port[k] !== "function")
    )
      throw Error("Missing protected transport");
    let context, session, thread, index, proof;
    const used = new Set(),
      threads = new Set();
    let busy = false;
    const preflight = async () => {
      check();
      const r = ready.parse(await port.preflight({ host, source, plugin }));
      return r.host === host && r.source === source && r.expires > Date.now();
    };
    const driver = Object.freeze({
      plugin,
      practice,
      preflight,
      async open(input) {
        if (
          context ||
          input.host !== host ||
          input.source !== source ||
          !(await preflight())
        )
          throw Error("Unverified session");
        context = { ...input };
        const info = await port.open({ ...input, plugin });
        session = digest.parse(info.session);
        index = 0;
        thread = null;
        return info;
      },
      isolated: (id) => session === id && port.isolated(id),
      allowance: (ctx) => port.allowance(ctx),
      async send({ session: id, prompt, reservation, deadline, signal }) {
        if (
          busy ||
          !Number.isSafeInteger(deadline) ||
          signal.aborted ||
          deadline <= Date.now()
        )
          throw Error("Invalid or pending turn");
        busy = true;
        try {
          if (
            id !== session ||
            !context ||
            proof ||
            used.has(reservation) ||
            !(await preflight()) ||
            !(await port.isolated(id))
          )
            throw Error("Unverified turn");
          used.add(reservation);
          const request = transport(
            host,
            turnOrder[index],
            context.workspace,
            plugin,
            thread,
          );
          const binding = metricPin([
            source,
            id,
            context.family,
            request.phase,
            digest.parse(reservation),
            metricPin(prompt),
          ]);
          if (
            signal.aborted ||
            deadline <= Date.now() ||
            (await port.consume({
              binding,
              reservation,
              session: id,
              phase: request.phase,
              deadline,
            })) !== true ||
            signal.aborted ||
            deadline <= Date.now()
          )
            throw Error("Reservation unavailable");
          if (
            !(await preflight()) ||
            (await port.isolated(id)) !== true ||
            signal.aborted ||
            deadline <= Date.now() ||
            session !== id
          )
            throw Error("Stale session");
          check();
          const observed = await port[request.surface]({
            ...request,
            prompt,
            signal,
            deadline,
            binding,
          });
          if (signal.aborted || Date.now() >= deadline)
            throw Error("Expired turn");
          const next = uuid.parse(observed.thread);
          if (
            (!thread && threads.has(next)) ||
            (thread && thread !== next) ||
            observed.binding !== binding ||
            observed.session !== id ||
            observed.phase !== request.phase ||
            observed.complete !== true
          )
            throw Error("Unverified response");
          threads.add(next);
          thread = next;
          proof = { binding, thread };
        } finally {
          busy = false;
        }
      },
      async observe(id, phase) {
        if (id !== session || !proof || phase !== turnOrder[index])
          throw Error("Missing turn");
        const expected = proof;
        busy = true;
        proof = null;
        const observed = await port.observe(id, phase, { ...expected });
        const { binding, thread: ref, ...signal } = observed;
        if (binding !== expected.binding || ref !== thread)
          throw Error("Wrong observation");
        busy = false;
        index++;
        return signal;
      },
      challenge: (id, tree) =>
        id === session && index === 3 && port.challenge(id, tree),
      finish(id) {
        if (id !== session || index !== turnOrder.length || proof || !check())
          throw Error("Incomplete session");
        return port.finish(id);
      },
      async close() {
        try {
          await port.close();
        } finally {
          context = session = thread = proof = null;
          busy = false;
        }
      },
    });
    if (!practice) live.add(driver);
    drivers[host] = driver;
  }
  return Object.freeze(drivers);
}
