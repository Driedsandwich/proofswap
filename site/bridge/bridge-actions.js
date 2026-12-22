import edition from "../data/edition.json" with { type: "json" };
import catalogs from "../data/rights.json" with { type: "json" };
import { assembleEdition, checkEdition } from "../edition.mjs";

const data = assembleEdition(edition, catalogs);

export function registerActions(actions) {
  actions.register({
    name: "check_edition",
    description: "Check supplied sample placements against public terms. Returns a decision and one controlling condition per asset.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: {
      type: "object", additionalProperties: false, required: ["placements", "uses"],
      properties: {
        placements: {
          type: "array", description: "Assets included in the caller's flyer.", maxItems: edition.slots.length,
          items: {
            type: "object", additionalProperties: false, required: ["assetId"],
            properties: {
              assetId: { type: "string", enum: Object.keys(data.assets), description: "Asset ID from the public catalogs." },
              offerId: { type: "string", enum: Object.keys(data.offers), description: "The offer applied to this replacement, if any." }
            }
          }
        },
        uses: { type: "array", description: "All intended publishing destinations.", minItems: 1,
          maxItems: 3, items: { type: "string", enum: Object.keys(data.destinations) } }
      }
    },
    execute: (args) => checkEdition(data, args)
  });
}
