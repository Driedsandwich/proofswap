const object = (properties, required) => ({ type: "object", properties, required, additionalProperties: false });
const choice = (description, values) => ({ type: "string", description, enum: values });

export function registerRights(actions, catalog, readers, availability) {
  const owner = availability === "bridge" ? { availability, callerOrigins: ["*"] } : {};
  const input = {
    assetId: choice("Asset ID from this catalog.", Object.keys(catalog.assets)),
    uses: {
      type: "array",
      description: "All requested publishing destinations.",
      minItems: 1,
      maxItems: Object.keys(catalog.destinations).length,
      items: choice("A publishing destination.", Object.keys(catalog.destinations))
    }
  };
  actions.register({
    ...owner,
    name: "use_options",
    description: "Read the current sample terms, credit and any replacement offer for an asset and destinations.",
    inputSchema: object(input, ["assetId", "uses"]),
    effect: "read",
    execute: readers.useOptions
  });
  actions.register({
    ...owner,
    name: "propose",
    description: "Evaluate an editorial counterproposal. Returns a decision and public terms. The choice is recorded on the editorial page.",
    inputSchema: object({
      ...input,
      offerId: { type: "string", description: "Offer ID returned by use_options.", minLength: 1, maxLength: 80 },
      counterId: choice("Requested change to the current offer.", ["as_offered", ...catalog.counters.map(({ id }) => id)]),
      budgetCents: { type: "integer", description: "Optional sample budget ceiling in cents, supplied by the visitor.", minimum: 0, maximum: 1000000 }
    }, ["assetId", "uses", "offerId", "counterId"]),
    effect: "read",
    execute: readers.propose
  });
}
