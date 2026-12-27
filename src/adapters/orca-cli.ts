import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { z } from "zod";
import { digest } from "../domain/workflow.js";
import { hosts } from "../domain/host-protocol.js";
import { delegationBatch } from "../domain/delegation.js";
import { parseIntegerMessage } from "./strict-json.js";
import { fingerprint } from "./store.js";

const commands = {
  status: [],
  "worktree show": ["worktree"],
  "agent installed": ["worktree"],
  "orchestration run-show": ["id", "full"],
  "orchestration task-list": ["run", "from", "ready", "full"],
  "orchestration worker-start": [
    "run",
    "from",
    "task",
    "worktree",
    "agent",
    "full",
  ],
  "orchestration request-show": ["request", "full"],
  "orchestration worker-show": ["dispatch", "full"],
  "orchestration worker-stop": ["dispatch", "full"],
};
type Command = keyof typeof commands;
const catalog = z.object({
  schemaVersion: z.literal(1),
  commandCount: z.int().positive(),
  commands: z
    .array(
      z.object({
        command: z.string(),
        path: z.array(z.string()),
        flags: z.array(z.string()),
      }),
    )
    .max(2048),
});
export function orcaProbe(raw: unknown) {
  const parsed = catalog.safeParse(raw);
  const rows = parsed.data?.commands ?? [];
  const available = new Map(rows.map((row) => [row.command, row]));
  const missing = Object.entries(commands)
    .filter(([name, flags]) => {
      const row = available.get(name);
      return (
        !row ||
        row.path.join(" ") !== name ||
        !["environment", "json", ...flags].every((f) => row.flags.includes(f))
      );
    })
    .map(([name]) => name);
  return {
    pass:
      available.size === rows.length &&
      rows.length === parsed.data?.commandCount &&
      !missing.length,
    missing,
    mode: "registry",
    authorized: false,
    liveQualified: false,
    externalAction: false,
  };
}

const brief = z.object({
  spec: z.string().regex(/\S/),
  task_title: z.string(),
  display_name: z.string(),
  parent_id: z.string().nullable(),
  deps: z.string(),
});
export function orcaSpecification(row: unknown) {
  const { spec, task_title, display_name, parent_id, deps } = brief.parse(row);
  return fingerprint([
    "orca-spec-v1",
    spec,
    task_title,
    display_name,
    parent_id,
    deps,
  ]);
}
const target = z.strictObject({
  runtime: z.uuid(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  repo: z.uuid(),
  worktree: z.uuid(),
  commit: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  run: z.string().regex(/^run_[a-zA-Z0-9_-]{1,96}$/),
  generation: z.int().positive(),
  coordinator: z.string().regex(/^term_[0-9a-f-]{36}$/),
  task: z.string().regex(/^task_[a-zA-Z0-9_-]{1,96}$/),
  specification: digest,
});
export const orcaInput = z.strictObject({ batch: delegationBatch, target });
export type OrcaTarget = Readonly<z.infer<typeof target>>;
export type OrcaCLI =
  | Readonly<{ executable: string; dataRoot: string }>
  | ((args: readonly string[]) => unknown);
const identity = (t: OrcaTarget) => "wt2:local:" + t.worktree;
export const selector = (t: OrcaTarget) => "identity:" + identity(t);

export function transport(source: OrcaCLI) {
  if (typeof source === "function") return source;
  const { executable, dataRoot } = source;
  for (const f of [executable, dataRoot])
    if (!isAbsolute(f) || realpathSync(f) !== f)
      throw Error("Select a trusted Orca installation");
  if (
    !lstatSync(executable).isFile() ||
    !lstatSync(dataRoot).isDirectory() ||
    dirname(dataRoot) === dataRoot
  )
    throw Error("Invalid Orca profile");
  return (args: readonly string[]) => {
    const raw = execFileSync(executable, args, {
      cwd: dataRoot,
      env: {
        PATH: "/usr/bin:/bin",
        ORCA_USER_DATA_PATH: dataRoot,
        ORCA_DISABLE_BUN_AOT_RUNTIME: "1",
      },
      timeout: 30000,
      maxBuffer: 1048576,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return parseIntegerMessage(
      new TextDecoder("utf8", { fatal: true }).decode(raw),
      true,
    );
  };
}
export type Invoke = ReturnType<typeof transport>;
export function call(invoke: Invoke, command: Command, ...args: string[]) {
  const response = invoke(
    Object.freeze([
      ...command.split(" "),
      "--environment",
      "local",
      ...args,
      ...(command.startsWith("orchestration ") ? ["--full"] : []),
      "--json",
    ]),
  );
  return z
    .object({ ok: z.literal(true), result: z.record(z.string(), z.unknown()) })
    .parse(response).result;
}
export function checkRuntime(invoke: Invoke, t: OrcaTarget) {
  if (!orcaProbe(invoke(Object.freeze(["agent-context", "--json"]))).pass)
    throw Error("Orca command registry unavailable");
  const status = call(invoke, "status");
  const { runtime } = z
    .object({
      target: z.object({ kind: z.literal("local") }),
      runtime: z.object({
        reachable: z.literal(true),
        state: z.literal("ready"),
        connectionState: z.literal("connected"),
        runtimeId: z.literal(t.runtime),
        appVersion: z.literal(t.version),
        capabilities: z.array(z.string()),
      }),
    })
    .parse(status);
  if (
    ![
      "orchestration.contract.v1",
      "orchestration.worker-stop-verdict.v1",
    ].every((x) => runtime.capabilities.includes(x))
  )
    throw Error("Incomplete Orca controls");
}
export function checkAssignment(invoke: Invoke, t: OrcaTarget, agent: string) {
  checkRuntime(invoke, t);
  z.object({
    id: z.literal(t.run),
    consumer_generation: z.literal(t.generation),
    coordinator_handle: z.literal(t.coordinator),
    legacy: z.literal(0),
  }).parse(call(invoke, "orchestration run-show", "--id", t.run).run);
  const list = call(
    invoke,
    "orchestration task-list",
    "--run",
    t.run,
    "--from",
    t.coordinator,
    "--ready",
  );
  const tasks = z.array(z.object({ id: z.string() })).parse(list.tasks);
  const i = tasks.findIndex((x) => x.id === t.task);
  if (
    list.runId !== t.run ||
    list.legacyReadOnly !== false ||
    list.count !== tasks.length ||
    i < 0 ||
    tasks.filter((x) => x.id === t.task).length !== 1
  )
    throw Error("Task not ready");
  const row = brief
    .extend({
      run_id: z.literal(t.run),
      status: z.literal("ready"),
      created_by_terminal_handle: z.literal(t.coordinator),
      created_by_run_generation: z.literal(t.generation),
      result: z.null(),
      completed_at: z.null(),
    })
    .parse((list.tasks as unknown[])[i]);
  if (orcaSpecification(row) !== t.specification) throw Error("Task changed");
  const checkout = z.object({
    head: z.literal(t.commit),
    isMainWorktree: z.literal(false),
    isBare: z.literal(false),
  });
  checkout
    .extend({
      git: checkout,
      isArchived: z.literal(false),
      hostId: z.literal("local"),
      repoId: z.literal(t.repo),
      instanceId: z.literal(t.worktree),
      identity: z.object({
        key: z.literal(identity(t)),
        executionHostId: z.literal("local"),
        instanceId: z.literal(t.worktree),
      }),
    })
    .parse(call(invoke, "worktree show", "--worktree", selector(t)).worktree);
  const installed = z
    .array(z.object({ id: z.string() }))
    .parse(call(invoke, "agent installed", "--worktree", selector(t)).agents);
  if (
    !hosts.some((h) => h === agent) ||
    installed.filter((x) => x.id === agent).length !== 1
  )
    throw Error("Unavailable specialist");
  // Detect a runtime replacement during the read sequence.
  checkRuntime(invoke, t);
}
