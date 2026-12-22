import catalog from "./catalog.public.json" with { type: "json" };
import { readers } from "./bridge/bridge-actions.js";
import { registerRights } from "./register.mjs";

export function registerActions(actions) {
  registerRights(actions, catalog, readers);
}
