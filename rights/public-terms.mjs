const priority = { usable: 0, review: 1, blocked: 2 };

export function validUses(destinations, uses) {
  return Array.isArray(uses) && uses.length > 0
    && new Set(uses).size === uses.length
    && uses.every((use) => typeof use === "string" && Object.hasOwn(destinations, use));
}

export function evaluateLicense(data, license, destinations) {
  const results = destinations.map((destination) => ({
    destination,
    ...(license.uses[destination] ?? {
      decision: "review",
      condition: `No published terms cover ${data.destinations[destination]}.`
    })
  }));
  const controlling = results.reduce((previous, result) =>
    priority[result.decision] >= priority[previous.decision] ? result : previous
  );
  return { ...controlling, version: license.version, results };
}

export function useOptions(catalog, { assetId, uses }) {
  if (typeof assetId !== "string" || !Object.hasOwn(catalog.assets, assetId)) {
    return { ok: false, reason: "Choose an asset from this rights holder." };
  }
  if (!validUses(catalog.destinations, uses)) {
    return { ok: false, reason: "Choose one or more distinct publishing destinations." };
  }
  const asset = catalog.assets[assetId];
  const check = evaluateLicense(catalog, asset.license, uses);
  const alternatives = (catalog.alternatives[assetId] ?? []).map((id) => ({ id, ...catalog.offers[id] }));
  const offer = check.decision === "usable" ? null :
    alternatives.find((item) => evaluateLicense(catalog, item.license, uses).decision === "usable") ?? null;
  return { ok: true, assetId, uses, current: { credit: asset.credit, check }, offer };
}

export function publicCounter(catalog, { assetId, uses, offerId, counterId }) {
  const options = useOptions(catalog, { assetId, uses });
  if (!options.ok) return options;
  const offer = Object.hasOwn(catalog.offers, offerId) && catalog.offers[offerId];
  if (!offer || !catalog.alternatives[assetId]?.includes(offerId)
      || evaluateLicense(catalog, offer.license, uses).decision !== "usable") {
    return { ok: false, reason: "Choose a current offer for this asset and these destinations." };
  }
  const counter = catalog.counters.find(({ id }) => id === counterId);
  if (counterId !== "as_offered" && !counter) return { ok: false, reason: "Choose a listed counterproposal." };
  const revision = counter?.offerId;
  const id = revision ?? offerId;
  const decision = counterId === "as_offered" || revision === offerId ? "accepted"
    : revision ? "counteroffer" : "declined";
  return {
    ok: true, decision,
    offer: { id, ...catalog.offers[id] },
    reason: counter?.reply ?? "The public offer is available as written."
  };
}
