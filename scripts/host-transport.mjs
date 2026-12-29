// Only the operator controls executable paths, UI bindings, credentials and the sandbox.
// This module never loads a command from the candidate or from agent output.
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { executionClients as hosts } from "../dist/index.js";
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
  if (["antigravity", "opencode"].includes(host))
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
      // The plugin is installed in a verified disposable profile. Ignoring it
      // also hides the installed skills from the model.
      "--no-read-memories",
      ...(thread ? ["resume"] : []),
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
  nativeRuntimeVerified: z.literal(true).optional(),
  disposablePluginProfile: z.literal(true).optional(),
  expires: z.int().positive(),
});
export async function connectTransports(root, ports, source, practice = true) {
  z.boolean().parse(practice);
  digest.parse(source);
  const check = await directoryCheck(root);
  check();
  const drivers = {};
  const used = new Set();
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
      ["antigravity", "opencode"].includes(host) ? "editor" : "cli",
    ];
    if (
      port?.practice !== practice ||
      operations.some((k) => typeof port[k] !== "function")
    )
      throw Error("Missing protected transport");
    let context, session, thread, index, proof;
    const threads = new Set();
    let busy = false,
      held = false;
    const preflight = async () => {
      check();
      const r = ready.parse(await port.preflight({ host, source, plugin }));
      return (
        r.host === host &&
        r.source === source &&
        r.expires > Date.now() &&
        (!["codex", "opencode"].includes(host) || r.disposablePluginProfile === true) &&
        (host !== "opencode" || r.nativeRuntimeVerified === true)
      );
    };
    const driver = Object.freeze({
      plugin,
      practice,
      preflight,
      async open(input) {
        if (
          busy ||
          context ||
          held ||
          input.host !== host ||
          input.source !== source
        )
          throw Error("Unverified session");
        busy = true;
        context = { ...input };
        try {
          if (!(await preflight())) throw Error("Unverified session");
          const info = await port.open({ ...context, plugin });
          session = digest.parse(info.session);
          index = 0;
          thread = null;
          return info;
        } catch (error) {
          held = true;
          throw error;
        } finally {
          busy = false;
        }
      },
      isolated: (id) => session === id && port.isolated(id),
      allowance: (ctx) => port.allowance(ctx),
      async send({ session: id, prompt, reservation, deadline, signal }) {
        if (
          busy ||
          held ||
          !Number.isSafeInteger(deadline) ||
          signal.aborted ||
          deadline <= Date.now()
        )
          throw Error("Invalid or pending turn");
        const active = context;
        busy = true;
        try {
          if (
            !session ||
            id !== session ||
            !context ||
            proof ||
            !(await preflight()) ||
            (await port.isolated(id)) !== true ||
            active !== context ||
            used.has(reservation)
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
            active !== context ||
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
          if (
            active !== context ||
            signal.aborted ||
            Date.now() >= deadline ||
            session !== id
          )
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
        } catch (error) {
          if (active === context) held = true;
          throw error;
        } finally {
          if (active === context) busy = false;
        }
      },
      async observe(id, phase, cancellation) {
        if (
          held ||
          busy ||
          id !== session ||
          !proof ||
          phase !== turnOrder[index]
        )
          throw Error("Missing turn");
        const expected = proof;
        busy = true;
        proof = null;
        const active = context;
        try {
          const observed = await port.observe(
            id,
            phase,
            { ...expected },
            cancellation,
          );
          const { binding, thread: ref, ...signal } = observed;
          if (
            cancellation?.aborted ||
            active !== context ||
            id !== session ||
            binding !== expected.binding ||
            ref !== thread ||
            signal.session !== id
          )
            throw Error("Wrong observation");
          index++;
          return signal;
        } catch (error) {
          if (active === context) held = true;
          throw error;
        } finally {
          if (active === context) busy = false;
        }
      },
      challenge: (id, tree) =>
        id === session && index === 3 && port.challenge(id, tree),
      finish(id) {
        if (
          held ||
          busy ||
          id !== session ||
          index !== turnOrder.length ||
          proof ||
          !check()
        )
          throw Error("Incomplete session");
        return port.finish(id);
      },
      async close() {
        try {
          await port.close();
        } finally {
          context = session = thread = proof = null;
          busy = held = false;
        }
      },
    });
    if (!practice) live.add(driver);
    drivers[host] = driver;
  }
  return Object.freeze(drivers);
}
