import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [target, ...extra] = process.argv.slice(2);
if (!target || extra.length) throw new Error("Usage: node scripts/stage_sites.mjs <new bundle folder>");
const destination = path.resolve(target);
const config = JSON.parse(await readFile(path.join(root, "config/addresses.json"), "utf8"));
const publicFiles = ["agent-manifest.json", "agent-mcp.json", "links.json",
  ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json"];
const worker = { key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" };
const getPath = (role) => config.active === "public"
  ? new URL(config[role].public).pathname : `/${role}/`;
// In the public preset the two rights sites sit on different hosts, so each gets its own folder
// to deploy. In the local preset one folder holds both for the local rights server.
const hostFolder = (role) => config.active === "public" ? `${role}-host` : "rights";
const homes = [
  { source: "site", role: "editor", target: "editor" },
  { source: "rights/studio", role: "studio", target: path.join(hostFolder("studio"), getPath("studio")) },
  { source: "rights/archive", role: "archive", target: path.join(hostFolder("archive"), getPath("archive")) }
];

await mkdir(destination);
for (const home of homes) {
  const folder = path.join(root, home.source);
  const output = path.join(destination, home.target);
  await mkdir(output, { recursive: true });
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (["runtime", "tests", "README.md", "catalog.json"].includes(entry.name)) continue;
    if (entry.name.endsWith(".hocon")) continue;
    await cp(path.join(folder, entry.name), path.join(output, entry.name), { recursive: true });
  }
  await cp(path.join(root, "runtime"), path.join(output, "runtime"), { recursive: true });
}
await writeFile(path.join(destination, "editor", ".nojekyll"), "");
const headers = { studio: [], archive: [] };
for (const role of ["studio", "archive"]) {
  const base = getPath(role);
  for (const name of [...publicFiles, `${config[role].network}.network.json`]) {
    headers[role].push({ source: base + name, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] });
  }
  headers[role].push({ source: base + "runtime/sandbox-worker.js", headers: [worker] });
}
const folders = config.active === "public" ? ["studio", "archive"] : [null];
for (const role of folders) {
  const rules = role ? headers[role] : [...headers.studio, ...headers.archive];
  await writeFile(path.join(destination, hostFolder(role ?? "studio"), "vercel.json"), JSON.stringify({ headers: rules }, null, 2) + "\n");
}
console.log(config.active === "public"
  ? "Staged the editorial desk and the two rights sites, each in its own folder for its own host."
  : "Staged the editorial desk and both rights sites.");
