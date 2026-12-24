import { z } from "zod";
import { decision, price, type Decision } from "../domain/commerce.js";
import { sizingSchema, measure, delivery } from "../domain/sizing.js";
import { projection, type Preview } from "../domain/discovery.js";
import { digest } from "../domain/workflow.js";
const record = z.strictObject({
  version: z.int().positive(),
  decision,
  proof: digest,
  prior: digest,
});
export type State = z.infer<typeof record>;
export type History = {
  read: () => unknown;
  append: (s: State) => void;
  issued: (pin: string, version: number) => void;
};
export type OfferPorts = {
  current: () => {
    tenant: string;
    proposal: string;
    pin: string;
    granted: boolean;
    isolated: boolean;
    now: string;
    approval: string | null;
  };
  verify: (event: {
    proof: string;
    binding: string;
    decision: Decision;
  }) => boolean;
};
export type CommercialPage = Preview & { commercial?: string[] };
export function offer(
  value: unknown,
  authority: OfferPorts,
  hash: (data: unknown) => string,
  render: (page: CommercialPage) => { docx: Buffer; pdf: Buffer },
  history?: History,
) {
  const scope = sizingSchema.parse(value),
    pin = hash(scope),
    measured = measure(scope);
  let state: State | null = history
      ? record.nullable().parse(history.read())
      : null,
    shown: string | null = null;
  const check = () => {
    if (history && hash(history.read()) !== hash(state))
      throw Error("Reopen changed proposal");
    const auth = authority.current();
    if (
      auth.tenant !== scope.draft.tenant ||
      auth.proposal !== scope.proposal ||
      auth.granted !== true ||
      auth.isolated !== true ||
      auth.pin !== pin ||
      hash(sizingSchema.parse(value)) !== pin
    )
      throw Error("Scope changed");
    z.iso.date().parse(auth.now);
    return auth;
  };
  check();

  const binding = () =>
    hash([pin, state?.version ?? 0, state?.decision ?? null]);
  const project = (s: State | null) => {
    const auth = check();
    if (
      s &&
      authority.verify({
        proof: s.proof,
        binding: s.prior,
        decision: structuredClone(s.decision),
      }) !== true
    )
      throw Error("Decision withdrawn");
    const final = check();
    if (final.now < auth.now || final.approval !== auth.approval)
      throw Error("Scope changed");
    const amounts = s ? price(measured.points, s.decision) : null;
    if (amounts && final.now > amounts.validUntil) throw Error("Expired terms");
    const schedule =
      scope.history && measured.ready
        ? delivery(measured.points, scope.history)
        : null;
    return {
      version: s?.version ?? 0,
      points: measured.points,
      price: amounts,
      schedule,
      pin: hash([pin, s, amounts, schedule]),
      authorized: false,
    };
  };
  return {
    present() {
      check();
      shown = binding();
      return structuredClone({ ...measured, binding: shown });
    },
    decide(expected: string, input: unknown, proof: string) {
      check();
      const choice = decision.parse(input);
      if (
        expected !== shown ||
        shown !== binding() ||
        (!measured.ready && ["sell", "free"].includes(choice.choice))
      )
        throw Error("Review measurement first");
      const next = {
        version: (state?.version ?? 0) + 1,
        decision: choice,
        proof: digest.parse(proof),
        prior: expected,
      };
      const result = project(next);
      check();
      history?.append(next);
      state = next;
      shown = null;
      return result;
    },
    preview: () => project(state),
    issue() {
      const snapshot = state;
      const view = project(snapshot);
      const p = view.price;
      function approved() {
        const auth = check();
        if (
          !p ||
          auth.approval !== view.pin ||
          snapshot !== state ||
          project(state).pin !== view.pin ||
          !scope.draft.brand
        )
          throw Error("Approval required");
      }
      if (!p || (scope.draft.scope.open.length && !p.excludeOpen))
        throw Error("Resolve open questions");
      approved();
      const customer = projection(scope.draft);
      const commercial = [
        ...(scope.draft.scope.open.length
          ? ["Open decisions are outside this price."]
          : []),
        "Measurement revision " +
          scope.revision +
          " / Scope revision " +
          scope.draft.revision,
        ...scope.draft.scope.phases.map((phase, i) => {
          const fp = measured.rows
            .filter((x) => x.phase === phase.id)
            .reduce((n, x) => n + (x.points ?? 0), 0);
          return (
            "Phase " +
            (i + 1) +
            (phase.optional && !scope.selected.includes(phase.id)
              ? " excluded from total"
              : " included / " + fp + " FP")
          );
        }),
        view.points + " FP at " + p.currency + " " + p.unit + " per FP",
        "Base amount " + p.currency + " " + p.base,
        ...p.extras.map(
          (x) =>
            x.name +
            " (" +
            x.kind +
            (x.period ? " per " + x.period : "") +
            ") " +
            p.currency +
            " " +
            x.amount,
        ),
        "Total for included work " + p.currency + " " + p.total,
        ...p.installments.map(
          (x, i) => "Installment " + (i + 1) + " / " + p.currency + " " + x,
        ),
        "Valid through " + p.validUntil,
        p.conditions,
      ];
      const files = render({ ...customer, revision: view.version, commercial });
      approved();
      history?.issued(view.pin, view.version);
      return { ...files, preview: view, commercial };
    },
  };
}
