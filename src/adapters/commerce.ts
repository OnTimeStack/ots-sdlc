import { createHash } from "node:crypto";
import { offer, type OfferPorts } from "../application/commerce.js";
import { sizingSchema } from "../domain/sizing.js";
import { documents } from "./documents.js";
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function offerPin(value: unknown) {
  return hash(sizingSchema.parse(value));
}
export function openOffer(value: unknown, ports: OfferPorts) {
  return offer(value, ports, hash, documents);
}
import { privateStore } from "./store.js";
export function openOfferBook(root: string, value: unknown, ports: OfferPorts) {
  const scope = sizingSchema.parse(value),
    id = offerPin(value);
  const db = privateStore(root, "offers");
  const read = () => db.read(id);
  try {
    const session = offer(value, ports, hash, documents, {
      read,
      append(s) {
        db.transaction(() => {
          const current = read() as { version: number } | null;
          if ((current?.version ?? 0) + 1 !== s.version)
            throw Error("Revision conflict");
          db.save(id, s);
          db.save(id + "-" + s.version, s);
        });
      },
      issued(pin, version) {
        db.transaction(() => {
          const current = read() as { version: number } | null;
          const auth = ports.current();
          if (
            current?.version !== version ||
            auth.approval !== pin ||
            auth.pin !== id ||
            auth.tenant !== scope.draft.tenant ||
            auth.proposal !== scope.proposal ||
            auth.granted !== true ||
            auth.isolated !== true
          )
            throw Error("Stale approval");
          db.save("issued-" + pin, { id, version, pin });
        });
      },
    });
    return { ...session, close: db.close };
  } catch (e) {
    db.close();
    throw e;
  }
}
