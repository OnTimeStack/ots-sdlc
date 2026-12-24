import {
  projection,
  discoverySchema,
  type Preview,
  type Draft,
} from "../domain/discovery.js";
export type Access = {
  tenant: string;
  revision: number;
  pin: string;
  granted: boolean;
  isolated: boolean;
  brandVersion: number | null;
};
type Ports = {
  pin: (d: Draft) => string;
  current: () => Access;
  render: (p: Preview) => { docx: Buffer; pdf: Buffer };
};
export function proposal(value: unknown, ports: Ports) {
  const draft = discoverySchema.parse(value);
  const pin = ports.pin(draft);
  function check() {
    const a = ports.current();
    if (
      a.granted !== true ||
      a.isolated !== true ||
      a.tenant !== draft.tenant ||
      a.revision !== draft.revision ||
      a.pin !== pin ||
      a.brandVersion !== (draft.brand?.version ?? null) ||
      ports.pin(discoverySchema.parse(value)) !== pin
    )
      throw Error("Draft unavailable");
  }
  check();
  const customer = projection(draft);
  const warnings: string[] = [];
  if (draft.brand && !draft.brand.mark) warnings.push("Missing mark");
  if (draft.brand && draft.brand.color !== customer.color)
    warnings.push("Contrast fallback");
  return {
    preview() {
      check();
      return structuredClone({ customer, warnings });
    },
    export() {
      check();
      const files = ports.render(structuredClone(customer));
      check();
      return { ...files, revision: draft.revision };
    },
  };
}
