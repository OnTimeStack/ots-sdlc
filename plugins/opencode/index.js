import { native } from "./native.js";
import { rehearsal } from "./rehearsal.js";
// OpenCode provides the schema runtime inside its server plugin host.
import { admissions, limitContext, validPayload } from "./accounts.js";
import { refresh } from "./refresh.js";
import { Schema } from "effect";
import { supported } from "./router.js";
import { constrain, freeID, capRates } from "./free.js";
import { delegate } from "./delegation.js";
import {
  inheritance,
  catalogTool,
  planTool,
  resolveModel,
  readPolicy,
} from "./adapter.js";
export default {
  id: "ots-sdlc",
  async setup(ctx) {
    if (await native(ctx)) return;
    if (readPolicy()?.publicRefresh === true) await refresh();
    const children = inheritance();
    const tickets = admissions();
    const guarded = new Set();
    const resolved = new Map();
    const key = (r) => JSON.stringify([r.sessionID, r.agent]);
    const load = () => {
      const data = readPolicy();
      if (
        data &&
        (!ctx.location.directory?.startsWith("/") ||
          data.freeRouting?.directory !== ctx.location.directory)
      )
        delete data.freeRouting;
      if (
        data &&
        (!ctx.location.directory?.startsWith("/") ||
          data.teeRouting?.directory !== ctx.location.directory)
      )
        delete data.teeRouting;
      if (Array.isArray(data?.freeRouting?.models))
        for (const id of data.freeRouting.models)
          if (freeID(id)) guarded.add(id);
      return data;
    };
    await ctx.session.hook("http.request", async (input) => {
      if (input.kind !== "primary" || !supported(input.agent)) return;
      const route = resolved.get(key(input));
      if (
        !route ||
        route.id !== input.model.id ||
        route.provider !== input.model.providerID
      ) {
        input.response = new Response(
          "OTS specialist stopped. No authorized model with a current public score for this task.",
          { status: 403 },
        );
        return;
      }
      if (route.ticket?.funding === "subscription") {
        if (
          route.sent ||
          input.model.providerID !== "openai" ||
          input.request.url !== "https://api.openai.com/v1/responses" ||
          input.request.method !== "POST" ||
          !validPayload(
            route,
            await input.request
              .clone()
              .json()
              .catch(() => null),
          ) ||
          !/^Bearer (?!sk-)\S+$/i.test(
            input.request.headers.get("authorization") ?? "",
          )
        ) {
          input.response = new Response("Subscription transport unavailable", {
            status: 403,
          });
          return;
        }
        route.sent = true;
      }
      if (input.model.providerID !== "openrouter") return;
      if (route.cap) {
        try {
          input.request = await capRates(
            input.request,
            input.model.id,
            route.cap,
          );
        } catch {
          input.response = new Response("OTS model rate check failed", {
            status: 403,
          });
        }
        return;
      }
      if (!freeID(input.model.id)) return;
      const grant = load()?.freeRouting;
      if (!guarded.has(input.model.id)) return;
      const block = new Response(
        JSON.stringify({
          error: {
            message:
              "OTS free model verification failed. Check provider quota, request limits and profile.",
          },
        }),
        { status: 403, headers: { "content-type": "application/json" } },
      );
      try {
        input.request = await constrain(input.request, input.model.id, grant);
      } catch {
        input.response = block;
      }
    });
    await ctx.session.hook("prompt", async ({ sessionID }) => {
      const child = await ctx.session.get({ sessionID });
      if (child.parentID && supported(child.agent))
        tickets.bind(child.parentID, child.agent, sessionID);
    });
    await ctx.session.hook("experimental.model.resolve", async (request) => {
      if (!supported(request.agent)) return;
      if (request.kind !== "primary") {
        if (tickets.active(request.sessionID))
          throw Error("Auxiliary request outside specialist reservation");
        return;
      }
      if (tickets.active(request.sessionID))
        throw Error("Specialist reservation already consumed");
      const child = await ctx.session.get({ sessionID: request.sessionID });
      if (child.parentID) {
        const ticket = tickets.take(child.parentID, request);
        if (ticket) {
          resolved.set(key(request), {
            id: request.model.id,
            provider: request.model.providerID,
            ticket,
          });
          return;
        }
      }
      const previous = resolved.get(key(request));
      resolved.delete(key(request));
      const policy = load();
      const repeat =
        previous?.cap &&
        previous.id === request.model.id &&
        previous.provider === request.model.providerID &&
        !request.pinned &&
        (request.model.variant == null || request.model.variant === "default");
      const original = repeat
        ? {
            ...request,
            model: { id: previous.cap.source, providerID: previous.provider },
          }
        : request;
      const decision = await resolveModel(
        ctx,
        original,
        () => policy,
        children,
      );
      if (repeat) {
        if (
          !decision?.change ||
          decision.reason !== "tee-selection" ||
          decision.selected !== request.model.id
        )
          return;
      }
      if (
        decision &&
        !decision.blocked &&
        (decision.selected || decision.reason === "pinned")
      )
        resolved.set(key(request), {
          id: request.model.id,
          provider: request.model.providerID,
          cap:
            decision.reason === "tee-selection" ? policy.teeRouting : undefined,
        });
    });
    await ctx.session.hook("context", (event) => {
      const route = resolved.get(key(event));
      if (!route?.ticket) return;
      if (route.ticket.funding === "subscription") {
        limitContext(event, route.ticket);
        route.bounded = true;
      }
    });
    await ctx.session.hook("retry", (event) => {
      if (tickets.active(event.sessionID)) event.decision = { retry: false };
    });
    await ctx.session.hook("model.request", (event) => {
      if (!supported(event.agent) || event.kind !== "primary") return;
      const r = resolved.get(key(event));
      if (
        !r ||
        r.id !== event.model.id ||
        r.provider !== event.model.providerID ||
        (r.ticket?.funding === "subscription" &&
          (!r.bounded || r.ticket.expires <= Date.now())) ||
        r.started
      )
        throw Error("No valid specialist route");
      if (r.ticket) r.started = true;
    });
    await ctx.session.hook("experimental.ws.handshake", (event) => {
      const r = resolved.get(key(event));
      if (r?.ticket?.funding !== "subscription") return;
      if (
        event.url !== "wss://chatgpt.com/backend-api/codex/responses" ||
        r.provider !== "openai"
      )
        throw Error("Unexpected subscription transport");
      r.socket = true;
    });
    await ctx.session.hook("experimental.ws.send", (event) => {
      if (!supported(event.agent)) return;
      const r = resolved.get(key(event));
      if (r && r.ticket?.funding !== "subscription") return;
      let payload;
      try {
        payload = JSON.parse(event.frame);
      } catch {}
      if (
        !r?.socket ||
        r.sent ||
        r.id !== event.model.id ||
        !validPayload(r, payload)
      ) {
        event.frame = "{}";
        throw Error("No subscription reservation");
      }
      r.sent = true;
    });
    await ctx.session.hook("experimental.idle", ({ sessionID }) => {
      tickets.idle(sessionID);
      children.idle(sessionID);
      for (const tag of resolved.keys())
        if (JSON.parse(tag)[0] === sessionID) resolved.delete(tag);
    });
    await ctx.tool.hook("execute.before", async (event) => {
      if (event.tool !== "subagent" || !supported(event.input?.agent)) return;
      tickets.begin(event.sessionID, event.input.agent, event.id);
      const decision = await delegate(ctx, event, load);
      if (decision?.delegated)
        tickets.issue(event.sessionID, event.input.agent, event.id, decision);
      else children.observe(event);
    });
    await ctx.tool.hook("execute.after", (event) => {
      if (event.tool === "subagent" && supported(event.input?.agent))
        tickets.end(event.sessionID, event.input.agent, event.id);
    });
    await ctx.tool.transform((editor) => {
      editor.add(planTool(ctx, Schema, load));
      editor.add(catalogTool(ctx, Schema, load));
    });
    return rehearsal(ctx.location.directory);
  },
};
