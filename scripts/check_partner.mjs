// Point the unmodified organizer checker at the runtime supplied beside vendor/.
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import path from "node:path";

const script = new URL("../vendor/agentify-website/scripts/check_partner.mjs", import.meta.url);
const runtime = new URL("../runtime/", import.meta.url);
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === script.href && specifier.startsWith("../runtime/")) {
      return nextResolve(new URL(specifier.slice("../runtime/".length), runtime).href, context);
    }
    return nextResolve(specifier, context);
  }
});
try {
  const { PartnerCheck } = await import(script);
  const args = process.argv.slice(2);
  let request = fetch;
  if (args[0] === "--staged-rights") {
    args.shift();
    const root = path.resolve(args.shift());
    const { headers: rules } = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
    const origin = new URL(args[0]).origin;
    request = async (target) => {
      const url = new URL(target);
      if (url.origin !== origin || !/^\/(studio|archive)\/[a-z0-9./_-]+$/i.test(url.pathname)) {
        throw new Error("Only the staged rights files may be checked in file mode.");
      }
      const headers = Object.fromEntries((rules.find(({ source }) => source === url.pathname)?.headers ?? [])
        .map(({ key, value }) => [key, value]));
      headers["Content-Type"] = /\.m?js$/.test(url.pathname) ? "text/javascript" : "text/plain";
      try {
        return new Response(await readFile(path.join(root, url.pathname)), { headers });
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        return new Response(null, { status: 404, headers });
      }
    };
  }
  process.exitCode = await PartnerCheck.main(args, request, console.log);
} finally {
  hook.deregister();
}
