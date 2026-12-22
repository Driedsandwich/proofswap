import {
  assembleEdition,
  acceptOffer,
  counterOffer,
  createState,
  getDestinations,
  getLatestRequest,
  getPendingOffer,
  getPreflight,
  getPlacementResults,
  makeCredits,
  recordLiveFailure,
  recordLiveResult,
  recordPreflight,
  recordTranslationOutcome,
  recordTranslationSent,
  removePlacement,
  updatePublishing
} from "./edition.mjs";
import edition from "./data/edition.json" with { type: "json" };
import catalogs from "./data/rights.json" with { type: "json" };
import addresses from "./data/addresses.public.json" with { type: "json" };
import { publicCounter, useOptions } from "./public-terms.mjs";

const data = assembleEdition(edition, catalogs);
const WRITE_PREVIEW_MS = 2500;
let state = createState(data);
let selectedId = edition.slots[1].id;
let counterOpen = false;
let liveExchange;
let undo;
const refuse = (reason) => ({ ok: false, reason });

function checkVersion(expectedVersion) {
  return expectedVersion === state.version ? null : refuse("The edition changed. Read it again before making a change.");
}

function checkOffer({ slotId, offerId, expectedVersion }) {
  const mismatch = checkVersion(expectedVersion);
  if (mismatch) return mismatch;
  const offer = getPendingOffer(data, state, slotId);
  return offer && offer.id === offerId ? { ok: true, offer } : refuse("There is no matching pending offer for this placement.");
}

export const App = {
  configure(options) {
    liveExchange = options.liveExchange;
  },

  page: {
    inspectAsset({ slotId } = {}) {
      const placements = getPlacementResults(data, state);
      const placement = placements.find(({ id }) => id === (slotId ?? selectedId));
      if (slotId !== undefined && !placement) return refuse("Choose an asset still placed on the flyer.");
      return structuredClone({
        ok: true, version: state.version, uses: getDestinations(state), alsoWeb: state.alsoWeb,
        placements: placements.map(({ id, assetId, asset, check, credit }) =>
          ({ id, assetId, title: asset.title, holder: asset.origin, check, credit })),
        selected: placement ? {
          ...placement, preflight: getPreflight(state, placement.id),
          offer: getPendingOffer(data, state, placement.id),
          counters: data.catalogs[placement.asset.holder].counters.map(({ id, message }) => ({ id, message })),
          rightsPage: addresses.sites[placement.asset.holder].base
        } : null,
        peerPages: Object.values(addresses.sites).map(({ brand, base }) => ({ brand, url: base })),
        history: state.history.slice(-20)
      });
    },

    setDestination({ destination, alsoWeb: combined = false }, who = "You", preview) {
      if (typeof destination !== "string" || !Object.hasOwn(data.destinations, destination)) {
        return refuse("Choose Venue handout, Web, or Social.");
      }
      if (typeof combined !== "boolean" || combined && destination !== "venue") {
        return refuse("Use Also publish on Web with Venue handout.");
      }
      return writeChange(who, destinationChange, pageStatus, preview, () =>
        `Publishing destinations will change from ${publishingLabels(state)} to ${publishingLabels({ destination, alsoWeb: combined })}.`, () => {
        const previous = state;
        state = updatePublishing(data, state, destination, combined, who);
        const offered = state.placements.find(({ id }) => getPendingOffer(data, state, id)
          && !getPendingOffer(data, previous, id));
        if (offered) selectedId = offered.id;
        renderChange();
        if (offered) {
          const link = element("a", "", "View the counteroffer");
          link.href = "#offer";
          pageStatus.append(" ", link);
        }
        return this.inspectAsset();
      });
    },

    acceptOffer(args, who = "You", preview) {
      const check = checkOffer(args);
      if (!check.ok) return check;
      const { slotId } = args;
      return writeChange(who, rightsChange, panelStatus, preview, () => {
        const current = getPlacementResults(data, state).find(({ id }) => id === slotId);
        return `Flyer preview will replace ${current.asset.title} (terms ${current.check.version}) with ${offerLabel(check.offer)}.`;
      }, () => {
        selectedId = slotId;
        state = acceptOffer(data, state, slotId, who);
        renderChange(`Applied the replacement (${check.offer.license.version}). Recorded on this page.`);
        return { ok: true, version: state.version, placement: this.inspectAsset().selected };
      });
    },

    counterOffer(args, who = "You", preview) {
      const check = checkOffer(args);
      if (!check.ok) return check;
      const { slotId, counterId } = args;
      const next = counterOffer(data, state, slotId, counterId, who);
      if (next === state) return refuse("Choose one of the published counterproposals.");
      return writeChange(who, rightsChange, panelStatus, preview, () => {
        const current = getPlacementResults(data, state).find(({ id }) => id === slotId);
        const proposed = getPendingOffer(data, next, slotId);
        const message = next.history.at(-2).text;
        const offerChange = proposed?.id === check.offer.id
          ? `keep the pending offer, ${offerLabel(check.offer)}`
          : `change the pending offer from ${offerLabel(check.offer)} to ${proposed ? offerLabel(proposed) : "no offer"}`;
        return `Rights panel for ${current.asset.title} will ${offerChange} and record “${message}” in Proposal history.`;
      }, () => {
        selectedId = slotId;
        // Live request records can change without changing the edition version.
        state = who === "Assistant" ? counterOffer(data, state, slotId, counterId, who) : next;
        renderChange(state.history.at(-1).text);
        return { ok: true, version: state.version, offer: this.inspectAsset().selected.offer,
          outcome: structuredClone(state.history.at(-1)) };
      });
    },

    async askRightsHolder({ slotId, counterId, expectedVersion }, signal) {
      const mismatch = checkVersion(expectedVersion);
      if (mismatch) return mismatch;
      const placement = state.placements.find(({ id }) => id === slotId);
      if (!placement) return refuse("Choose an asset still placed on the flyer.");
      const holder = data.assets[placement.assetId].holder;
      const catalog = data.catalogs[holder];
      const args = { assetId: placement.assetId, uses: getDestinations(state) };
      if (counterId !== undefined) {
        const offer = getPendingOffer(data, state, slotId);
        if (!offer || !catalog.counters.some(({ id }) => id === counterId)) {
          return refuse("Choose a published counterproposal for a pending offer.");
        }
        Object.assign(args, { offerId: offer.id, counterId });
      }
      if (!liveExchange) return refuse("Live rights requests need the mounted assistant and a provider key.");
      let checkedThisRequest = false;
      let sent = false;
      const action = counterId ? "propose" : "use_options";
      const result = await liveExchange({
        holder, args, action, signal, isCurrent: () => state.version === expectedVersion,
        sent() { sent = true; },
        report(check) {
          if (state.version !== expectedVersion) return false;
          checkedThisRequest = true;
          clearUndo();
          state = recordPreflight(state, slotId, catalog.holder, check);
          renderLedger();
          return true;
        }
      });
      if (signal?.aborted || state.version !== expectedVersion) return refuse("The request expired or the edition changed.");
      const preflight = checkedThisRequest ? getPreflight(state, slotId) : null;
      const expected = counterId ? publicCounter(catalog, args) : useOptions(catalog, args);
      const failure = !result.ok ? result : JSON.stringify(result) !== JSON.stringify(expected)
        ? refuse("The network terms differ from the desk's published catalog. Reload with matching terms before applying an offer.")
        : null;
      if (failure) {
        if (preflight) {
          clearUndo();
          state = recordLiveFailure(state, placement, failure.reason, counterId, sent);
          renderHistory();
          renderLedger();
          panelStatus.textContent = failure.reason;
        }
        return { ...failure, preflight };
      }
      state = recordLiveResult(data, state, placement, result, counterId);
      selectedId = slotId;
      renderChange(state.history.at(-1).text);
      return { ok: true, version: state.version, preflight: getPreflight(state, slotId), terms: result };
    },

    checkRemoval({ slotId, expectedVersion }) {
      const mismatch = checkVersion(expectedVersion);
      if (mismatch) return mismatch;
      const placement = getPlacementResults(data, state).find(({ id }) => id === slotId);
      if (!placement) return refuse("Choose an asset still placed on the flyer.");
      return { ok: true, slotId, title: placement.asset.title,
        destinations: getDestinations(state).map((use) => data.destinations[use]).join(" + "),
        credit: placement.credit };
    },

    removePlacement(args) {
      const check = this.checkRemoval(args);
      if (!check.ok) return check;
      state = removePlacement(data, state, args.slotId);
      if (selectedId === args.slotId) selectedId = state.placements[0]?.id;
      renderChange(`Removed ${check.title} from this page's flyer.`);
      return { ok: true, version: state.version, removed: check.slotId, title: check.title };
    },

    exportCredits() {
      const { text, included, omitted } = makeCredits(data, state);
      return { ok: true, text, included, omitted };
    },

    async translateCredits({ language }, signal) {
      if (typeof language !== "string" || language.length > 64
          || !/^\p{L}[\p{L}\p{M} .()'’-]*$/u.test(language.trim())) {
        return refuse("Choose a language by name.");
      }
      if (!liveExchange) return refuse("Credit translation needs the mounted assistant and a provider key.");
      const { creditLines } = makeCredits(data, state);
      if (!creditLines.length) return refuse("There are no usable credits for these destinations.");
      const version = state.version;
      const isCurrent = () => state.version === version;
      const asked = { language: language.trim(), lines: creditLines.length };
      let sent = false;
      const result = await liveExchange({
        language: asked.language, text: creditLines.join("\n"), signal, isCurrent,
        sent() {
          if (!isCurrent()) return;
          sent = true;
          clearUndo();
          state = recordTranslationSent(state, asked);
          renderHistory();
          renderLedger();
        },
        report(check) {
          if (!isCurrent()) return false;
          clearUndo();
          state = recordPreflight(state, null, addresses.lingo.brand, check);
          renderLedger();
          return true;
        }
      });
      const expired = signal?.aborted || !isCurrent();
      if (sent) {
        clearUndo();
        state = recordTranslationOutcome(state, asked, expired ? refuse("The request expired or the edition changed.") : result);
        renderHistory();
        renderLedger();
      }
      if (expired) return refuse("The request expired or the edition changed.");
      if (!result.ok) return result;
      creditTranslation.replaceChildren(
        element("strong", "", `Translation by ${addresses.lingo.brand} · Unverified translation`),
        element("span", "translated-credits", result.translation)
      );
      creditTranslation.hidden = false;
      return { ok: true };
    }
  }
};

const decisions = {
  usable: { label: "Usable", mark: "✓" },
  blocked: { label: "Not for this use", mark: "×" },
  review: { label: "Needs review", mark: "?" }
};

const destinations = document.querySelector("#destinations");
const alsoWeb = document.querySelector("#also-web");
const webOption = document.querySelector("#web-option");
const exportButton = document.querySelector("#export");
const workspace = document.querySelector("#workspace");
const placementsNode = document.querySelector("#placements");
const selectedNode = document.querySelector("#selected-photo");
const offerNode = document.querySelector("#offer");
const pageStatus = document.querySelector("#page-status");
const panelStatus = document.querySelector("#panel-status");
const historyNode = document.querySelector("#history");
const ledger = document.querySelector("#ledger");
const preflight = document.querySelector("#preflight");
const creditTranslation = document.querySelector("#credit-translation");
const destinationChange = document.querySelector("#destination-change");
const rightsChange = document.querySelector("#rights-change");
const venueLabel = document.querySelector("#venue-label");
const usageCheck = document.querySelector("#usage-check");

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, className, action) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function heading(text, level = "h2") {
  const row = element("div", "section-heading");
  row.append(element(level, "", text));
  return row;
}

function term(list, label, value) {
  list.append(element("dt", "", label), element("dd", "", value));
}

function artwork(asset, decorative = false) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "artwork");
  svg.setAttribute("viewBox", asset.viewBox);
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  if (decorative) {
    svg.setAttribute("aria-hidden", "true");
  } else {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", asset.description);
  }
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `./artwork.svg#${asset.art}`);
  svg.append(use);
  return svg;
}

function decisionBadge(decision) {
  const { label, mark } = decisions[decision];
  const badge = element("span", `decision decision-${decision}`);
  const symbol = element("span", "decision-symbol", mark);
  symbol.setAttribute("aria-hidden", "true");
  badge.append(symbol, element("span", "", label));
  return badge;
}

function renderFlyer(placements) {
  const cards = placements.map((placement) => {
    const { asset, check, id } = placement;
    const card = button("", "placement", () => {
      selectedId = id;
      counterOpen = false;
      render();
      document.getElementById(`placement-${id}`).focus({ preventScroll: true });
      pageStatus.textContent = `Selected ${asset.title}. ${decisions[check.decision].label}.`;
      panelStatus.textContent = "";
    });
    card.id = `placement-${id}`;
    card.setAttribute("aria-pressed", String(id === selectedId));
    card.setAttribute("aria-controls", "selected-photo");
    const picture = element("span", `placement-picture picture-${check.decision}`);
    picture.append(artwork(asset, true), decisionBadge(check.decision));
    const caption = element("span", "placement-caption");
    caption.append(element("strong", "placement-title", asset.title), element("span", "placement-condition", check.condition));
    card.append(picture, caption);
    return card;
  });

  placementsNode.replaceChildren(...cards);
}

function renderSelected(placement) {
  if (!placement) {
    selectedNode.replaceChildren(heading("Photos"), element("p", "", "The flyer has no photos left. Reload to start again."));
    return;
  }

  const { asset, check, credit, offerId } = placement;
  const title = heading(asset.title);
  title.classList.add("photo-heading");
  title.firstElementChild.id = "selected-heading";
  title.firstElementChild.tabIndex = -1;
  const origin = element("p", "sample-address asset-origin", asset.origin);
  const rights = element("div", "current-rights");
  const condition = element("p", "current-condition", check.condition);
  const metadata = element("dl", "metadata");
  term(metadata, "Destination checked", data.destinations[check.destination]);
  term(metadata, "Terms", check.version);
  term(metadata, "Credit", credit);

  rights.append(decisionBadge(check.decision), condition, metadata);
  if (offerId) rights.append(element("p", "agreement", "Accepted and applied in this page."));

  selectedNode.replaceChildren(title, origin, rights);
}

function thumbnail(asset, label, kind) {
  const figure = element("figure", `comparison-${kind}`);
  figure.append(artwork(asset), element("figcaption", "", label));
  return figure;
}

function offerArgs(slotId) {
  return { slotId, offerId: getPendingOffer(data, state, slotId)?.id, expectedVersion: state.version };
}

function applyOffer(slotId) {
  const result = App.page.acceptOffer(offerArgs(slotId));
  if (result.ok) document.querySelector("#selected-heading")?.focus();
}

async function removePhoto(placement) {
  const args = { slotId: placement.id, expectedVersion: state.version };
  const { AssistantMount } = await import("./site.js");
  if (await AssistantMount.review([{
    action: "remove_placement", origin: new URL(document.URL).origin,
    effect: "irreversible", arguments: args
  }])) {
    const result = App.page.removePlacement(args);
    if (result.ok) document.querySelector("#selected-heading")?.focus();
    else panelStatus.textContent = result.reason;
  }
}

function counterForm(placement) {
  const form = element("form", "counter-form");
  form.id = "counter-form";
  const choices = element("fieldset", "counter-choices");
  choices.append(element("legend", "", "Choose a counterproposal"));
  for (const choice of data.catalogs[placement.asset.holder].counters) {
    const label = element("label");
    const radio = element("input");
    radio.type = "radio";
    radio.name = "counter-choice";
    radio.value = choice.id;
    radio.required = true;
    label.append(radio, element("span", "", choice.message));
    choices.append(label);
  }

  const submit = element("button", "button button-outline", "Get reply");
  submit.type = "submit";
  form.append(choices, submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const selected = new FormData(form).get("counter-choice");
    const result = App.page.counterOffer({ ...offerArgs(placement.id), counterId: selected });
    if (result.ok) document.querySelector("#counter")?.focus();
    else panelStatus.textContent = result.reason;
  });

  return form;
}

function renderOffer(placement) {
  const offer = placement && getPendingOffer(data, state, placement.id);
  offerNode.replaceChildren();
  if (!offer) {
    if (placement && placement.check.decision !== "usable") {
      const section = element("section", "panel-section offer");
      section.append(
        element("p", "", "This photo has no replacement for the selected destination."),
        button("Remove", "button button-remove", () => removePhoto(placement))
      );
      offerNode.append(section);
    }
    return;
  }

  const section = element("section", "panel-section offer");
  const comparison = element("div", "comparison");
  comparison.append(thumbnail(placement.asset, "Current", "current"), thumbnail(offer.asset, "Proposed", "proposed"));
  const terms = element("div", "offer-terms");
  terms.append(
    element("h3", "", offer.asset.title),
    element("p", "", offer.credit),
    element("p", "", offer.check.condition),
    element("p", "terms-version", `Terms ${offer.license.version}`)
  );

  const actions = element("div", "offer-actions");
  const accept = button("Accept", "button button-primary", () => applyOffer(placement.id));
  accept.setAttribute("aria-describedby", "accept-note");
  const counter = button("Counter", "button button-outline", () => {
    counterOpen = !counterOpen;
    renderOffer(placement);
    panelStatus.textContent = counterOpen ? "Choose a counterproposal to get a reply." : "Closed the counterproposal choices.";
    document.querySelector(counterOpen ? "#counter-form input" : "#counter").focus();
  });
  counter.id = "counter";
  counter.setAttribute("aria-expanded", String(counterOpen));
  if (counterOpen) counter.setAttribute("aria-controls", "counter-form");
  actions.append(accept);
  if (data.catalogs[placement.asset.holder].counters.length) actions.append(counter);
  actions.append(button("Remove", "button button-remove", () => removePhoto(placement)));

  const note = element("p", "terms-note", "Only recorded on this page. No payment or contract.");
  note.id = "accept-note";
  const source = element("p", "terms-note", state.lastPreflight?.verdict
    ? "Terms: the rights holder’s published catalog."
    : "Terms: published catalog. Live check not run.");
  section.append(heading("Counteroffer"), comparison, terms, actions, note, source);
  if (counterOpen) section.append(counterForm(placement));
  offerNode.append(section);
}

function renderHistory() {
  if (!state.history.length) {
    historyNode.replaceChildren(element("p", "quiet", "The exchange starts when you add Web or Social."));
    return;
  }
  const timeline = element("ol", "timeline");
  timeline.setAttribute("role", "list");
  for (const entry of state.history) {
    const item = element("li", "");
    const time = element("time", "history-time", new Date(entry.time).toLocaleTimeString("en", {
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    }));
    time.dateTime = entry.time;
    item.append(
      time,
      element("p", "history-who", entry.who),
      element("p", "history-title", entry.title),
      element("p", "history-text", entry.text)
    );
    timeline.append(item);
  }
  historyNode.replaceChildren(timeline);
}

function renderLedger() {
  const request = getLatestRequest(state);
  ledger.replaceChildren();
  const { holder, verdict, url, fingerprint } = state.lastPreflight ?? {};
  if (verdict) {
    preflight.replaceChildren(element("strong", `preflight-${verdict.toLowerCase()}`, verdict));
    preflight.append(document.createTextNode(` · ${holder}`), element("span", "preflight-detail", url));
    if (fingerprint) preflight.append(element("span", "preflight-detail", `Fingerprint ${fingerprint}…`));
    if (verdict === "Block" || verdict === "Unavailable") {
      preflight.append(element("span", "preflight-detail", "Target network skipped."));
    }
  } else {
    preflight.textContent = "Not run yet. Runs only when you ask the assistant to contact a rights holder or translate a credit.";
  }
  if (request?.type === "translation") {
    ledger.append(element("dt", "", "Latest request"),
      element("dd", "", `Translate ${request.lines} credit ${request.lines === 1 ? "line" : "lines"} into ${request.language}.`));
    term(ledger, "Source", "Credit translation");
    term(ledger, "Result", request.failure ? `Did not complete. ${request.failure}` : "Sent to your model provider, which runs Lingo Bridge's steps.");
  } else if (request) {
    const labels = request.uses.map((use) => `${data.destinations[use]} (${use})`).join(", ");
    const fields = element("dd");
    fields.append(`Use tags: ${labels}. Photo ID: `, element("span", "ledger-id", request.assetId), ".");
    ledger.append(element("dt", "", "Latest request"), fields);
    term(ledger, "Source", request.source === "Published terms"
      ? "Published terms · nothing sent."
      : request.source);
  } else if (state.lastPreflight) {
    term(ledger, "If you ask the assistant", "Peer Preflight received the target network’s address and a random request ID. Nothing has gone to a rights holder or Lingo Bridge.");
  } else {
    term(ledger, "If you ask the assistant", "Once approved, a rights holder gets the request type, photo ID, uses and any offer and counter IDs. Nothing sent yet.");
  }
}

function render() {
  const placements = getPlacementResults(data, state);
  const placement = placements.find(({ id }) => id === selectedId);
  for (const input of destinations.querySelectorAll("input")) input.checked = input.value === state.destination;
  alsoWeb.checked = state.alsoWeb;
  const combined = state.alsoWeb && state.destination === "venue";
  venueLabel.textContent = combined ? "Venue handout + Web" : "Venue handout";
  webOption.hidden = state.destination !== "venue";
  renderFlyer(placements);
  renderSelected(placement);
  renderOffer(placement);
  renderHistory();
  renderLedger();
}

function publishingLabels(editionState) {
  return getDestinations(editionState).map((use) => data.destinations[use]).join(" + ");
}

function offerLabel(offer) {
  return `${offer.asset.title} (terms ${offer.license.version})`;
}

function publishingSummary() {
  const placements = getPlacementResults(data, state);
  const usable = placements.filter(({ check }) => check.decision === "usable").length;
  return `${publishingLabels(state)} · ${usable} of ${placements.length} placements usable.`;
}

function renderChange(message = "") {
  clearUndo();
  counterOpen = false;
  creditTranslation.hidden = true;
  creditTranslation.replaceChildren();
  render();
  pageStatus.textContent = publishingSummary();
  panelStatus.textContent = message;
}

function writeChange(who, marker, status, preview, describe, apply) {
  if (who !== "Assistant") return apply();
  return previewWrite(marker, status, preview, describe(), apply);
}

function waitForWritePreview(signal) {
  return new Promise((resolve) => {
    let timer;
    // Let a frame paint before starting the time the preview stays on screen.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => { timer = setTimeout(finish, WRITE_PREVIEW_MS); });
    });
    function finish() {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish, { once: true });
  });
}

async function previewWrite(marker, status, { signal, waitForPreview = waitForWritePreview } = {}, text, apply) {
  if (signal?.aborted) return refuse("The action expired.");
  const version = state.version;
  const stopped = new AbortController();
  const waiting = signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal;
  const line = element("div");
  line.append(`${text} `, button("Stop", "button button-outline", () => stopped.abort()));
  marker.append(line);
  try {
    line.scrollIntoView({ block: "nearest", behavior: "instant" });
    await waitForPreview(waiting);
    if (stopped.signal.aborted) return refuse("The visitor stopped the change.");
    if (signal?.aborted) return refuse("The action expired.");
    const mismatch = checkVersion(version);
    if (mismatch) return mismatch;
    const change = captureChange();
    const result = apply();
    showUndo(change, marker, line, status);
    return result;
  } finally {
    if (undo?.line !== line) marker.removeChild(line);
  }
}

function captureChange() {
  const content = [pageStatus, panelStatus, offerNode, creditTranslation].map((node) => ({
    node, children: [...node.childNodes], hidden: node.hidden
  }));
  return { state, selectedId, counterOpen, content };
}

function clearUndo() {
  if (undo) undo.marker.removeChild(undo.line);
  undo = null;
}

function showUndo(change, marker, line, status) {
  const current = { marker, line };
  undo = current;
  line.replaceChildren("Changed by the assistant. ", button("Undo", "button button-outline", () => {
    if (undo !== current) return;
    clearUndo();
    // Keep the version moving forward so earlier tool calls cannot become current again.
    state = { ...change.state, version: state.version + 1 };
    selectedId = change.selectedId;
    counterOpen = change.counterOpen;
    render();
    for (const { node, children, hidden } of change.content) {
      node.replaceChildren(...children);
      node.hidden = hidden;
    }
    status.focus();
  }));
}

function downloadCredits() {
  const credits = App.page.exportCredits();
  const url = URL.createObjectURL(new Blob([credits.text], { type: "text/plain;charset=utf-8" }));
  const link = element("a");
  link.href = url;
  link.download = "flyer-credits.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  const omitted = credits.omitted ? ` · ${credits.omitted} excluded` : "";
  pageStatus.textContent = `Downloaded credits · ${credits.included} included${omitted}.`;
}

document.querySelector("#glossary-link").addEventListener("click", () => {
  document.querySelector("#words").open = true;
});

export function startPage() {
  document.title = addresses.sites.editor.brand;
  document.querySelector("#site-name").textContent = addresses.sites.editor.brand;
  document.querySelector("#preflight-name").textContent = addresses.preflight.brand;
  usageCheck.replaceChildren(element("strong", "", "Usage check"), " · Other sites can read these terms.");
  usageCheck.hidden = false;

  const flyerTitle = document.querySelector("#flyer-title");
  const lines = data.flyer.titleLines.map((line) => element("span", "", line));
  flyerTitle.append(lines[0], document.createTextNode(" "), lines[1]);
  document.querySelector("#flyer-dates").textContent = data.flyer.dates;
  document.querySelector("#flyer-venue").textContent = data.flyer.venue;

  destinations.addEventListener("change", (event) => {
    const destination = event.target.value;
    const result = App.page.setDestination({ destination, alsoWeb: destination === "venue" && state.alsoWeb });
    if (!result.ok) panelStatus.textContent = result.reason;
  });
  alsoWeb.addEventListener("change", () => App.page.setDestination({ destination: "venue", alsoWeb: alsoWeb.checked }));
  exportButton.addEventListener("click", downloadCredits);
  renderChange();
  workspace.hidden = false;
  destinations.disabled = false;
  alsoWeb.disabled = false;
  exportButton.disabled = false;
}

if (typeof window !== "undefined") startPage();
