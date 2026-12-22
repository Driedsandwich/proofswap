import { dispatchToolCall, requiresThirdPartyApproval } from "./runtime/runner.js";

const refuse = (reason) => ({ ok: false, reason });
const preflightDeclined = Symbol("Preflight consent declined");

async function checkPeer({ preflight, peer, read, report, signal }) {
  const url = peer.url;
  let check = { url, verdict: "Unavailable" };
  try {
    const reply = await read(preflight, "check_peer", { url });
    if (reply === preflightDeclined) return refuse("The visitor declined the network check or the request expired.");
    if (reply?.ok === true && reply.peer?.url === url
        && ["Pass", "Caution", "Block"].includes(reply.verdict)) {
      check = { url, verdict: reply.verdict, fingerprint: typeof reply.fingerprint === "string"
        ? reply.fingerprint.slice(0, 12) : "" };
    }
  } catch {
    // A refused or failed bridge read leaves the target unavailable.
  }
  if (signal?.aborted || !report(check)) return refuse("The request expired or the edition changed.");
  if (check.verdict === "Block") return refuse("Peer Preflight returned Block. The target network was skipped.");
  if (check.verdict === "Unavailable") return refuse("Peer Preflight returned no usable verdict for this target.");
  return null;
}

// A translation may read the Lingo Bridge network itself. Its steps run here on the visitor's model,
// so they may not follow the network to another network, an MCP server, a link, a coded tool or a
// page action. Only the network's own agents stay callable.
function translationOnly(session) {
  const network = Object.create(session.network, {
    classifyTool: {
      value: (ref) => {
        const tool = session.network.classifyTool?.(ref);
        return tool?.kind === "agent" ? tool : { kind: "missing", ref };
      }
    }
  });
  const manifest = { ...session.manifest, actions: { agentTools: [] } };
  return Object.create(session, { network: { value: network }, manifest: { value: manifest } });
}

function replyText(reply) {
  const value = typeof reply === "string" ? reply : reply?.text;
  const text = typeof value === "string" ? value.trim() : "";
  return /^(The user declined|Skipped|Error from)/i.test(text) ? "" : text;
}

export async function exchangeRights({ preflight, peer, args, action, invoke, read, report, signal }) {
  const failure = await checkPeer({ preflight, peer, read, report, signal });
  if (failure) return failure;

  const request = JSON.stringify({ action, ...args });
  if (request.length > 140) return refuse("The request is too long for the consent card.");
  try {
    if (!replyText(await invoke(peer, request))) return refuse("The rights holder network did not answer.");
    if (signal?.aborted) return refuse("The request expired.");
    return await read(peer, action, args);
  } catch {
    return refuse("The rights holder network or its public read was unavailable.");
  }
}

async function translateCredits({ preflight, peer, text, language, invoke, read, report, signal }) {
  const failure = await checkPeer({ preflight, peer, read, report, signal });
  if (failure) return failure;

  try {
    const translation = replyText(await invoke(peer, JSON.stringify({ text, language }), { translation: true }));
    if (signal?.aborted) return refuse("The request expired.");
    return translation ? { ok: true, translation } : refuse(`${peer.brand} did not return a reply.`);
  } catch {
    return refuse(`${peer.brand} was unavailable.`);
  }
}

export function connectExchange(engine, addresses) {
  const { sites, preflight, lingo } = addresses;
  const managed = new Set([sites.studio.url, sites.archive.url, preflight.url, lingo.url]);
  const resolve = engine.resolveRemote.bind(engine);
  const classify = engine.top.network.classifyTool.bind(engine.top.network);

  // Publish the links for discovery while routing calls on the desk through its page actions.
  engine.top.network.classifyTool = (ref) => managed.has(ref) ? { kind: "missing" } : classify(ref);
  engine.resolveRemote = (ref, ...args) => {
    const url = new URL(ref, `${engine.top.base.replace(/\/$/, "")}/`);
    url.search = "";
    url.hash = "";
    if (managed.has(url.href)) throw new Error("Use a desk page action to check the target first.");
    return resolve(ref, ...args);
  };

  let pending = false;
  let lastRun;
  return async ({ holder, args, action, text, language, report, sent, signal, isCurrent = () => true }) => {
    if (!engine.byokKey || engine.byokKey === "demo" || typeof engine.onConsent !== "function") {
      return refuse("Live requests need AI model settings and the runtime consent card.");
    }
    if (pending) return refuse("Finish the current live request first.");
    const runs = [...engine.trace.spans.values()].filter(({ kind, status }) => kind === "run" && status === "running");
    if (runs.length > 1 || runs[0] && runs[0].id === lastRun) {
      return refuse("Each chat turn can check one target network.");
    }
    const parent = runs[0]?.id ?? null;
    lastRun = parent;
    pending = true;
    try {
      const { base, network, manifest } = engine.top;
      const chain = [`${base}::${network.name}`];
      const sessions = new Map();
      const composition = { remoteCalls: 0, peerCalls: new Map(), maxRemoteCalls: 1,
        maxCallsPerPeer: 1, agentCalls: 0, maxAgentCalls: 24, deadline: Date.now() + 90_000 };
      const live = () => !signal?.aborted && Date.now() < composition.deadline && isCurrent();
      async function approve(info) {
        const decision = live() && await engine.requestConsent(info);
        return live() && decision === "allow" ? "allow" : "decline";
      }
      function consent(target, requestText, totalTokens) {
        return approve({
          kind: "network", peerLabel: target.brand, peerOrigin: new URL(target.url).host,
          requestText, est: { totalTokens, costText: null }
        });
      }
      async function invoke(target, request, { translation = false } = {}) {
        if (!requiresThirdPartyApproval(target.url, base)
            && await consent(target, request, Math.round((request.length + 300) / 2)) !== "allow") {
          return "The user declined to contact this network.";
        }
        const reply = await dispatchToolCall({
          trace: engine.trace, mock: false, baseOrigin: base, displayOrigin: new URL(base).host,
          composition, slyData: {}, network, frontMan: network.findFrontMan(),
          requestConsent: approve,
          resolveRemote: async (url, nextChain, span) => {
            if (!live()) throw new Error("The live request expired.");
            const session = await resolve(url, nextChain, span, manifest);
            if (!live()) throw new Error("The live request expired.");
            sessions.set(url, session);
            // The network's files are loaded, so its steps run next on the visitor's model.
            sent?.();
            return translation ? translationOnly(session) : session;
          }
        }, { kind: "remote", url: target.url, label: target.brand }, { request }, parent, chain);
        return live() ? reply : "";
      }
      async function read(target, name, input) {
        if (!live()) return refuse("The live request expired.");
        let session = sessions.get(target.url);
        if (target === preflight) {
          const decision = await consent(target, `${name} ${JSON.stringify(input)}`, 0);
          if (decision !== "allow") return preflightDeclined;
          session = await resolve(target.url, chain, parent, manifest);
        }
        if (!live() || !session) return refuse("The live request expired or the network was unavailable.");
        const scope = { base: session.base, network: session.network.name };
        const bridge = engine.actions.catalog(scope).find((entry) => entry.name === name
          && entry.availability === "bridge" && entry.effect === "read");
        if (!bridge) return refuse("The site did not expose the requested public read.");
        const plan = engine.actions.prepare({ kind: "action", action: bridge.ref, arguments: input });
        const [receipt] = await engine.actions.execute(plan, live, crypto.randomUUID()) ?? [];
        return live() && receipt?.status === "succeeded" ? receipt.result
          : refuse("The public read did not complete.");
      }

      const options = { preflight, invoke, read, report, signal };
      return language === undefined
        ? await exchangeRights({ ...options, peer: sites[holder], args, action })
        : await translateCredits({ ...options, peer: lingo, text, language });
    } finally {
      pending = false;
    }
  };
}
