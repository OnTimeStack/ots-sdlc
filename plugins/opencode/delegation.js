import { decide } from "./router.js";
import { homedir } from "node:os";
import { claim, funded, protectedTier } from "./funding.js";
import { portfolioChoice, scope } from "./portfolio.js";
import {
  supported,
  recent,
  identity,
  evaluate,
  rank,
  preservesCapacity,
} from "./catalog.js";

// Mutate only the new child tool input. The native request resolver cannot
// change providers, and the parent session must keep its original model.
export async function delegate(
  ctx,
  event,
  load,
  home = homedir(),
  now = Date.now(),
  controller,
) {
  const args = event.input;
  if (
    event.tool !== "subagent" ||
    !supported(args?.agent) ||
    args.model != null ||
    args.sessionID != null
  )
    return;
  try {
    const policy = load(),
      grant = policy?.delegation;
    const profile = scope(
      policy,
      ctx.location.directory,
      args.agent,
      event.sessionID,
      now,
    );
    if (profile) {
      const { model } = await ctx.session.get({ sessionID: event.sessionID });
      if (model && identity(model) === profile.from) {
        if (model.variant != null && model.variant !== "default") return;
        const { data: agent } = await ctx.agent.get({ agentID: args.agent });
        if (agent?.mode !== "subagent" || agent.model) return;
        const { data: models } = await ctx.model.list();
        const result = await portfolioChoice(
          {
            agent: args.agent,
            model,
            models,
            policy,
            sessionID: event.sessionID,
            now,
          },
          profile,
          { home, controller, execute: true },
        );
        if (result?.delegated) {
          args.model = result.selected;
          return result;
        }
        return;
      }
    }
    if (
      !recent(grant?.verifiedAt, now) ||
      !Array.isArray(grant.routes) ||
      !ctx.location.directory?.startsWith("/") ||
      grant.directory !== ctx.location.directory
    )
      return;
    const { sessionID } = event;
    const { model } = await ctx.session.get({ sessionID });
    if (
      !model ||
      protectedTier(model) ||
      (model.variant != null && model.variant !== "default")
    )
      return;
    const { data: agent } = await ctx.agent.get({ agentID: args.agent });
    if (agent?.mode !== "subagent" || agent.model) return;
    const { data: models } = await ctx.model.list();
    const result = evaluate({
      agent: args.agent,
      model,
      models,
      policy,
      sessionID,
      now,
    });
    if (!result) return;
    const { entries, input, output, critical } = result;
    const current = identity(model);
    const source = entries.find((r) => r.key === current);
    if (source?.status !== "eligible") return;
    const local = decide({
      agent: args.agent,
      model,
      models,
      policy,
      sessionID,
      now,
    });
    const choices = [];
    for (const row of entries) {
      if (
        row.status !== "eligible" ||
        row.quality === null ||
        protectedTier(row.model)
      )
        continue;
      if (row.model.providerID === model.providerID) {
        if (row.key === current || (local.change && row.id === local.selected))
          choices.push({ id: row.key, quality: row.quality, usd: row.usd });
        continue;
      }
      const match = grant.routes.filter(
        (r) =>
          r?.from === current && r.to === row.key && r.agent === args.agent,
      );
      if (
        match.length !== 1 ||
        !funded(match[0], row, sessionID, now, input, output) ||
        !preservesCapacity(row.model, source.model, input, output)
      )
        continue;
      choices.push({
        id: row.key,
        quality: row.quality,
        usd: row.usd,
        route: match[0],
      });
    }
    const winner = rank(choices, critical);
    if (!winner?.route) return;
    if (
      winner.route.billing === "reserved" &&
      !claim(winner.route.reservationID, home)
    )
      return;
    args.model = winner.id;
  } catch {
    // A busy reservation or unavailable provider leaves host selection intact.
    return;
  }
}
