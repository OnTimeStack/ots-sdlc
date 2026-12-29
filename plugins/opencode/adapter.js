import { readFileSync, realpathSync, lstatSync } from "node:fs";
import { portfolioChoice, scope } from "./portfolio.js";
import { readBoards } from "./refresh.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { evaluate, publicEntry, identity } from "./catalog.js";
import { decide, supported } from "./router.js";

// Do not take authorization or evaluations from checkout files or tool inputs.
export function readPolicy(home = homedir()) {
  try {
    const path = join(home, ".config", "ots-sdlc", "opencode-models.json");
    const file = lstatSync(path);
    if (
      !file.isFile() ||
      file.size > 8388608 ||
      file.nlink !== 1 ||
      realpathSync(path) !== path ||
      (typeof process.getuid === "function" &&
        (file.uid !== process.getuid() || (file.mode & 0o077) !== 0))
    )
      return;
    const data = JSON.parse(readFileSync(path, "utf8"));
    if (data?.version === 1) return { ...data, benchmarks: readBoards(home) };
  } catch (error) {
    if (error.code === "ENOENT")
      return { version: 1, benchmarks: readBoards(home) };
    return;
  }
}
export async function plan(ctx, request, policy) {
  try {
    if (!supported(request.agent))
      return { reason: "unsupported", change: false };
    const { data: agents } = await ctx.agent.list();
    const current = agents.find((a) => a.id === request.agent);
    if (!current || current.mode !== "subagent")
      return { reason: "unavailable", blocked: true, change: false };
    if (current.model) return { reason: "pinned", change: false };
    const { data: models } = await ctx.model.list();
    return decide({
      agent: request.agent,
      sessionID: request.sessionID,
      model: request.model,
      pinned: request.pinned,
      models,
      policy,
    });
  } catch {
    return { reason: "unavailable", change: false, blocked: true };
  }
}
// Ambiguous concurrent pins must not grant an unscored automatic fallback.
// The most restrictive decision wins for concurrent siblings of the same role.
export function inheritance() {
  const parents = new Map();
  return {
    observe({ tool, input, sessionID }) {
      if (tool !== "subagent" || !supported(input?.agent)) return;
      if (!parents.has(sessionID)) parents.set(sessionID, new Map());
      const roles = parents.get(sessionID);
      const inherited =
        input.model != null ? false : input.sessionID == null ? true : null;
      const previous = roles.get(input.agent);
      roles.set(
        input.agent,
        previous === undefined || previous === inherited ? inherited : null,
      );
    },
    inherited: (parent, agent) => parents.get(parent)?.get(agent),
    idle: (sessionID) => parents.delete(sessionID),
  };
}
export async function resolveModel(ctx, request, load = readPolicy, children) {
  if (request.kind !== "primary" || !supported(request.agent)) return;
  const policy = load();
  if (ctx.session?.get) {
    try {
      const child = await ctx.session.get({ sessionID: request.sessionID });
      if (child.parentID) {
        const inherited = children?.inherited(child.parentID, request.agent);
        if (inherited === false) return { reason: "pinned", change: false };
        if (inherited !== true)
          return { reason: "unavailable", blocked: true, change: false };
        const parent = await ctx.session.get({ sessionID: child.parentID });
        if (identity(parent.model) !== identity(request.model)) {
          // The host can present the already resolved target on a later step.
          // Validate it against the original route again, including rate caps.
          const repeated = await plan(
            ctx,
            { ...request, model: parent.model },
            policy,
          );
          // A configured specialist model can differ from the parent by design.
          if (
            repeated.reason === "pinned" &&
            (await plan(ctx, request, policy)).reason === "pinned"
          )
            return repeated;
          if (
            repeated.change &&
            parent.model.providerID === request.model.providerID &&
            repeated.selected === request.model.id &&
            (request.model.variant == null ||
              request.model.variant === "default")
          )
            return repeated;
          return { reason: "unavailable", blocked: true, change: false };
        }
      }
    } catch {
      return { reason: "unavailable", blocked: true, change: false };
    }
  }
  const decision = await plan(ctx, request, policy);
  if (decision.change)
    request.model = {
      id: decision.selected,
      providerID: request.model.providerID,
    };
  return decision;
}

export function planTool(ctx, Schema, load = readPolicy) {
  return {
    name: "ots_model_plan",
    description:
      "Preview OTS specialist model selection without starting a model request. Supply the exact agent, provider and current model IDs only.",
    output: Schema.String,
    input: Schema.Struct({
      agent: Schema.String,
      provider: Schema.String,
      current: Schema.String,
    }),
    async execute({ agent, provider, current }, context) {
      const decision = await plan(
        ctx,
        {
          agent,
          model: { providerID: provider, id: current },
          sessionID: context.sessionID,
        },
        load(),
      );
      const policy = load();
      const profile = scope(
        policy,
        ctx.location?.directory,
        agent,
        context.sessionID,
      );
      if (
        profile &&
        decision.catalog &&
        profile.from === provider + "/" + current
      ) {
        try {
          const { data: models } = await ctx.model.list();
          decision.portfolio = await portfolioChoice(
            {
              agent,
              sessionID: context.sessionID,
              model: { providerID: provider, id: current },
              models,
              policy,
            },
            profile,
          );
        } catch {
          decision.portfolio = { selected: null, preview: true };
        }
      }
      return {
        output: JSON.stringify(decision),
        metadata: {},
      };
    },
  };
}

export function catalogTool(ctx, Schema, load = readPolicy) {
  return {
    name: "ots_model_catalog",
    description:
      "Audit specialist candidates across enabled OpenCode providers. Supply the agent ID, provider ID or * and zero-based offset. Each page lists up to 20 models.",
    output: Schema.String,
    input: Schema.Struct({
      agent: Schema.String,
      provider: Schema.String,
      offset: Schema.Number,
    }),
    async execute({ agent, provider, offset }, { sessionID }) {
      const reply = (data) => ({ output: JSON.stringify(data), metadata: {} });
      if (!supported(agent) || !Number.isSafeInteger(offset) || offset < 0)
        return reply({ reason: "unsupported" });
      try {
        const { data: models } = await ctx.model.list();
        const model = ctx.session?.get
          ? (await ctx.session.get({ sessionID })).model
          : undefined;
        const { entries, summary, input, output, qualityMargin } = evaluate({
          agent,
          models,
          model,
          sessionID,
          policy: load(),
        });
        const rows = entries
          .filter((r) => provider === "*" || r.model.providerID === provider)
          .sort((a, b) => a.key.localeCompare(b.key));
        return reply({
          summary,
          input,
          output,
          qualityMargin,
          total: rows.length,
          next: offset + 20 < rows.length ? offset + 20 : null,
          entries: rows.slice(offset, offset + 20).map(publicEntry),
        });
      } catch {
        return reply({ reason: "unavailable" });
      }
    },
  };
}
