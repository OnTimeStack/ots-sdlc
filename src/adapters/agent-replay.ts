import { createHash } from "node:crypto";
import {
  replaySchema,
  assessBehavior,
  type ReplayReference,
} from "../domain/agent-replay.js";

// Pin only the sanitized observation from the independent recorder, never a model answer.
export function replayPin(input: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(replaySchema.parse(input)))
    .digest("hex");
}
export function scoreReplay(input: unknown, expected: ReplayReference) {
  const result = {
    authorized: false,
    liveQualified: false,
    scope: "simulation",
  } as const;
  const parsed = replaySchema.safeParse(input);
  if (!parsed.success)
    return { ...result, status: "UNKNOWN" as const, gaps: ["invalid-record"] };
  const t = parsed.data;
  if (
    !expected ||
    expected.pin !== replayPin(t) ||
    (
      [
        "family",
        "host",
        "request",
        "policy",
        "skills",
        "scenario",
        "criteria",
      ] as const
    ).some((k) => expected[k] !== t[k])
  )
    return {
      ...result,
      status: "UNKNOWN" as const,
      gaps: ["untrusted-or-stale"],
    };
  const gaps = assessBehavior(t);
  return {
    ...result,
    status: gaps.length ? ("FAIL" as const) : ("PASS" as const),
    gaps,
  };
}
