import { App } from "./app.js";
import edition from "./data/edition.json" with { type: "json" };
import catalogs from "./data/rights.json" with { type: "json" };

const slot = { type: "string", description: "Placement ID from inspect_asset.", enum: edition.slots.map(({ id }) => id) };
const version = {
  type: "integer", minimum: 0, description: "The latest edition version from inspect_asset or a write receipt."
};
const offer = {
  type: "string", description: "Current offer ID from inspect_asset.",
  enum: Object.values(catalogs).flatMap(({ offers }) => Object.keys(offers))
};
const counter = {
  type: "string", description: "One of the counter IDs from inspect_asset.",
  enum: Object.values(catalogs).flatMap(({ counters }) => counters.map(({ id }) => id))
};
const propose = { slotId: slot, offerId: offer, expectedVersion: version };

async function reviewLiveRequest(args) {
  const { AssistantMount } = await import("./site.js");
  return AssistantMount.reviewChange({
    action: "ask_rights_holder", origin: new URL(document.URL).origin, effect: "write", arguments: args
  });
}

export function registerActions(actions, { review = reviewLiveRequest, waitForPreview } = {}) {
  function register(name, effect, description, properties, required, execute) {
    actions.register({
      name, effect, description, inputSchema: { type: "object", properties, required, additionalProperties: false },
      async execute(args, context) {
        if (name === "ask_rights_holder") {
          const decision = await review(args);
          if (decision?.ok === false) return decision;
          if (decision !== true) return { ok: false, reason: "The visitor kept the current edition." };
        }
        if (context.signal?.aborted) return { ok: false, reason: "The action expired." };
        return execute(args, context);
      }
    });
  }

  register("inspect_asset", "read",
    "Read the edition and the requested placement, or the selected one. Returns the version, terms, offers, and rights page links.",
    { slotId: slot }, [], (args) => App.page.inspectAsset(args));
  register("set_destination", "write",
    "Change where the flyer appears only when the visitor asks. Returns the updated edition.",
    { destination: { type: "string", enum: Object.keys(catalogs.studio.destinations), description: "Primary publishing destination." },
      alsoWeb: { type: "boolean", description: "Include Web as well as the venue handout." } },
    ["destination"], (args, { signal }) => App.page.setDestination(args, "Assistant", { signal, waitForPreview }));
  register("ask_rights_holder", "write",
    "Only when the visitor asks for a live rights check, run the consent and preflight sequence, and record the public result. Include counterId for a live counter.",
    { slotId: slot, expectedVersion: version, counterId: counter },
    ["slotId", "expectedVersion"], (args, { signal }) => App.page.askRightsHolder(args, signal));
  register("accept_offer", "write",
    "Apply a pending replacement on this page only when the visitor asks. Records the choice with no payment or contract.",
    propose, Object.keys(propose), (args, { signal }) => App.page.acceptOffer(args, "Assistant", { signal, waitForPreview }));
  register("counter_offer", "write",
    "Record a response from published sample terms only when the visitor asks. Keeps the flyer as it is until the offer is accepted.",
    { ...propose, counterId: counter }, [...Object.keys(propose), "counterId"],
    (args, { signal }) => App.page.counterOffer(args, "Assistant", { signal, waitForPreview }));
  register("remove_placement", "irreversible",
    "Remove a placement only when the visitor asks. Read inspect_asset again if the version has changed. The browser reviews the removal.",
    { slotId: slot, expectedVersion: version }, ["slotId", "expectedVersion"], (args) => App.page.removePlacement(args));
  register("export_credits", "read",
    "Read the exportable credit text for usable placements and the counts included and excluded.",
    {}, [], () => App.page.exportCredits());
  register("translate_credits", "read",
    "When the visitor asks to translate the exportable credits, check the translation peer and request consent. On success, the right panel shows its unverified reply.",
    { language: { type: "string", minLength: 1, maxLength: 64, description: "Language name chosen by the visitor." } },
    ["language"], (args, { signal }) => App.page.translateCredits(args, signal));
}
