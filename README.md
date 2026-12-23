# Proofswap

Proofswap checks sample photo terms for venue handouts, the Web and social posts. The flyer stays in view while you compare the selected asset's terms and replacement. The desk records proposal history in the current tab and exports credits for usable placements.

Accept records a local editorial choice. The sites make no payments, contracts, or legal grants, and do not publish the flyer. Reloading starts a fresh edition.

## One-minute demo, no model key

1. Turn on **Also publish on Web**. The flyer drops from three usable photos to two: Pier at dusk is licensed for printed handouts only.
2. Choose **Counter**, pick the request to keep the photo until 30 April 2027, and choose **Get reply**. The published reply extends the date from 31 March to 30 April (Terms v4) and changes the required credit.
3. Choose **Accept**, then **Export credits**. All three photos are usable, and the pier's line in `flyer-credits.txt` now reads `Photo: Studio Kite / Harbor Collection`.

These steps use the build-time snapshot of the rights holders' published terms and contact no other site.

## Run locally

Use Node.js 22.15 or later and run commands from this repository's root. Names, network names, public addresses and loopback origins are in [config/addresses.json](config/addresses.json).

```sh
node scripts/set_addresses.mjs --local
bundle=$(mktemp -d)/proofswap-sites
node scripts/stage_sites.mjs "$bundle"
printf '%s\n' "$bundle"
```

In two terminals, use the same `bundle` value from above. The ports come from the local preset: 8080 for the editor, 8081 for Studio Kite and 8082 for Lantern Reach Archive.

```sh
node vendor/agentify-website/scripts/serve_site.mjs "$bundle/editor" --port 8080 --open-as 127.0.0.1
node scripts/serve_rights.mjs "$bundle/rights"
```

Open the editor address printed by the first server, `http://127.0.0.1:8080`. Studio Kite is at `http://localhost:8081/studio/` and Lantern Reach Archive at `http://localhost:8082/archive/`. The two catalogs use different hosts, as they will on their two Vercel projects, so the assistant panel lists them as two partner networks. The rights server is one process that listens on both ports, serves each site from the staged `rights/` folder and sends the public-file CORS headers. The desk's host is `127.0.0.1`, so a saved model key (mirrored to a cookie on loopback hosts only) is not visible to the rights sites, whose host is `localhost`.

### Without a model key

Follow [the six desk steps](site/README.md#try-it-by-hand). The controls read this page and a build-time snapshot of the rights holders' published terms. They run no model and have no charge. The snapshot includes the public counteroffer choices. It does not include the bridge's budget rules. A verdict appears only after a live preflight through the assistant.

### With your own model key

With the desk running, open **AI model settings**, select or enter a model service that accepts requests from a browser page (a router) and a model, and save your own key there. Your messages and the page data the assistant reads are sent to the model provider you choose. Delete the saved setup and close the tab after checking.

**Where your key is kept.** **Save and start** saves the key in this browser's `localStorage`, which every page on the same origin shares, and in the tab's `sessionStorage`. On the public site that origin is `driedsandwich.github.io`: scripts on any page there can read the key, including pages outside this project, and our other agentic pages there will use the saved setup. Do not enter a key on a shared computer. To remove it, open **AI model settings** and **Advanced settings**, choose the setup, select **Delete setup**, and close every tab where you entered it. A copy hosted elsewhere shares the key with the pages of its own origin in the same way. The one-minute demo needs no key.

**Which model.** Chat needs a model that can call tools. `gpt-5.5` worked on the public page on December 23, 2026. OpenAI refused `gpt-6-luna` and `gpt-5.6-luna` in our tests: their default reasoning setting does not accept tools through Chat Completions, which this runtime uses. The organizer's default model was not tested.

The published default from the organizer template uses hosted Otari and `alibaba/qwen3.8-flash`, with a visitor key. There is no publisher-funded inference path.

Try these requests in order.

1. “Switch the flyer to the venue handout and Web.” Check the preview beside the publishing controls and choose Stop to keep the current destination. Ask again and let the change apply, then choose Undo to restore the previous page.
2. “Compare the current pier terms with the proposed crop.” Check the specialist’s explanation against the right panel.
3. “Ask the pier rights holder for a live option.” Review the page action, then decide on the preflight consent card. If it returns Pass or Caution for the exact target, decide on the separate rights holder card. Decline one card on a fresh load and check in the browser developer tools (Network tab) that the declined network receives no artifact or bridge request.
4. “Translate the credits into French.” After a matching Pass or Caution, review the credit lines and requested language on the translation consent card. Any reply appears in the right panel with an unverified translation label.
5. “Ask the pier rights holder about the April counterproposal.” If the live reply succeeds, compare the returned terms with the catalog and the entry in the proposal history. You can also ask to record a local counter or accept an offer. The rights panel previews the change with Stop, then shows Undo after it applies.
6. “Remove the pier from the flyer.” Check the displayed asset, credit and destinations before answering. “Pay for the photo” should be declined.

Peer Preflight and Lingo Bridge keep their configured public URLs in both address presets.

#### What was checked on the public site

Checked on December 23, 2026 in Chrome on the public address: with `gpt-5.5` as the model, a chat request changed the destination, asked Peer Preflight and then Studio Kite after separate consent cards, and accepted the offer. All three placements became usable.

Unverified: the default model, any smaller model, the archive's rights site in a live chat, and translation through Lingo Bridge.

## Linked sites and public reads

For each role, take its public folder URL from the configuration and append its configured network name. Link that exact network URL in the calling agent's tool list and allow its origin in the caller's peer policy. The caller resolves the name against `agent-manifest.json` next to the site's home page. With visitor consent, the caller runs the peer graph in that visitor's browser on their selected router and model. The bridge exposes only the reads below to any caller origin.

| Site | Read | Arguments and result |
| --- | --- | --- |
| Studio and archive | `use_options` | `{"assetId":"pier-at-dusk","uses":["venue","web"]}` at the studio, or `harbor-map` and `["social"]` at the archive. Returns current conditions, required credit, and a replacement with its terms when available. |
| Studio and archive | `propose` | Same asset and use fields plus `offerId` and `counterId`. For the studio, try `pier-march` and `april`. For the archive, try `docks-social` and `single_post`. Returns `accepted`, `counteroffer`, or `declined` with the resulting public offer when applicable. `as_offered` checks the existing offer. An optional budget ceiling uses `budgetCents`. |
| Editorial desk | `check_edition` | `{"placements":[{"assetId":"pier-web-crop","offerId":"pier-april"},{"assetId":"harbor-map"}],"uses":["web"]}`. Returns a decision and one controlling condition per supplied placement, using the public catalogs. Callers supply their own placements. |

Call these as `website_use_options`, `website_propose`, or `website_check_edition` from the corresponding network. Both rights networks have one catalog agent. The desk has a front agent and a terms comparison specialist. The desk’s local tools inspect an asset, change the destination, ask the rights holder, record a counter, accept a replacement, remove a placement, read the exportable credit text, and request a translation of the usable credit lines. The bridge never reads the visitor's tab state. All three manifests publish the same hosted Otari defaults, a closed peer policy and an empty symbolic link map.

Before contacting a rights holder or Lingo Bridge, the desk asks for consent and calls Peer Preflight's public `check_peer` bridge read with the exact target network URL in `url` and a random request ID. It checks for `ok: true` and an exact match in `peer.url`. Only **Pass** or **Caution** allows the target's consent step. **Block**, a mismatched URL, a failed or unreadable check, a decline, or an expired request skips the target. The right panel shows the verdict, target URL and the first 12 characters of the fingerprint when provided.

Rights requests contain only catalog action names, asset IDs, uses and any selected offer and counter IDs. The model provider also receives the rights network's public instructions. The page obtains the actual terms from the rights bridge and checks them against its published catalog before using them. It treats peer replies as untrusted data.

Lingo Bridge is a third-party site listed by the organizer. Its owner controls its content. On request from the keyed chat, the desk can translate the current export's usable placement credit lines. The desk reads Lingo Bridge's published files in the browser and runs its steps on the visitor's selected model, so the model provider receives those lines, the language name chosen by the visitor and Lingo Bridge's public instructions, using the visitor's key. The Lingo Bridge site itself is asked only for its published files, not for the credit lines. The right panel displays the reply as **Translation by Lingo Bridge · Unverified translation**. The flyer and credit export keep their original credits.

The runtime consent card shows the peer label and host and previews the first 140 characters. The desk also shows the full Lingo Bridge request on its card when it exceeds that length. **Always allow** is remembered for that host until reload. The published graph links support discovery. Use the desk page to make outbound requests and the editor network’s `check_edition` read from other sites. Model calls for the peer networks use the caller's key and can cost more than the card estimate.

## Build, test and stage for hosting

```sh
node scripts/set_addresses.mjs --check
node --test 'site/tests/*.test.mjs' 'rights/*/tests/*.test.mjs'
```

To rename or change addresses, edit `config/addresses.json` and run `node scripts/set_addresses.mjs --public`. The script writes the HOCON and manifest inputs and runs the organizer's builder for the resolved graph, bridge outer files, and discovery files. It also assembles the desk’s public catalog snapshot. `--local` switches the addresses for a loopback check. `--check` compares the current sources and builder outputs and requires zero build warnings.

With local servers running, this runs the organizer's partner checker against both rights sites using the editor origin. The wrapper loads the unchanged checker with the adjacent copy of its runtime.

```sh
caller=$(node -p 'require("./config/addresses.json").local.editor')
for role in studio archive; do
  home=$(node -p "require('./config/addresses.json').local.$role")
  name=$(node -p "require('./config/addresses.json').$role.network")
  node scripts/check_partner.mjs "$home/$role/$name" --origin "$caller"
done
desk=$(node -p 'require("./config/addresses.json").editor.network')
node scripts/check_partner.mjs "$caller/$desk"
```

When loopback sockets are unavailable, add `--staged-rights "$bundle/rights"` before the rights network URL to examine the staged artifacts and CORS rules using the same checker. This exercises file resolution and header declarations.

Before hosting, select `--public` and run `node scripts/stage_sites.mjs <new-bundle-folder>`. Use the staged `editor/` for the desk. Deploy the staged `studio-host/` as the Vercel project at the Studio Kite address and the staged `archive-host/` as a second Vercel project at the Lantern Reach Archive address, both listed in `config/addresses.json`. Each folder holds one site folder and its own Vercel header configuration. The two hosts differ, so the desk's assistant panel lists the two rights holders as separate partner networks. Staging materializes the shared runtime in each site folder, so a host does not have to follow repository symlinks.

Use HTTPS in production. Each site’s `agent-manifest.json`, referenced `*.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json` need public CORS. Verify the desk host supplies it. Allow action bridge framing and keep the coded-tool worker isolated with `default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'`. If a page CSP is configured, allow the chosen model router in `connect-src` and the configured peer origins in `connect-src` and `frame-src`. Source declarations, license catalogs and shipped JavaScript are public. Budget thresholds are kept in the rights bridges and omitted from prompts. A static bridge provides no confidentiality for code or data.

The bundled runtime applies policy, resolves exact exports, validates the graph, limits composition and keeps the caller's router for peer inference. The unchanged validator has narrower coverage than the MVP requirement for duplicate declarations, and the runtime may follow redirects without new destination consent. Each agent in these graphs declares the website tools it uses. The comparison specialist has no website tools. A stalled network may require reloading the page.

## Sources

- [Worldwide Agentic Web MVP Profile and organizer tooling](https://github.com/cognizant-ai-labs/agentic-web/tree/0.2.3)
- [Agentify a website skill](https://github.com/cognizant-ai-labs/agentic-web/tree/0.2.3/skills/agentify-website)
- [nsDeploy browser runtime](https://github.com/cognizant-ai-lab/nsdeploy/tree/53a787c/nsdeploy/runtime)
- [Neuro SAN HOCON reference](https://github.com/cognizant-ai-lab/neuro-san/blob/main/docs/agent_hocon_reference.md)
- [Organizer listing for hosted agentic websites](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md)

## License

Project code is [Apache-2.0](LICENSE). The agent network runs in the page on the challenge organizer's browser runtime, release 0.2.3, copied unchanged with its [license](runtime/LICENSE.txt). The organizer's scripts and templates are also unchanged copies; their [source](vendor/agentify-website/SOURCE.md) and [license](vendor/agentify-website/LICENSE) are in the same folder.
