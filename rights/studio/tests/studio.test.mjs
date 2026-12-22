import assert from "node:assert/strict";
import test from "node:test";
import { ActionRegistry } from "../../../runtime/actions.js";
import { readers, registerActions } from "../bridge/bridge-actions.js";
import { registerActions as registerLocal } from "../site-actions.js";
import catalog from "../catalog.public.json" with { type: "json" };
import manifest from "../agent-manifest.json" with { type: "json" };
import addresses from "../../../site/data/addresses.public.json" with { type: "json" };

const args = { assetId: "pier-at-dusk", uses: ["venue", "web"] };
const counter = { ...args, offerId: "pier-march", counterId: "april" };

test("the studio exposes only its two public reads, with matching local schemas", async () => {
  const registry = new ActionRegistry();
  const scope = { base: addresses.sites.studio.base, network: manifest.networks[0].name };
  registerActions({ register: (definition) => {
    assert.deepEqual(definition.callerOrigins, ["*"]);
    registry.register(scope, definition);
  } });
  const bridge = registry.catalog(scope);
  const local = [];
  registerLocal({ register: (definition) => local.push(definition) });
  assert.deepEqual(bridge.map(({ name }) => name), manifest.actions.agentTools);
  assert.ok(bridge.every(({ effect, availability }) => effect === "read" && availability === "bridge"));
  assert.deepEqual(bridge.map(({ inputSchema }) => inputSchema), local.map(({ inputSchema }) => inputSchema));
  for (const [index, input] of [args, counter].entries()) {
    const plan = registry.prepare({ kind: "action", action: bridge[index].ref, arguments: input });
    const [receipt] = await registry.execute(plan, Boolean, `studio-${index}`);
    assert.equal(receipt.status, "succeeded");
    assert.equal(receipt.result.ok, true);
  }
});

test("studio options return current and replacement terms for the requested destinations", () => {
  const result = readers.useOptions(args);
  assert.equal(result.current.check.decision, "blocked");
  assert.equal(result.current.credit, catalog.assets[args.assetId].credit);
  assert.equal(result.offer.license.version, "v3");
  assert.equal(readers.useOptions({ ...args, uses: ["venue"] }).offer, null);
  assert.equal(readers.useOptions({ ...args, uses: ["social"] }).offer, null);
  assert.equal(readers.useOptions({ ...args, uses: ["web", "web"] }).ok, false);
  assert.equal(readers.useOptions({ ...args, assetId: "harbor-map" }).ok, false);
});

test("studio accepts as offered, revises April, declines Social and makes no writes", () => {
  const before = structuredClone(catalog);
  assert.equal(readers.propose({ ...counter, counterId: "as_offered" }).decision, "accepted");
  const revised = readers.propose(counter);
  assert.equal(revised.decision, "counteroffer");
  assert.equal(revised.offer.license.version, "v4");
  assert.equal(readers.propose({ ...counter, offerId: revised.offer.id }).decision, "accepted");
  assert.equal(readers.propose({ ...counter, counterId: "social" }).offer.id, "pier-march");
  assert.equal(readers.propose({ ...counter, counterId: "social" }).decision, "declined");
  assert.equal(readers.propose({ ...counter, counterId: "unknown" }).ok, false);
  assert.equal(readers.propose({ ...counter, offerId: "docks-social" }).ok, false);
  assert.equal(readers.propose({ ...counter, uses: ["social"] }).ok, false);
  assert.deepEqual(catalog, before);
});

test("studio sample budget switches at its boundary without returning the rule input", () => {
  const below = readers.propose({ ...counter, budgetCents: 2499 });
  assert.equal(below.decision, "declined");
  assert.equal(below.offer, null);
  assert.equal(readers.propose({ ...counter, budgetCents: 2500 }).decision, "counteroffer");
  assert.equal(readers.propose({ ...counter, budgetCents: 1000000 }).decision, "counteroffer");
  assert.equal(readers.propose({ ...counter, budgetCents: -1 }).ok, false);
  assert.equal(readers.propose({ ...counter, budgetCents: 1000001 }).ok, false);
  assert.doesNotMatch(JSON.stringify(below), /2499|2500|budgetCents/);
});
