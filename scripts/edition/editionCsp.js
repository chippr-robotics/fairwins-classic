/**
 * Outbound policy for a network edition (spec 128, FR-015, T046).
 *
 * DERIVED from the web policy in frontend/nginx.conf, by removal only, following
 * scripts/native/nativeCsp.js (spec 102 R7). There is no second hand-written policy:
 * every source in the edition policy is a source of the web policy, and
 * frontend/src/test/edition/editionCsp.test.js gates that.
 *
 * WHAT THIS DOES NOT DO. `connect-src https:` stays, because a member may point the app at their
 * own node on any https host (spec 069). So removing a named https host from connect-src changes
 * NOTHING the browser enforces; it only stops the policy naming services the edition does not use.
 * The enforced narrowing is in script-src, style-src, img-src, font-src and frame-src.
 *
 * Every directive and source of the web policy is classified below. An unclassified one THROWS,
 * so a host added to nginx.conf is a decision for the edition rather than a silent admission (or a
 * silent omission).
 */
const { parseNginxCsp, parsePolicy } = require("../native/nativeCsp.js");

const keep = () => true;
const drop = () => false;
const whenChallenge = (ctx) => ctx.challenge;
const whenCollectibles = (ctx) => ctx.features.includes("collect");
/** WalletConnect's hosts: only a build with a project id registers the connector. */
const whenWalletConnect = (ctx) => ctx.walletConnect;
/** An IPFS gateway other than the default one: kept only when this build is configured to use it. */
const whenGateway = (ctx, source) => ctx.gatewayOrigins.includes(source);

const RULES = {
  "default-src": { "'self'": keep },
  "script-src": {
    "'self'": keep,
    "'unsafe-inline'": keep,
    // Verified mini-app package bytes (spec 073).
    "blob:": keep,
    // Turnstile: only a deployment with a gateway and a sitekey renders the challenge.
    "https://challenges.cloudflare.com": whenChallenge,
    // Injected by Cloudflare in front of FairWins' own origin; an edition is not served there.
    "https://*.cloudflareinsights.com": drop,
  },
  "style-src": {
    "'self'": keep,
    "'unsafe-inline'": keep,
    // Fonts are self-hosted (spec 090).
    "https://fonts.googleapis.com": drop,
  },
  "img-src": {
    "'self'": keep,
    "data:": keep,
    "blob:": keep,
    "https://*.seadn.io": whenCollectibles,
    "https://openseauserdata.com": whenCollectibles,
    // Wallet icons in the WalletConnect modal.
    "https://explorer-api.walletconnect.com": whenWalletConnect,
    "https://explorer-api.walletconnect.org": whenWalletConnect,
    // The default IPFS gateway. An edition has no default (config/externalServices.js).
    "https://gateway.pinata.cloud": whenGateway,
    "https://ipfs.fairwins.app": whenGateway,
    "https://ipfs.io": whenGateway,
    "https://cloudflare-ipfs.com": whenGateway,
    "https://*.tile.openstreetmap.org": drop,
  },
  "font-src": {
    "'self'": keep,
    "data:": keep,
    // The WalletConnect modal's own font.
    "https://fonts.reown.com": whenWalletConnect,
    "https://fonts.gstatic.com": drop,
    "https://fonts.googleapis.com": drop,
  },
  "connect-src": {
    "'self'": keep,
    // Spec 069: the member's own RPC node, on any https host or on this machine.
    "https:": keep,
    "http://localhost:*": keep,
    "http://127.0.0.1:*": keep,
    // `https:` does not admit wss:, so the WalletConnect relay stays named.
    "wss://relay.walletconnect.com": whenWalletConnect,
    "wss://relay.walletconnect.org": whenWalletConnect,
  },
  "frame-src": {
    "https://challenges.cloudflare.com": whenChallenge,
    "https://verify.walletconnect.com": whenWalletConnect,
    "https://verify.walletconnect.org": whenWalletConnect,
    // Trezor Connect (spec 085).
    "https://connect.trezor.io": keep,
  },
};

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/**
 * @param {string} webPolicy the CSP string from frontend/nginx.conf
 * @param {{features?: string[], gatewayUrls?: string[], challenge?: boolean, walletConnect?: boolean}} [options]
 *   features — the tenant's enabled features; gatewayUrls — configured IPFS gateways;
 *   challenge — whether this build configures a Turnstile sitekey AND a gateway;
 *   walletConnect — whether this build registers the WalletConnect connector.
 * @returns {string} the edition policy
 */
function buildEditionPolicy(webPolicy, options = {}) {
  const ctx = {
    features: options.features || [],
    challenge: Boolean(options.challenge),
    walletConnect: Boolean(options.walletConnect),
    gatewayOrigins: (options.gatewayUrls || []).map(originOf).filter(Boolean),
  };
  const out = [];
  for (const [directive, value] of parsePolicy(webPolicy)) {
    const rules = RULES[directive];
    if (!rules) {
      throw new Error(`[edition-csp] unclassified directive "${directive}"; classify it in scripts/edition/editionCsp.js`);
    }
    const sources = value.split(/\s+/).filter(Boolean);
    const kept = sources.filter((source) => {
      if (Object.prototype.hasOwnProperty.call(rules, source)) return rules[source](ctx, source);
      // A named https host under connect-src is already admitted by `https:`.
      if (directive === "connect-src" && source.startsWith("https://") && sources.includes("https:")) {
        return false;
      }
      throw new Error(
        `[edition-csp] unclassified source "${source}" in ${directive}; classify it in scripts/edition/editionCsp.js`,
      );
    });
    // A directive emptied by removal must stay and forbid, not vanish and fall back to default-src.
    out.push(`${directive} ${kept.length ? kept.join(" ") : "'none'"}`);
  }
  return `${out.join("; ")};`;
}

/** nginx.conf with its one CSP replaced, so every other header and rule stays as the web has it. */
function editionNginxConf(nginxConf, policy) {
  const web = parseNginxCsp(nginxConf);
  return (
    "# GENERATED by scripts/edition/build-edition.js from frontend/nginx.conf. Do not edit.\n" +
    "# Only the Content-Security-Policy differs; comments below describe the web policy.\n" +
    nginxConf.replace(web, () => policy)
  );
}

module.exports = { RULES, buildEditionPolicy, editionNginxConf };
