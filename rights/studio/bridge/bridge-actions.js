import catalog from "../catalog.public.json" with { type: "json" };
import { useOptions, publicCounter } from "../public-terms.mjs";
import { registerRights } from "../register.mjs";

// Sample rule inputs for the optional budget scenario. Static modules are readable.
const minimumBudgetCents = 2500;

export const readers = {
  useOptions: (args) => useOptions(catalog, args),
  propose(args) {
    const result = publicCounter(catalog, args);
    if (!result.ok || args.budgetCents === undefined) return result;
    if (!Number.isSafeInteger(args.budgetCents) || args.budgetCents < 0 || args.budgetCents > 1000000) {
      return { ok: false, reason: "Use a valid non-negative budget in cents." };
    }
    if (args.budgetCents < minimumBudgetCents) {
      return { ok: true, decision: "declined", offer: null, reason: "The budget is outside this sample offer." };
    }
    return result;
  }
};

export function registerActions(actions) {
  registerRights(actions, catalog, readers, "bridge");
}
