# Proofswap (editorial rights desk)

To open the page, use Node.js 22.15 or later and run this from the repository root. It builds the local copy of the page and the two rights sites, and prints the folder it used.

```sh
node scripts/set_addresses.mjs --local
bundle=$(mktemp -d)/proofswap-sites; node scripts/stage_sites.mjs "$bundle"; printf '%s\n' "$bundle"
node vendor/agentify-website/scripts/serve_site.mjs "$bundle/editor" --port 8080 --open-as 127.0.0.1
```

In a second terminal, serve the rights sites (Studio Kite on port 8081 and Lantern Reach Archive on port 8082) from the folder that was printed.

```sh
node scripts/serve_rights.mjs "<the printed folder>/rights"
```

Open `http://127.0.0.1:8080`. The [repository README](../README.md#run-locally) has the details. The page ships with a flyer for the Harbor Light Photo Week, two rights holders and their published terms. It works without a model key, including when the assistant fails to load.

## How this site uses the Open Agentic Web

- The agent network is `proofswap.network.json`, built from `proofswap.hocon` (the readable network definition) and listed in `agent-manifest.json`. The network name is `proofswap`.
- The runtime in `runtime/` (the browser code that runs the agent network) runs inside the page. `site.js` mounts it in the chat window under **Ask the editorial assistant**.
- **AI model settings** are optional. Without them the page works as in the steps below. With your own key the assistant can ask the networks it calls: Peer Preflight, Studio Kite, Lantern Reach Archive and Lingo Bridge. Each consent card names the network it contacts.
- Other sites can call this desk through `bridge/bridge-actions.js`, which serves the read `check_edition`. `agent-mcp.json` states that no public MCP facade exists for this static bundle.

## Try it by hand

The flyer has three photos: Lighthouse at sunset, Pier at dusk and Harbor map. The steps call Pier at dusk the pier.

1. Start with **Venue handout**. All three placements say **Usable**. Select a photo to see its conditions. **Words used here** at the top of the page explains the terms.
2. Turn on **Also publish on Web**. The pier changes to **Not for this use**. Select it. The **Counteroffer** panel shows the **Current** and **Proposed** crops and Terms v3. **Proposal history** lists the request and result with times. The **Request ledger** names the published terms as the source. Peer Preflight still says Not run yet, because it runs only when you ask the assistant to contact a rights holder or translate credits.
3. Choose **Counter**. Pick the request that begins "Could we keep the photo on the event page through 30 April 2027?" and choose **Get reply**. **Proposal history** adds a revised offer, Terms v4, and the flyer keeps the original pier. Counter again with "Could we also post the crop on Social?". The v4 offer stays.
4. Choose **Accept**. The pier takes the new crop and says **Usable**. The **Counteroffer** panel is now empty, the pier's conditions say **Accepted and applied in this page.**, and the status line reads `Applied the replacement (v4). Recorded on this page.` **Export credits** saves `flyer-credits.txt` with the credits of the usable photos for the chosen destinations.
5. Reload the page, which restores the original flyer, and repeat step 2 from the start: turn on **Also publish on Web** and select the pier. Choose **Accept** without countering and export the credits. The exported file now has the line `Pier at dusk — web crop 1600 px — Photo: Studio Kite`. Step 4 exported `Photo: Studio Kite / Harbor Collection` for the same photo, because the counteroffer's Terms v4 asks for the longer credit and the original offer, Terms v3, does not. Reload again, repeat step 2 and choose **Remove**. The dialog titled Remove this placement? asks you to confirm. Choose **Keep placement** and check that the flyer stays the same. Choose **Remove** again, then **Remove placement**. The pier and its credit leave the flyer.
6. Try **Web** and **Social** in the destination row. On Social select the map to see the archive alternative. At 390 pixels wide, check that the terms and controls are reachable without horizontal scrolling.

## Assistant changes

With a model key, ask the assistant to change the destination, record a counter from the published terms, or accept a replacement. A line beside the affected controls or in the rights panel shows the current and proposed values. Choose **Stop** within about 2.5 seconds to keep the current page. The change applies automatically if the edition is still current. The same line then shows **Changed by the assistant** and **Undo**. Undo restores the previous flyer, offers, credits and history. A later page edit or live request record replaces or clears Undo. The page's own controls apply changes directly.

Removal still asks for confirmation. A live rights request asks for review before network consent. Credit translations and live rights requests ask for consent before contacting Peer Preflight and again before contacting the target.

## Run the tests

Run these commands from the repository root.

```sh
node --test 'site/tests/*.test.mjs' 'rights/*/tests/*.test.mjs'
node scripts/set_addresses.mjs --check
```

## Assistant controls without a key

This part checks the assistant's forms, confirmation dialogs and action receipt without a model call. Open the locally served desk with no saved model setup. The assistant mounts while it waits for a provider key. Open your browser's developer tools (usually F12, or Cmd+Option+I on a Mac), choose the Console tab, and paste the following on the desk page.

```js
const { renderPresentation } = await import("./runtime/ui.js");
renderPresentation(document.querySelector("#ns-msgs"), {
  version: 1,
  components: [
    {
      kind: "form",
      title: "Style check",
      schema: {
        properties: {
          caption: { type: "string" },
          crop: { enum: ["Current", "Proposed"] },
          destination: { enum: ["Venue handout", "Web"], "x-ui": { widget: "radio" } },
          withCredit: { type: "boolean" }
        }
      }
    },
    {
      kind: "choice",
      title: "Choice check",
      options: [{ title: "Web crop", subtitle: "Replacement image", meta: "Published terms" }]
    }
  ]
}, null);

const { App } = await import("./app.js");
const { engine } = window.__nsweb;
const origin = location.origin;
const { version } = App.page.inspectAsset({ slotId: "pier" });
void engine.onActionConfirm([{
  action: "remove_placement",
  description: "",
  origin,
  effect: "irreversible",
  arguments: { slotId: "pier", expectedVersion: version }
}]).then(console.log);
```

The first block should leave a "Style check" form and a "Choice check" choice in the chat, and a "Remove this placement?" dialog should open. Check that the form controls, choice, settings and dialog are readable at 390 pixels. Check the dialog details and that focus starts on the title. **Keep placement** and Escape print `false`. **Remove placement** prints `true`. The console block only shows the dialog's answer and does not call the page action, so the flyer stays as it was.

To see a stale version refused, run the next block. It reads the version, then turns on **Also publish on Web**, which changes the version. The dialog does not open, and the console prints the desk's reason, The edition changed. Read it again before making a change.

```js
const { App } = await import("./app.js");
const { version } = App.page.inspectAsset({ slotId: "pier" });
document.querySelector("#also-web").click();
await window.__nsweb.engine.onActionConfirm([{
  action: "remove_placement", description: "", origin: location.origin,
  effect: "irreversible", arguments: { slotId: "pier", expectedVersion: version }
}]).catch((error) => console.log(error.message));
```

Paste the next block to show the consent card for a request to Studio Kite. It passes if a card appears in the chat that names Studio Kite, its host and the request text, and the console prints the answer you pick. It sends nothing.

```js
const { sites } = await (await fetch("./data/addresses.public.json")).json();
void window.__nsweb.engine.onConsent({
  kind: "network",
  peerLabel: sites.studio.brand,
  peerOrigin: new URL(sites.studio.base).host,
  requestText: '{"action":"use_options","assetId":"pier-at-dusk","uses":["web"]}',
  est: { totalTokens: 200, costText: null }
}).then(console.log);
```

Check the label, host and displayed arguments on the card. Try **Decline**, **Allow** and **Always allow** separately and check that focus returns to the chat when the card goes away. Reload afterward.

Paste the last block to run the page's read-only action `inspect_asset` the way the assistant does. It passes if the console prints a receipt whose status is `succeeded`, and the flyer does not change.

```js
const { engine } = window.__nsweb;
const scope = { base: engine.top.base, network: engine.top.network.name };
const entry = engine.actions.catalog(scope).find(({ name, effect }) => name === "inspect_asset" && effect === "read");
const args = { slotId: "pier" };
const plan = engine.actions.prepare({ kind: "action", action: entry.ref, arguments: args });
console.log(await engine.actions.execute(plan, Boolean, "console-check"));
```

Check the selected asset, version, controlling condition, credit, pending offer, and public links in the receipt. The page should stay the same.

## Files

- `index.html`, `app.css`, `app.js` and `artwork.svg` render the editorial page.
- `edition.mjs` applies the public terms and records changes in the current tab.
- `data/edition.json` holds the flyer and artwork metadata. The public rights snapshot and active address data are generated.
- `site-actions.js` wraps the page methods. `site.js` mounts the assistant and provides the confirmation dialogs. `assistant.css` uses the Press Proof colors.
- `peer-exchange.mjs` checks the target with Peer Preflight before rights and credit translation requests. A translation may read only Lingo Bridge's own network. It cannot follow that network to another network, MCP server, link, coded tool or page action.
- `bridge/bridge-actions.js` exposes the public edition check. The outer bridge and discovery files are built by the challenge organizer's build script.
- `tests/` exercises the page, rules and compatible runtime paths under Node.
