import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry } from "../runtime/actions.js";
import { Engine } from "../runtime/engine.js";
import { dispatchToolCall } from "../runtime/runner.js";
import { registerActions } from "../bridge/bridge-actions.js";
import addresses from "../data/addresses.public.json" with { type: "json" };
import editorManifest from "../agent-manifest.json" with { type: "json" };
import studioManifest from "../../rights/studio/agent-manifest.json" with { type: "json" };

const studio = addresses.sites.studio;
const editor = addresses.sites.editor;
const studioBase = studio.base.replace(/\/$/, "");
const callerRouter = "https://selected-router.example/v1";
const canary = "CANARY-NOT-A-REAL-KEY";
const privateCanary = "private test context value";
const composition = () => ({ remoteCalls: 0, peerCalls: new Map(), maxRemoteCalls: 4,
  maxCallsPerPeer: 1, agentCalls: 0, maxAgentCalls: 24, deadline: Date.now() + 90_000 });

async function engineFixture(t, { invalid = false } = {}) {
  const requests = [];
  const engine = new Engine({ originUrl: editor.base, byokKey: canary });
  const manifest = structuredClone(studioManifest);
  delete manifest.actions;
  manifest.llm_router.base_url = "https://peer-router.example/v1";
  manifest.llm_router.byok_router = manifest.llm_router.base_url;
  const config = JSON.parse(await readFile(new URL(`../../rights/studio/${studio.network}.network.json`, import.meta.url), "utf8"));
  if (invalid) config.tools = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    url = new URL(url).href;
    const headers = new Headers(options?.headers);
    requests.push({ url, authorization: headers.get("authorization"), body: options?.body });
    if (url === `${studioBase}/agent-manifest.json`) return Response.json(manifest);
    if (url === `${studioBase}/${studio.network}.network.json`) return Response.json(config);
    if (url === `${studioBase}/links.json`) return Response.json({ networks: {} });
    if (url === `${callerRouter}/chat/completions`) {
      return new Response('data: {"choices":[{"delta":{"content":"Public reply"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        { headers: { "Content-Type": "text/event-stream" } });
    }
    throw new Error(`Unexpected test fetch: ${url}`);
  });
  engine.top = { base: editor.base.replace(/\/$/, ""), manifest: editorManifest };
  engine.userRouter = { baseUrl: callerRouter, mock: false, publisherFunded: false };
  const chain = [`${engine.top.base}::${editor.network}`];
  const context = {
    network: { getAgentSpec: () => ({}) },
    baseOrigin: engine.top.base,
    displayOrigin: new URL(editor.base).host,
    trace: engine.trace,
    composition: composition(),
    slyData: { internalValue: privateCanary },
    requestConsent: () => "allow",
    resolveRemote: engine.resolveRemote.bind(engine)
  };
  const link = { kind: "remote", url: studio.url, label: studio.brand };
  return { engine, requests, context, chain, link };
}

test("a peer runs on the caller router without receiving the key or undeclared private context", async (t) => {
  const { requests, context, link, chain } = await engineFixture(t);
  const reply = await dispatchToolCall(context, link, { request: "Public request" }, null, chain);
  assert.equal(reply.text, "Public reply");
  const peerRequests = requests.filter(({ url }) => url.startsWith(studioBase));
  assert.equal(peerRequests.length, 3);
  assert.ok(peerRequests.every(({ authorization }) => authorization === null));
  const model = requests.find(({ url }) => url === `${callerRouter}/chat/completions`);
  assert.equal(model.authorization, `Bearer ${canary}`);
  assert.match(model.body, /Public request/);
  assert.doesNotMatch(model.body, new RegExp(privateCanary));
  assert.doesNotMatch(JSON.stringify(context.trace.export()), new RegExp(canary));
});

test("exact export, invalid definition and denied-origin gates stop before inference", async (t) => {
  const { engine, requests, context, link, chain } = await engineFixture(t, { invalid: true });
  await assert.rejects(engine.resolveRemote("https://denied.example/no_access", chain), /allowed_peers/);
  assert.equal(requests.length, 0);
  await assert.rejects(engine.resolveRemote(`${studioBase}/near_match`, chain), /No published network named/);
  await assert.rejects(dispatchToolCall(context, link, { request: "Public request" }, null, chain), /failed validation/);
  assert.ok(requests.every(({ url }) => url.startsWith(studioBase)));
});

test("cycle, depth and exhausted budget do not fetch a peer", async (t) => {
  const { engine, requests, context, link, chain } = await engineFixture(t);
  await assert.rejects(engine.resolveRemote(studio.url, [...chain, `${studioBase}::${studio.network}`]),
    { code: "COMPOSITION_CYCLE" });
  await assert.rejects(engine.resolveRemote(studio.url, ["one", "two", "three", "four", "five"]),
    { code: "COMPOSITION_DEPTH" });
  context.composition.deadline = 0;
  const reply = await dispatchToolCall(context, link, { request: "Public request" }, null, chain);
  assert.match(reply, /Skipped.*deadline/);
  assert.equal(requests.length, 0);
});

test("the edition bridge checks exactly the supplied placements and returns one condition each", async () => {
  const registry = new ActionRegistry();
  const scope = { base: editor.base, network: editor.network };
  let execute;
  registerActions({ register: (definition) => {
    assert.deepEqual(definition.callerOrigins, ["*"]);
    assert.equal(definition.effect, "read");
    assert.equal(definition.availability, "bridge");
    execute = definition.execute;
    registry.register(scope, definition);
  } });
  const placements = [{ assetId: "harbor-map" }, { assetId: "pier-web-crop", offerId: "pier-april" }];
  const [entry] = registry.catalog(scope);
  const plan = registry.prepare({ kind: "action", action: entry.ref, arguments: { placements, uses: ["web", "social"] } });
  const [receipt] = await registry.execute(plan, Boolean, "edition-bridge");
  assert.equal(receipt.status, "succeeded");
  assert.deepEqual(receipt.result.checks, [
    { assetId: "harbor-map", decision: "review", condition: "Ask the rights holder before posting this map on Social." },
    { assetId: "pier-web-crop", decision: "blocked", condition: "The web crop is licensed for venue handouts and the event page only." }
  ]);
  assert.equal(execute({ placements, uses: ["web"] }).checks[1].condition.includes("2027-04-30"), true);
  assert.equal(execute({ placements, uses: ["web", "web"] }).ok, false);
  assert.equal(execute({ placements: [{ assetId: "harbor-map", offerId: "pier-april" }], uses: ["web"] }).ok, false);
  assert.deepEqual(execute({ placements: [], uses: ["venue"] }), { ok: true, checks: [] });
});
