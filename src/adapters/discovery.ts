import { createHash } from "node:crypto";
import { discoverySchema } from "../domain/discovery.js";
import { proposal, type Access } from "../application/discovery.js";
import { documents } from "./documents.js";
export function draftPin(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(discoverySchema.parse(value)))
    .digest("hex");
}
export function openDraft(value: unknown, current: () => Access) {
  return proposal(value, { pin: draftPin, current, render: documents });
}
export function matchesDraft(
  value: unknown,
  current: () => Access,
  files: { docx: Buffer; pdf: Buffer },
) {
  const expected = openDraft(value, current).export();
  return expected.docx.equals(files.docx) && expected.pdf.equals(files.pdf);
}
