import { evaluateLicense, publicCounter, useOptions, validUses } from "./public-terms.mjs";
export { evaluateLicense };

export function assembleEdition(edition, catalogs) {
  const assets = Object.fromEntries(Object.entries(edition.assets).map(([id, art]) => [
    id, { ...art, ...catalogs[art.holder].assets[id], origin: catalogs[art.holder].holder }
  ]));
  return {
    ...edition, assets, catalogs,
    destinations: catalogs.studio.destinations,
    offers: Object.assign({}, ...Object.values(catalogs).map(({ offers }) => offers))
  };
}

export function createState(data) {
  return {
    version: 0,
    destination: "venue",
    alsoWeb: false,
    placements: data.slots.map((slot) => ({ ...slot, offerId: null })),
    negotiations: {},
    preflights: {},
    lastPreflight: null,
    history: []
  };
}

export function getDestinations(state) {
  return state.destination === "venue" && state.alsoWeb ? ["venue", "web"] : [state.destination];
}

export function getPlacementResults(data, state) {
  const destinations = getDestinations(state);
  return state.placements.map((placement) => {
    const asset = data.assets[placement.assetId];
    const offer = data.offers[placement.offerId];
    return {
      ...placement, asset, credit: offer?.credit ?? asset.credit,
      check: evaluateLicense(data, offer?.license ?? asset.license, destinations)
    };
  });
}

function stamp(state, ...entries) {
  const time = new Date().toISOString();
  return [...state.history, ...entries.map((entry) => ({ ...entry, time }))];
}

function keyFor(state, slotId) {
  return `${slotId}:${getDestinations(state).join(",")}`;
}

export function getPreflight(state, slotId) {
  return state.preflights[keyFor(state, slotId)] ?? null;
}

function requestFor(state, placement) {
  return { assetId: placement.assetId, uses: getDestinations(state) };
}

export function updatePublishing(data, state, destination, alsoWeb = state.alsoWeb, who = "You") {
  if (!Object.hasOwn(data.destinations, destination)) return state;
  let next = { ...state, version: state.version + 1, destination, alsoWeb };
  for (const placement of getPlacementResults(data, next)) {
    const key = keyFor(next, placement.id);
    if (placement.offerId || Object.hasOwn(next.negotiations, key)) continue;
    const catalog = data.catalogs[placement.asset.holder];
    const request = requestFor(next, placement);
    const { offer } = useOptions(catalog, request);
    if (!offer) continue;
    next = {
      ...next,
      negotiations: { ...next.negotiations, [key]: offer.id },
      history: stamp(next,
        { who, title: "Requested a replacement", text: "Read the published replacement for these destinations.", request, source: "Published terms" },
        { who: catalog.holder, title: "Published replacement", text: `${data.assets[offer.assetId].title} · terms ${offer.license.version}` })
    };
  }
  return next;
}

export function getPendingOffer(data, state, slotId) {
  const placement = state.placements.find((item) => item.id === slotId);
  const id = state.negotiations[keyFor(state, slotId)];
  if (!placement || placement.offerId || !id) return null;
  const offer = data.offers[id];
  const check = evaluateLicense(data, offer.license, getDestinations(state));
  if (check.decision !== "usable") return null;
  return { id, ...offer, asset: data.assets[offer.assetId], check };
}

export function acceptOffer(data, state, slotId, who = "You") {
  const offer = getPendingOffer(data, state, slotId);
  if (!offer) return state;
  return {
    ...state, version: state.version + 1,
    placements: state.placements.map((placement) =>
      placement.id === slotId ? { ...placement, assetId: offer.assetId, offerId: offer.id } : placement),
    history: stamp(state, {
      who, title: "Accepted and applied",
      text: `${offer.asset.title} · terms ${offer.license.version}`
    })
  };
}

export function counterOffer(data, state, slotId, counterId, who = "You") {
  const offer = getPendingOffer(data, state, slotId);
  if (!offer) return state;
  const placement = state.placements.find((item) => item.id === slotId);
  const catalog = data.catalogs[data.assets[placement.assetId].holder];
  const counter = catalog.counters.find((choice) => choice.id === counterId);
  if (!counter) return state;
  const result = publicCounter(catalog, { ...requestFor(state, placement), offerId: offer.id, counterId });
  if (!result.ok) return state;
  return recordReply(state, placement, catalog, result, counter.message, "Published terms", who);
}

function recordReply(state, placement, catalog, result, message, source, who = "You") {
  const key = keyFor(state, placement.id);
  const id = result.offer?.id ?? state.negotiations[key] ?? null;
  return {
    ...state, version: state.version + 1,
    negotiations: { ...state.negotiations, [key]: id },
    history: stamp(state,
      { who, title: "Made a counterproposal", text: message, request: requestFor(state, placement), source },
      { who: catalog.holder, title: { counteroffer: "Revised the offer", declined: "Declined the proposal", accepted: "Accepted the proposal" }[result.decision],
        text: result.offer ? `${result.reason} Terms ${result.offer.license.version}.` : result.reason })
  };
}

export function recordPreflight(state, slotId, holder, check) {
  return {
    ...state, lastPreflight: { holder, ...check },
    preflights: slotId == null ? state.preflights : { ...state.preflights, [keyFor(state, slotId)]: check.verdict }
  };
}

// sent is true once the rights holder network was loaded to run the request.
export function recordLiveFailure(state, placement, reason, counterId, sent = false) {
  return { ...state, version: state.version + 1, history: stamp(state, {
    who: "You", title: counterId ? "Requested a live counterproposal" : "Requested live usage options",
    text: reason, request: requestFor(state, placement),
    source: sent ? "Rights holder network" : "Live rights request · not sent to the rights holder"
  }) };
}

// The translation records do not change the flyer, so they keep the edition version. A request
// that is still running stays current.
export function recordTranslationSent(state, { language, lines }) {
  return { ...state, history: stamp(state, {
    who: "You", title: "Asked to translate the credits",
    text: `Sent ${lines} credit ${lines === 1 ? "line" : "lines"}, the language name and Lingo Bridge's public instructions to your model provider, which runs Lingo Bridge's steps.`,
    request: { type: "translation", language, lines, failure: null }, source: "Credit translation"
  }) };
}

export function recordTranslationOutcome(state, { language, lines }, result) {
  return { ...state, history: stamp(state, {
    who: "Lingo Bridge", title: result.ok ? "Returned a translation" : "Translation did not complete",
    text: result.ok ? "Shown in the right panel as an unverified translation." : result.reason,
    request: { type: "translation", language, lines, failure: result.ok ? null : result.reason }, source: "Credit translation"
  }) };
}

export function recordLiveResult(data, state, placement, result, counterId) {
  const catalog = data.catalogs[data.assets[placement.assetId].holder];
  if (counterId) {
    const counter = catalog.counters.find(({ id }) => id === counterId);
    return recordReply(state, placement, catalog, result, counter.message, "Rights holder network");
  }
  const key = keyFor(state, placement.id);
  return {
    ...state, version: state.version + 1,
    negotiations: {
      ...state.negotiations,
      [key]: placement.offerId ? null : result.offer?.id ?? null
    },
    history: stamp(state,
      { who: "You", title: "Asked for usage options", text: "Asked the rights holder network for these destinations.", request: requestFor(state, placement), source: "Rights holder network" },
      { who: catalog.holder, title: result.offer ? "Offered a replacement" : "Returned current terms",
        text: result.offer ? `${data.assets[result.offer.assetId].title} · terms ${result.offer.license.version}` : result.current.check.condition })
  };
}

export function removePlacement(data, state, slotId) {
  const placement = state.placements.find((item) => item.id === slotId);
  if (!placement) return state;
  return {
    ...state, version: state.version + 1,
    placements: state.placements.filter((item) => item.id !== slotId),
    history: stamp(state, { who: "You", title: "Removed from the flyer", text: data.assets[placement.assetId].title })
  };
}

export function getLatestRequest(state) {
  const entry = state.history.findLast((item) => item.request);
  return entry ? { ...entry.request, source: entry.source } : null;
}

export function checkEdition(data, { placements, uses }) {
  if (!validUses(data.destinations, uses)) return { ok: false, reason: "Choose distinct publishing destinations." };
  if (!Array.isArray(placements) || placements.length > data.slots.length) {
    return { ok: false, reason: "Supply up to three placements." };
  }
  const checks = [];
  for (const input of placements) {
    if (!input || typeof input.assetId !== "string" || !Object.hasOwn(data.assets, input.assetId)) {
      return { ok: false, reason: "Choose a known asset ID for each placement." };
    }
    const { assetId, offerId } = input;
    const asset = data.assets[assetId];
    const offer = Object.hasOwn(data.offers, offerId) ? data.offers[offerId] : null;
    if (offerId !== undefined && offer?.assetId !== assetId) {
      return { ok: false, reason: "The supplied offer does not apply to this asset." };
    }
    const { decision, condition } = evaluateLicense(data, offer?.license ?? asset.license, uses);
    checks.push({ assetId, decision, condition });
  }
  return { ok: true, checks };
}

export function makeCredits(data, state) {
  const placements = getPlacementResults(data, state);
  const included = placements.filter(({ check }) => check.decision === "usable");
  const creditLines = included.map(({ asset, credit }) => `${asset.title} — ${credit}`);
  const omitted = placements.length - included.length;
  const destinations = getDestinations(state).map((use) => data.destinations[use]);
  const lines = [
    `Credits — ${data.flyer.title}`,
    `Destinations: ${destinations.join(" + ")}`,
    "",
    ...creditLines
  ];
  if (included.length === 0) lines.push("No usable placements.");
  if (omitted) lines.push("", `Excluded ${omitted} placement${omitted === 1 ? "" : "s"} outside the usable list.`);
  return { text: lines.join("\n") + "\n", included: included.length, omitted, creditLines };
}
