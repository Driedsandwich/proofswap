import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const [directory, ...extra] = process.argv.slice(2);
if (!directory || extra.length) throw new Error("Usage: node scripts/serve_rights.mjs <staged rights folder>");
const config = JSON.parse(await readFile(new URL("../config/addresses.json", import.meta.url), "utf8"));
if (config.active !== "local") throw new Error("Select the local address preset and stage the rights sites first.");
// Studio Kite and Lantern Reach Archive are separate hosts (separate ports), so the page runtime lists them
// separately. Each port serves only its own site from the staged folder.
const origins = { studio: new URL(config.local.studio), archive: new URL(config.local.archive) };
if (origins.studio.port === origins.archive.port) throw new Error("Give the two rights sites different local ports.");
const root = path.resolve(directory);
const routing = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
const headers = new Map(routing.headers.map((rule) => [rule.source, Object.fromEntries(
  rule.headers.map(({ key, value }) => [key, value])
)]));
const mime = {
  ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript",
  ".json": "application/json", ".css": "text/css", ".txt": "text/plain"
};

const handle = (role) => async (request, response) => {
  let url;
  try {
    url = new URL(request.url, origins[role]);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  if (url.pathname === `/${role}`) {
    response.writeHead(301, { Location: url.pathname + "/" }).end();
    return;
  }
  if (!new RegExp(`^/${role}/[a-z0-9./_-]*$`, "i").test(url.pathname)) {
    response.writeHead(404).end();
    return;
  }
  const file = path.join(root, url.pathname, url.pathname.endsWith("/") ? "index.html" : "");
  try {
    const bytes = await readFile(file);
    response.writeHead(200, { ...headers.get(url.pathname), "Cache-Control": "no-store",
      "Content-Type": (mime[path.extname(file)] ?? "application/octet-stream") + "; charset=utf-8" });
    response.end(request.method === "HEAD" ? undefined : bytes);
  } catch {
    response.writeHead(404).end();
  }
};
for (const [role, origin] of Object.entries(origins)) {
  const server = http.createServer(handle(role));
  server.once("error", (error) => {
    console.error(`Cannot serve the ${role} site on port ${origin.port}: ${error.message}`);
    process.exitCode = 2;
  });
  server.listen(Number(origin.port), "127.0.0.1", () => console.log(`Open ${origin.href}`));
}
