import assert from "node:assert/strict";
import test from "node:test";
import { readers, registerActions } from "../bridge/bridge-actions.js";
import { registerActions as registerLocal } from "../site-actions.js";
import catalog from "../catalog.public.json" with { type: "json" };
import manifest from "../agent-manifest.json" with { type: "json" };

const args = { assetId: "harbor-map", uses: ["social"] };

test("the archive shares precisely two public reads with the same names as its local actions", () => {
  const shared = [];
  registerActions({ register: (definition) => shared.push(definition) });
  const local = [];
  registerLocal({ register: (definition) => local.push(definition) });
  assert.deepEqual(shared.map(({ name }) => name), manifest.actions.agentTools);
  for (const [index, entry] of shared.entries()) {
    assert.equal(entry.availability, "bridge");
    assert.equal(entry.effect, "read");
    assert.deepEqual(entry.callerOrigins, ["*"]);
    assert.deepEqual(entry.inputSchema, local[index].inputSchema);
  }
});

test("the archive returns a credited Social alternative for the map and checks all listed destinations", () => {
  const options = readers.useOptions(args);
  assert.equal(options.current.check.decision, "review");
  assert.equal(options.offer.assetId, "harbor-map-detail");
  assert.match(options.offer.credit, /^Map: /);
  assert.equal(readers.useOptions({ ...args, uses: ["venue", "web"] }).offer, null);
  assert.equal(readers.useOptions({ assetId: "lighthouse-at-sunset", uses: ["venue", "web", "social"] }).current.check.results.length, 3);
  assert.equal(readers.useOptions({ ...args, uses: [] }).ok, false);
  assert.equal(readers.useOptions({ ...args, assetId: "pier-at-dusk" }).ok, false);
});

test("the archive accepts the published counteroffer and refuses other terms without writing", () => {
  const before = structuredClone(catalog);
  const proposal = { ...args, counterId: "as_offered", offerId: "docks-social" };
  assert.equal(readers.propose(proposal).decision, "accepted");
  assert.equal(readers.propose({ ...proposal, budgetCents: 1199 }).decision, "declined");
  assert.equal(readers.propose({ ...proposal, budgetCents: 1200 }).decision, "accepted");
  const revision = readers.propose({ ...proposal, counterId: "single_post" });
  assert.equal(revision.decision, "counteroffer");
  assert.equal(revision.offer.license.version, "v3");
  assert.equal(readers.propose({ ...proposal, counterId: "april" }).ok, false);
  assert.equal(readers.propose({ ...proposal, offerId: "pier-march" }).ok, false);
  assert.deepEqual(catalog, before);
});
