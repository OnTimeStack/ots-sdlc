import { comparisonPin, planners } from "../dist/index.js";
// Offline rehearsal only. No production authority or human decision is inferred.
export const simulatedScope = {
  surface: "non-ui",
  reason: "Inventory service has no human-facing output.",
  inventory: "9".repeat(64),
};
export const simulatedExperience = (role, candidate) =>
  role === "ux"
    ? {
        experience: {
          plan: simulatedScope,
          report: { ...simulatedScope, candidate },
        },
      }
    : {};
export function simulatedRefinement(
  change = () => {},
  changePrototype = () => {},
) {
  return {
    planning(binding) {
      const evidence = {
        ...binding,
        experience: simulatedScope,
        mvp: {
          first: "Allocate the last item in one store",
          safeguards: "Prevent duplicate allocation",
          success: "Only one buyer succeeds",
          expansion: { later: "Multiple stores", when: "Orders span stores" },
          choice: "selected",
        },
        reports: planners.map(({ role }, i) => ({
          role,
          reviewer: "fixture-" + role,
          context: String(i + 1).repeat(64),
          receipt: "a" + (i + 4).toString(16).repeat(63),
          challenge: [
            "Is one store enough?",
            "Can distributed locking wait?",
            "How do we test concurrency?",
            "Who sees the stock refusal?",
            "Are visual components affected?",
            "Can callers identify a rejected order?",
            "Are local formats part of this API?",
          ][i],
          response: [
            "Start with one location",
            "Use one stock record",
            "Simulate two buyers",
            "Return an actionable failure to the caller",
            "This service has no rendered components",
            "Use structured status codes for clients to present",
            "Keep quantities numeric and error codes locale neutral",
          ][i],
        })),
        offer: {
          format: "simulation",
          scenario: "Two buyers try to buy one item",
          question: "When is the item promised?",
          synthetic: true,
        },
        response: { kind: "declined" },
        receipt: "e".repeat(64),
      };
      changePrototype(evidence);
      return evidence;
    },
    attestPlanning: () => true,
    snapshot(binding) {
      const comparison = {
        audience: "Store customers",
        outcome: "Avoid promising unavailable stock",
        localOnly: false,
        question: null,
        options: [
          {
            id: "checkout",
            approach: "Check stock during checkout",
            cost: "Late refusal",
            processing: "remote",
            data: "Order lines until checkout",
            experiment: "Race two buyers for one item",
            reconsider: "Checkout refusal is too frequent",
            constraint: null,
          },
          {
            id: "reserve",
            approach: "Reserve stock when adding an item",
            cost: "Abandoned carts hold items",
            processing: "remote",
            data: "Expiring cart identifier",
            experiment: "Measure idle holds",
            reconsider: "Too many idle holds",
            constraint: null,
          },
        ],
        critiques: [
          {
            role: "product",
            objection: "Customers may expect a reservation",
            reconsider: "Customers expect a promise at checkout only",
            response: "Show availability terms before checkout",
            order: ["reserve", "checkout"],
          },
          {
            role: "technology",
            objection: "Cart locks can outlive sessions",
            reconsider: "Short holds stay within capacity",
            response: "Expire abandoned holds",
            order: ["checkout", "reserve"],
          },
          {
            role: "engineering",
            objection: "Two checkouts may compete",
            reconsider: "Race tests fail during checkout",
            response: "Test atomic allocation",
            order: ["checkout", "reserve"],
          },
          {
            role: "ux",
            objection: "A late refusal may surprise a buyer",
            reconsider: "Retries exceed the support threshold",
            response: "Expose an explicit stock conflict",
            order: ["reserve", "checkout"],
          },
          {
            role: "design-system",
            objection: "A new stock state may require new client components",
            reconsider: "A new client is included in scope",
            response: "Reuse the service contract without a UI change",
            order: ["checkout", "reserve"],
          },
          {
            role: "accessibility",
            objection: "Timed holds can penalize slower checkout",
            reconsider: "A hold can be extended without losing stock",
            response: "Avoid time limits in this service",
            order: ["checkout", "reserve"],
          },
          {
            role: "i18n",
            objection: "Clients may display deadlines in another time zone",
            reconsider: "Clients already handle timed holds",
            response: "Avoid locale-dependent deadlines",
            order: ["checkout", "reserve"],
          },
        ],
      };
      const snapshot = {
        ...binding,
        comparison,
        comparisonPin: comparisonPin(comparison),
        choice: { kind: "delegate" },
        receipt: "d".repeat(64),
        reports: comparison.critiques.map(({ role }, i) => ({
          role,
          reviewer: "fixture-" + role,
          context: String(i + 1).repeat(64),
          receipt: (i + 4).toString(16).repeat(64),
        })),
      };
      change(snapshot);
      return snapshot;
    },
    attest: () => true,
  };
}
