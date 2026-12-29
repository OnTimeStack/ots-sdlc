// The private operator opens the window separately. A project or prompt
// cannot choose a path, a reader, a retention period or another run.
import { join } from "node:path";
import { homedir } from "node:os";
import { digest } from "./lifecycle.js";

export function metadata(state, type, fields) {
  const job = state.jobs[fields.id];
  const match = /^ots-(?:planning|discovery|review)-(.+)$/.exec(
    fields.agent ?? "",
  );
  const model = fields.selected ?? fields.model ?? job?.model;
  const receipt =
    type === "observed"
      ? job?.receipt
      : type === "response"
        ? fields
        : undefined;
  return {
    sequence: state.events.length,
    stage: state.stage,
    type,
    ...(match ? { role: match[1] } : {}),
    ...(typeof model === "string" ? { modelDigest: digest(model) } : {}),
    ...(Number.isSafeInteger(receipt?.tokens?.input)
      ? { inputTokens: receipt.tokens.input }
      : {}),
    ...(Number.isSafeInteger(receipt?.tokens?.output)
      ? { outputTokens: receipt.tokens.output }
      : {}),
    ...(Number.isFinite(receipt?.cost) && receipt.cost > 0
      ? { measuredMicroUsd: Math.round(receipt.cost * 1e6) }
      : {}),
  };
}
export async function attachCapture(current, directory, sessionID, checkout) {
  const grant = current()?.diagnostic;
  if (!grant || grant.sessionID !== sessionID || grant.checkout !== checkout)
    return;
  const pin = digest(grant);
  const valid = () =>
    grant.expires > Date.now() &&
    grant.expires <= grant.issued + 86400000 &&
    Number.isSafeInteger(grant.issued) &&
    Number.isSafeInteger(grant.expires) &&
    grant.issued <= Date.now() &&
    digest(current()?.diagnostic ?? null) === pin;
  if (!valid()) return;
  const { openAudit } = await import("../../dist/adapters/audit.js");
  const scope = { task: "opencode", run: sessionID, pin };
  return (event) => {
    const log = openAudit({
      directory: join(homedir(), ".local/share/ots-sdlc/diagnostics"),
      checkout: directory,
      ...scope,
      current: valid,
      now: () => Math.floor(Date.now() / 1000),
    });
    try {
      return log.record(
        { ...scope, ...event },
        event.type === "response" && event.stage === "implementation",
      );
    } finally {
      log.close();
    }
  };
}
