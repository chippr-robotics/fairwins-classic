#!/usr/bin/env node
/**
 * A static-bundle build of a network edition (spec 128, FR-017, T047).
 *
 *   npm run build:edition -- classic 61
 *   npm run build:edition -- classic 63
 *
 * Writes dist/edition/<tenant>-<chainId>/: the bundle, EDITION.json (what this build is) and
 * nginx-edition.conf (the web server config with the edition's outbound policy). The policy is
 * also carried in index.html as a <meta> tag, so it applies whatever serves the files.
 *
 * `VITE_*` values in the environment or in frontend/.env* are compiled into the bundle, as in any
 * build of this app. VITE_TENANT_ID and VITE_NETWORK_ID are set from the arguments.
 *
 * No dependency of its own: it drives the Vite the frontend already uses.
 */
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const { execFileSync, spawnSync } = require("node:child_process");

const { validateManifest } = require("../tenants/validate-tenant-manifest.js");
const { parseNginxCsp, parsePolicy, buildNativePolicy, injectMetaCsp } = require("../native/nativeCsp.js");
const { buildEditionPolicy, editionNginxConf } = require("./editionCsp.js");

const ROOT = path.resolve(__dirname, "..", "..");
const FRONTEND = path.join(ROOT, "frontend");
// Under the root dist/, which git, docker and the CI path-filter gate already treat as build output.
const OUT_ROOT = path.join(ROOT, "dist", "edition");
// Vite is the frontend workspace's dependency, so it is resolved as the frontend resolves it.
const fromFrontend = createRequire(path.join(FRONTEND, "package.json"));
const USAGE = "usage: npm run build:edition -- <tenant> <chainId> [--base /]";

// A VITE_ value is public once compiled. The production-only guard in vite.config.js does not run
// for a development-mode (draft tenant) build, so it is repeated here for every edition build.
const SECRET_VARS = ["VITE_PINATA_JWT", "VITE_PINATA_API_KEY", "VITE_PINATA_API_SECRET"];

function fail(message) {
  throw new Error(`[build-edition] ${message}`);
}

function parseArgs(argv) {
  const positional = [];
  let base = "/";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base") base = argv[++i] ?? fail(`--base needs a value. ${USAGE}`);
    else if (arg.startsWith("--base=")) base = arg.slice("--base=".length);
    else if (arg.startsWith("-")) fail(`unknown option "${arg}". ${USAGE}`);
    else positional.push(arg);
  }
  if (positional.length !== 2) fail(USAGE);
  const [tenantId, network] = positional;
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(tenantId)) fail(`"${tenantId}" is not a tenant id`);
  if (!/^[1-9][0-9]*$/.test(network)) fail(`"${network}" is not a chain id`);
  // The router has no basename, and the service worker, the PWA manifest and several asset
  // references are written from the origin root. Another base builds, and then does not work.
  if (base !== "/") {
    fail(
      `--base "${base}" is not supported: the app must be served from the root of its origin ` +
        `(a port or a host name of its own). A sub-path or relative base needs the router basename, ` +
        `the service worker, the PWA manifest and the absolute asset paths to follow it.`,
    );
  }
  return { tenantId, chainId: Number(network), base };
}

/** The tenant's manifest, once it is valid and the network is one of its own. */
function loadEdition(tenantId, chainId, tenantsDir = path.join(ROOT, "tenants")) {
  const manifestPath = path.join(tenantsDir, tenantId, "manifest.json");
  if (!fs.existsSync(manifestPath)) fail(`unknown tenant "${tenantId}" (no tenants/${tenantId}/manifest.json)`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const catalog = JSON.parse(fs.readFileSync(path.join(tenantsDir, "features.json"), "utf8"));
  const errors = validateManifest(tenantId, manifest, new Set(catalog.features));
  if (errors.length) fail(`tenant "${tenantId}" is not valid:\n  - ${errors.join("\n  - ")}`);
  if (manifest.settings.unavailableSurfaces !== "hide") {
    fail(`tenant "${tenantId}" is not a network edition (settings.unavailableSurfaces is not "hide")`);
  }
  const { mainnet = [], testnet = [] } = manifest.settings.chains;
  const listed = [...mainnet, ...testnet];
  if (!listed.includes(chainId)) {
    fail(`network ${chainId} is not one of tenant "${tenantId}"'s networks (${listed.join(", ")})`);
  }
  return manifest;
}

/** A draft tenant may not produce a production build (vite-plugins/tenant-branding.js). */
function buildModeFor(manifest) {
  if (manifest.lifecycle === "live") return "production";
  if (manifest.lifecycle === "draft") return "development";
  return fail(`tenant "${manifest.id}" is "${manifest.lifecycle}"; only a draft or live tenant is built`);
}

/** The third-party origins index.html preconnects to. A preconnect opens a connection. */
function removePreconnects(html) {
  return html.replace(/[ \t]*(<!-- Preconnect[^>]*-->\s*)?(<link rel="preconnect"[^>]*>\s*)+/g, "    ");
}

function git(args) {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

async function main(argv) {
  const { tenantId, chainId, base } = parseArgs(argv);
  const manifest = loadEdition(tenantId, chainId);
  const mode = buildModeFor(manifest);
  const commit = git(["rev-parse", "HEAD"]);
  const status = git(["status", "--porcelain"]);

  const overrides = {
    VITE_TENANT_ID: tenantId,
    VITE_NETWORK_ID: String(chainId),
    // Vite takes NODE_ENV from the shell; a development React build must never be shipped.
    NODE_ENV: "production",
  };
  if (!process.env.VITE_COMMIT_SHA && commit) overrides.VITE_COMMIT_SHA = commit.slice(0, 7);
  Object.assign(process.env, overrides);

  // What Vite will compile in: the process environment over frontend/.env*.
  const { loadEnv } = await import(pathToFileURL(fromFrontend.resolve("vite")).href);
  const env = loadEnv(mode, FRONTEND, "VITE_");
  const secrets = SECRET_VARS.filter((name) => (env[name] || "").trim() !== "");
  if (secrets.length) {
    fail(`${secrets.join(", ")} is set (shell or frontend/.env*) and would be published in the bundle. Unset it.`);
  }

  const gatewayConfigured = (env.VITE_RELAYER_URL || "").trim() !== "";
  const nginxConf = fs.readFileSync(path.join(FRONTEND, "nginx.conf"), "utf8");
  const policy = buildEditionPolicy(parseNginxCsp(nginxConf), {
    features: manifest.settings.features,
    gatewayUrls: [env.VITE_IPFS_GATEWAY, env.VITE_PINATA_GATEWAY, ...(env.VITE_MINIAPP_GATEWAY || "").split(",")]
      .map((url) => (url || "").trim())
      .filter(Boolean),
    challenge: gatewayConfigured && (env.VITE_CHALLENGE_SITEKEY || "").trim() !== "",
    // config/externalServices.js: with "configured", no project id means no connector.
    walletConnect:
      manifest.settings.externalServices !== "configured" || (env.VITE_WALLETCONNECT_PROJECT_ID || "").trim() !== "",
  });

  const outDir = path.join(OUT_ROOT, `${tenantId}-${chainId}`);
  fs.rmSync(outDir, { recursive: true, force: true });
  try {
    const viteBin = path.join(path.dirname(fromFrontend.resolve("vite/package.json")), "bin", "vite.js");
    const result = spawnSync(
      process.execPath,
      [viteBin, "build", "--mode", mode, "--base", base, "--outDir", outDir, "--emptyOutDir"],
      { cwd: FRONTEND, env: process.env, stdio: "inherit" },
    );
    if (result.status !== 0) fail(`vite build failed (${result.signal || `exit ${result.status}`})`);

    const indexPath = path.join(outDir, "index.html");
    const html = removePreconnects(fs.readFileSync(indexPath, "utf8"));
    fs.writeFileSync(indexPath, injectMetaCsp(html, buildNativePolicy(policy)));
    fs.writeFileSync(path.join(outDir, "nginx-edition.conf"), editionNginxConf(nginxConf, policy));
    const info = {
      tenantId,
      networkId: chainId,
      commit,
      // null: not a git checkout, so whether the tree was clean is unknown.
      uncommittedChanges: status === null ? null : status !== "",
      buildMode: mode,
      base,
      gatewayConfigured,
      connectSrc: parsePolicy(policy).get("connect-src").split(" "),
    };
    fs.writeFileSync(path.join(outDir, "EDITION.json"), `${JSON.stringify(info, null, 2)}\n`);
  } catch (error) {
    // A half-written edition (no policy, no EDITION.json) must not be left to be shipped.
    fs.rmSync(outDir, { recursive: true, force: true });
    throw error;
  }
  console.log(`\n[build-edition] wrote ${path.relative(ROOT, outDir)} (${tenantId}, network ${chainId}, ${mode} mode)`);
  if (gatewayConfigured) console.log("[build-edition] note: this build configures a gateway (VITE_RELAYER_URL).");
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { parseArgs, loadEdition, buildModeFor, removePreconnects };
