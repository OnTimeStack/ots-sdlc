import { join } from "node:path";
import { mkdirSync, realpathSync, lstatSync, writeFileSync } from "node:fs";
// Only a trusted external budget controller can attest to a fully funded
// child session. Never mint a reservation from a price estimate or tool input.
export function funded(route, row, sessionID, now, input, output) {
  const m = row.model;
  if (
    m.modelID !== m.id ||
    !m.package ||
    route.package !== m.package ||
    route.endpoint !== (m.settings?.baseURL ?? null)
  )
    return false;
  if (row.pricing === "unknown") return false;
  if (row.rates?.length > 1) {
    if (JSON.stringify(route.rates) !== JSON.stringify(row.rates)) return false;
  } else if (
    route.input !== (row.rates?.[0].input ?? null) ||
    route.output !== (row.rates?.[0].output ?? null)
  )
    return false;
  if (route.billing === "unmetered")
    return (
      m.package === "@opencode/ai/providers/openai-compatible" &&
      /^http:\/\/127\.0\.0\.1:[0-9]{1,5}(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(
        route.endpoint,
      )
    );
  if (route.endpoint === null) {
    if (
      ![
        "aisdk:@opencode/claude-agent",
        "@opencode/ai/providers/openai/responses",
      ].includes(m.package)
    )
      return false;
  } else if (
    typeof route.endpoint !== "string" ||
    !route.endpoint.startsWith("https://")
  )
    return false;
  const expiry = Date.parse(route.expiresAt);
  return (
    route.billing === "reserved" &&
    route.sessionID === sessionID &&
    typeof sessionID === "string" &&
    sessionID.length > 0 &&
    typeof route.reservationID === "string" &&
    /^[a-zA-Z0-9_-]{16,96}$/.test(route.reservationID) &&
    route.enforced === true &&
    ["included", "cash"].includes(route.funding) &&
    Number.isSafeInteger(route.inputTokens) &&
    route.inputTokens >= input &&
    Number.isSafeInteger(route.outputTokens) &&
    route.outputTokens >= output &&
    expiry > now &&
    expiry - now <= 900000
  );
}
export function claim(id, home) {
  const dir = join(home, ".local/share/ots-sdlc/delegations");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (
    !info.isDirectory() ||
    realpathSync(dir) !== dir ||
    info.mode & 0o077 ||
    (typeof process.getuid === "function" && info.uid !== process.getuid())
  )
    return false;
  writeFileSync(join(dir, id), "claimed\n", { flag: "wx", mode: 0o600 });
  return true;
}
export function protectedTier(m) {
  return m.providerID === "openrouter" && /:(tee|free)$/i.test(m.id);
}
