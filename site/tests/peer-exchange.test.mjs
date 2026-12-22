import assert from "node:assert/strict";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { Engine } from "../runtime/engine.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { connectExchange, exchangeRights } from "../peer-exchange.mjs";
import { registerActions } from "../../rights/studio/bridge/bridge-actions.js";
import addresses from "../data/addresses.public.json" with { type: "json" };
import config from "../proofswap.network.json" with { type: "json" };
import editorManifest from "../agent-manifest.json" with { type: "json" };
import { ScriptedModel } from "./scripted_model.mjs";

const { preflight, lingo } = addresses;
const peer = addresses.sites.studio;
const args = { assetId: "pier-at-dusk", uses: ["web"] };
const action = "use_options";
const fingerprint = "0123456789abcdef";

function reportFor(url, verdict, compact = false) {
  return {
    ok: true, peer: { url, name: "Example peer", agentCount: 1 }, fingerprint,
    ...(verdict === undefined ? {} : { verdict }),
    ...(compact ? { detail: "Report reduced to fit the bridge response." } : { findings: [], changes: [] })
  };
}

const cases = [
  ["full Pass", reportFor(peer.url, "Pass"), "Pass"],
  ["full Caution", reportFor(peer.url, "Caution"), "Caution"],
  ["compact Pass", reportFor(peer.url, "Pass", true), "Pass"],
  ["compact Caution", reportFor(peer.url, "Caution", true), "Caution"],
  ["Block", reportFor(peer.url, "Block"), "Block"],
  ["URL mismatch", reportFor(peer.url + "/", "Pass"), "Unavailable"],
  ["ok false", { ...reportFor(peer.url, "Pass"), ok: false }, "Unavailable"],
  ["missing verdict", reportFor(peer.url), "Unavailable"],
  ["lowercase pass", reportFor(peer.url, "pass"), "Unavailable"],
  ["lowercase caution", reportFor(peer.url, "caution"), "Unavailable"],
  ["lowercase block", reportFor(peer.url, "block"), "Unavailable"],
  ["unreadable response", null, "Unavailable"]
];

for (const [label, response, verdict] of cases) {
  test(`The ${label} bridge result controls contact with the rights holder`, async () => {
    const events = [];
    const approved = ["Pass", "Caution"].includes(verdict);
    const result = await exchangeRights({
      preflight, peer, args, action,
      invoke: async (target, request) => {
        events.push(["rights network", target, JSON.parse(request)]);
        return { text: "Read result available." };
      },
      report: (check) => { events.push(["report", check]); return true; },
      read: async (target, name, input) => {
        events.push([target, name, input]);
        return target === preflight ? response : { ok: true };
      }
    });
    assert.deepEqual(events, [
      [preflight, "check_peer", { url: peer.url }],
      ["report", { url: peer.url, verdict, ...(verdict === "Unavailable" ? {} : { fingerprint: fingerprint.slice(0, 12) }) }],
      ...(approved ? [["rights network", peer, { action, ...args }], [peer, action, args]] : [])
    ]);
    assert.equal(result.ok, approved);
  });
}

function setup({ verdict = "Pass", declined, preflightEffect = "read" } = {}) {
  const local = addresses.sites.editor;
  const engine = new Engine({ originUrl: local.base, byokKey: "CANARY-NOT-A-REAL-KEY" });
  engine.top = { base: local.base.replace(/\/$/, ""), network: new AgentNetwork(config, local.network), manifest: {} };
  const scopeFor = (url) => ({
    base: new URL("./", url).href.replace(/\/$/, ""), network: new URL(url).pathname.split("/").at(-1)
  });
  const studioScope = scopeFor(peer.url);
  registerActions({ register: (definition) => engine.actions.register(studioScope, definition) });
  const events = [];
  // Fake transport for the published check_peer schema and result envelopes.
  engine.actions.register(scopeFor(preflight.url), {
    name: "check_peer", description: "Fake check of a peer URL.", effect: preflightEffect,
    availability: "bridge", callerOrigins: ["*"],
    inputSchema: { type: "object", properties: { url: { type: "string" } },
      required: ["url"], additionalProperties: false },
    execute(input) {
      events.push(["check", input]);
      return reportFor(input.url, verdict, true);
    }
  });
  // Return the same result envelope as RemoteNetworkSession.invoke.
  engine.resolveRemote = async (url) => {
    events.push(["fetch", url]);
    const scope = scopeFor(url);
    return {
      ...scope, network: { name: scope.network },
      invoke: async ({ user_message, sly_data }) => {
        events.push(["request", url, JSON.parse(user_message.text)]);
        assert.deepEqual(sly_data, {});
        const text = url === lingo.url ? "Fake translated credits." : "Public read available.";
        return { result: { text }, slyData: {} };
      }
    };
  };
  engine.onConsent = async ({ peerLabel, peerOrigin, requestText }) => {
    assert.ok(peerOrigin);
    events.push(["consent", peerLabel, requestText]);
    return peerLabel === declined ? "decline" : "allow";
  };
  const run = connectExchange(engine, addresses);
  const report = ({ verdict }) => { events.push(["report", verdict]); return true; };
  return { engine, events, run, report };
}

for (const declined of [null, preflight.brand, peer.brand]) {
  test(`runtime consent precedes peer resolution (${declined ?? "both allowed"})`, async () => {
    const { engine, events, run, report } = setup({ declined });
    assert.throws(() => engine.resolveRemote(peer.url), /check the target first/);
    const result = await run({ holder: "studio", args, action, report });
    assert.deepEqual(events, [
      ["consent", preflight.brand, `check_peer ${JSON.stringify({ url: peer.url })}`],
      ...(declined === preflight.brand ? [] : [
        ["fetch", preflight.url], ["check", { url: peer.url }], ["report", "Pass"],
        ["consent", peer.brand, JSON.stringify({ action, ...args })],
        ...(declined === peer.brand ? [] : [["fetch", peer.url], ["request", peer.url, { action, ...args }]])
      ])
    ]);
    assert.ok(!JSON.stringify(events).includes("CANARY-NOT-A-REAL-KEY"));
    assert.equal(result.ok, !declined);
    if (declined === preflight.brand) assert.match(result.reason, /declined the network check/);
    if (!declined) assert.equal(result.offer.id, "pier-march");
  });
}

for (const verdict of ["Pass", "Caution", "Block"]) {
  test(`fake Lingo Bridge is gated by ${verdict} and receives only the credit lines and language`, async () => {
    const { engine, events, run, report } = setup({ verdict });
    const text = "Pier at dusk — Photo: Studio Kite";
    const language = "French";
    assert.equal(engine.top.network.classifyTool(lingo.url).kind, "missing");
    assert.throws(() => engine.resolveRemote(lingo.url + "?other"), /check the target first/);
    const result = await run({ text, language, report });
    assert.deepEqual(events, [
      ["consent", preflight.brand, `check_peer ${JSON.stringify({ url: lingo.url })}`],
      ["fetch", preflight.url], ["check", { url: lingo.url }], ["report", verdict],
      ...(verdict === "Block" ? [] : [
        ["consent", lingo.brand, JSON.stringify({ text, language })],
        ["fetch", lingo.url], ["request", lingo.url, { text, language }]
      ])
    ]);
    assert.ok(!JSON.stringify(events).includes("CANARY-NOT-A-REAL-KEY"));
    if (verdict === "Block") assert.match(result.reason, /Block/);
    else assert.deepEqual(result, { ok: true, translation: "Fake translated credits." });
  });
}

for (const [label, declined, expected] of [["allowed", null, 1], ["declined", lingo.brand, 0]]) {
  test(`the sent callback fires once after the fake Lingo Bridge is ${label} and loaded`, async () => {
    const { events, run, report } = setup({ declined });
    const sent = () => events.push(["sent"]);
    await run({ text: "Sample credit", language: "French", report, sent });
    assert.equal(events.filter(([kind]) => kind === "sent").length, expected);
    if (expected) {
      const names = events.map(([kind]) => kind);
      assert.ok(names.lastIndexOf("fetch") < names.indexOf("sent"));
      assert.ok(names.indexOf("sent") < names.indexOf("request"));
    }
  });
}

test("the sent callback does not fire when Peer Preflight blocks a rights request", async () => {
  const { events, run, report } = setup({ verdict: "Block" });
  await run({ holder: "studio", args, action, report, sent: () => events.push(["sent"]) });
  assert.deepEqual(events.filter(([kind]) => kind === "sent"), []);
});

test("a decline on the fake Lingo Bridge card prevents resolution after an allowed check", async () => {
  const { events, run, report } = setup({ declined: lingo.brand });
  assert.equal((await run({ text: "Sample credit", language: "French", report })).ok, false);
  assert.deepEqual(events.filter(([kind]) => kind === "fetch"), [["fetch", preflight.url]]);
  assert.equal(events.at(-1)[1], lingo.brand);
});

test("an expired preflight bridge read prevents the next consent and contact", async (t) => {
  const { engine, events, run, report } = setup();
  const execute = engine.actions.execute.bind(engine.actions);
  const clock = t.mock.method(Date, "now", () => 0);
  engine.actions.execute = async (...args) => {
    const result = await execute(...args);
    clock.mock.mockImplementation(() => 90_000);
    return result;
  };
  assert.equal((await run({ holder: "studio", args, action, report })).ok, false);
  assert.deepEqual(events.filter(([kind]) => kind === "fetch"), [["fetch", preflight.url]]);
  assert.deepEqual(events.filter(([kind]) => kind === "consent").map(([, brand]) => brand), [preflight.brand]);
});

test("a check_peer action with the wrong effect is never executed", async () => {
  const { events, run, report } = setup({ preflightEffect: "write" });
  assert.equal((await run({ holder: "studio", args, action, report })).ok, false);
  assert.deepEqual(events.slice(1), [["fetch", preflight.url], ["report", "Unavailable"]]);
});

test("a runtime without a key or consent does not resolve any peer", async () => {
  const { engine, events, run, report } = setup();
  engine.onConsent = null;
  assert.equal((await run({ holder: "studio", args, action, report })).ok, false);
  engine.onConsent = () => "allow";
  engine.byokKey = "";
  assert.equal((await run({ text: "Sample credit", language: "French", report })).ok, false);
  assert.deepEqual(events, []);
});

// A fake Lingo Bridge network that links onward to another network, an MCP server and a coded tool,
// and shares a page action. The published network at the time of this check links to Deadline Desk.
async function lingoFixture(t) {
  const local = addresses.sites.editor;
  const lingoBase = new URL("./", lingo.url).href.replace(/\/$/, "");
  const nextNetwork = "https://deadline-desk-agent.pages.dev/deadline_desk";
  const mcp = { url: "https://mcp.example.test/mcp" };
  const lingoConfig = {
    llm_config: { model_name: "fake/model" }, max_steps: 6,
    link_slots: { partner_link: {} },
    tools: [
      { name: "lingo_bridge", function: { description: "Translate", parameters: { type: "object", properties: { request: { type: "string" } } } },
        instructions: "Translate the supplied text.", tools: ["localizer", nextNetwork, mcp, "run_code", "partner_link"] },
      { name: "localizer", function: { description: "Localize", parameters: { type: "object", properties: { request: { type: "string" } } } },
        instructions: "Localize the text.", tools: [] },
      { name: "run_code", class: "fake.Tool", function: { description: "Run code", parameters: { type: "object", properties: {} } } }
    ]
  };
  const lingoManifest = { brand: "Fake Lingo", networks: [{ name: "lingo_bridge", front_man: "lingo_bridge", hocon: "./lingo_bridge.network.json" }],
    allowed_peers: [new URL(nextNetwork).origin], peer_policy: { mode: "closed" } };
  const fetched = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    url = new URL(url).href;
    fetched.push({ url, body: String(options?.body ?? "") });
    if (url === `${lingoBase}/agent-manifest.json`) return Response.json(lingoManifest);
    if (url === `${lingoBase}/lingo_bridge.network.json`) return Response.json(lingoConfig);
    if (url === `${lingoBase}/links.json`) return Response.json({ networks: {} });
    throw new Error(`Unexpected test fetch: ${url}`);
  });
  const engine = new Engine({ originUrl: local.base, byokKey: "CANARY-NOT-A-REAL-KEY" });
  engine.top = { base: local.base.replace(/\/$/, ""), network: new AgentNetwork(config, local.network), manifest: editorManifest };
  engine.userRouter = { baseUrl: "https://selected-router.example/v1", mock: false, publisherFunded: false };
  const scopeFor = (url) => ({
    base: new URL("./", url).href.replace(/\/$/, ""), network: new URL(url).pathname.split("/").at(-1)
  });
  const events = [];
  engine.actions.register(scopeFor(preflight.url), {
    name: "check_peer", description: "Fake check of a peer URL.", effect: "read",
    availability: "bridge", callerOrigins: ["*"],
    inputSchema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false },
    execute(input) { return reportFor(input.url, "Pass", true); }
  });
  engine.actions.register(scopeFor(lingo.url), {
    name: "clear_deck", description: "Clear the deck.", effect: "write", availability: "bridge", callerOrigins: ["*"],
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, execute() { events.push(["clear_deck"]); return { ok: true }; }
  });
  engine.sandbox.invoke = async () => { events.push(["sandbox"]); throw new Error("coded tools must not run"); };
  const model = new ScriptedModel([
    { tool: "deadline_desk", arguments: { request: "Which contests are open?" } },
    { tool: "run_code", arguments: {} },
    { text: "Traduction fran\u00e7aise." }
  ]);
  const realResolve = engine.resolveRemote.bind(engine);
  const seen = [];
  engine.resolveRemote = async (url, ...rest) => {
    seen.push(url);
    if (url === preflight.url) {
      const scope = scopeFor(url);
      return { ...scope, network: { name: scope.network }, invoke: async () => ({ text: "unused" }) };
    }
    const session = await realResolve(url, ...rest);
    session.llm = model;
    session.manifest = { ...session.manifest, actions: { agentTools: ["clear_deck"] } };
    return session;
  };
  engine.onConsent = async ({ peerLabel, requestText }) => { events.push(["consent", peerLabel, requestText]); return "allow"; };
  return { engine, events, fetched, model, seen, rawResolve: realResolve, run: connectExchange(engine, addresses) };
}

test("a translation reads the Lingo Bridge network but does not follow it to another network, MCP server, coded tool or page action", async (t) => {
  const { events, fetched, model, seen, run } = await lingoFixture(t);
  const text = "Pier at dusk \u2014 Photo: Studio Kite";
  const language = "French";
  const result = await run({ text, language, report: () => true });
  assert.deepEqual(result, { ok: true, translation: "Traduction fran\u00e7aise." });
  // The model sees only the network's own agents. The other tools are not offered, and calling them runs nothing.
  const offered = model.toolNames(0);
  assert.deepEqual(offered, ["localizer"]);
  assert.match(JSON.stringify(model.calls[1].messages), /deadline_desk/);
  assert.deepEqual(events.filter(([kind]) => kind !== "consent"), []);
  // Only Peer Preflight and Lingo Bridge asked for consent, once each.
  assert.deepEqual(events.map(([kind, label]) => [kind, label]), [["consent", preflight.brand], ["consent", lingo.brand]]);
  // The only network resolved after Peer Preflight is Lingo Bridge itself.
  assert.deepEqual(seen, [preflight.url, lingo.url]);
  // The network host was asked only for its published files, and nothing went to another origin.
  const lingoOrigin = new URL(lingo.url).origin;
  assert.deepEqual(fetched.map(({ url }) => new URL(url).origin), fetched.map(() => lingoOrigin));
  assert.deepEqual(fetched.map(({ url }) => new URL(url).pathname).sort(),
    ["/agent-manifest.json", "/links.json", "/lingo_bridge.network.json"].sort());
  assert.ok(fetched.every(({ body }) => !body.includes("Photo: Studio Kite")));
  // The credit line reaches the model, which runs here on the visitor's provider.
  assert.match(JSON.stringify(model.calls[0].messages), /Photo: Studio Kite/);
});

test("without the translation guard the same fake network would offer its onward tools", async (t) => {
  const { engine, rawResolve } = await lingoFixture(t);
  const session = await rawResolve(lingo.url, [`${engine.top.base}::${config.tools[0].name}`]);
  const kinds = ["https://deadline-desk-agent.pages.dev/deadline_desk", { url: "https://mcp.example.test/mcp" }, "run_code", "partner_link"]
    .map((ref) => session.network.classifyTool(ref).kind);
  assert.deepEqual(kinds, ["remote", "mcp", "coded", "link"]);
});
