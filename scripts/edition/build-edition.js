#!/usr/bin/env node
/**
 * A static-bundle build of a network edition (spec 128, FR-017, T047).
 *
 *   npm run build:edition -- classic 61
 *   npm run build:edition -- classic 63
 *   npm run build:edition -- classic 61 --release --version 0.1.0
 *
 * Writes dist/edition/<tenant>-<chainId>/: the bundle, EDITION.json (what this build is),
 * nginx-edition.conf (the web server config with the edition's outbound policy), HEADERS.json (the
 * same headers for any other host) and FILES.sha256. The policy is also carried in index.html as a
 * <meta> tag, so it applies whatever serves the files. The contract a host builds against is
 * specs/128-etc-network-edition/contracts/host-contract.md.
 *
 * --version X.Y.Z  the edition's own version; without it the bundle says 0.0.0-dev.
 * --rpc <value>    the network's default endpoint: same-origin | <url> | default (the build's own
 *                  VITE_RPC_URL_* or networks.js). --release defaults to same-origin.
 * --release        refuse anything that may not be published (see releaseRefusals).
 *
 * EVERY `VITE_*` value Vite sees is compiled into the bundle, read by the app or not, because the
 * app reads some by a computed name (`import.meta.env[key]`). So this build passes on only the
 * settings in SETTINGS: any other `VITE_*` name in the environment or in frontend/.env* is blanked
 * and listed (by name, never by value), and with --release a non-empty one refuses the build.
 * The edition has no FairWins gateway, so no gateway address is a setting.
 * VITE_TENANT_ID and VITE_NETWORK_ID are set from the arguments.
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
const {
  HOST_CONTRACT,
  RESERVED_PATHS,
  DIGEST_FILE,
  hostHeaders,
  listFiles,
  fileDigests,
  assertNoReservedFiles,
  assertBundle,
} = require("./hostContract.js");

const ROOT = path.resolve(__dirname, "..", "..");
const FRONTEND = path.join(ROOT, "frontend");
// Under the root dist/, which git, docker and the CI path-filter gate already treat as build output.
const OUT_ROOT = path.join(ROOT, "dist", "edition");
// Vite is the frontend workspace's dependency, so it is resolved as the frontend resolves it.
const fromFrontend = createRequire(path.join(FRONTEND, "package.json"));
const USAGE =
  "usage: npm run build:edition -- <tenant> <chainId> [--version X.Y.Z] [--rpc same-origin|<url>|default] [--release] [--base /]";

const DEV_VERSION = "0.0.0-dev";
const VERSION_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
// The edition's own tags. `v*` are the platform's, inherited on every upstream sync.
const EDITION_TAG_PREFIX = "classic-v";
const RELEASE_BRANCH = "refs/remotes/origin/main";
/** The build variable that sets each network's default endpoint (config/networks.js). */
const RPC_VARS = { 61: "VITE_RPC_URL_ETC", 63: "VITE_RPC_URL_MORDOR" };

/**
 * The deployment settings an edition build takes from the environment or frontend/.env*. Public
 * once compiled, so nothing here is a credential, and endpoints that usually carry one (RPC,
 * bundler, subgraph) are not here: the network's endpoint is stated with --rpc.
 */
const SETTINGS = [
  "VITE_APP_URL",
  "VITE_COMMIT_SHA",
  "VITE_IPFS_GATEWAY",
  "VITE_IPFS_UPLOAD_API",
  "VITE_MINIAPP_GATEWAY",
  "VITE_PINATA_GATEWAY",
  "VITE_WALLETCONNECT_PROJECT_ID",
  // Token and swap addresses of the edition's two networks (config/networks.js).
  ...["ETC", "MORDOR"].flatMap((network) =>
    ["FACTORY", "SWAP_ROUTER", "QUOTER", "POSITION_MANAGER", "URL"]
      .map((part) => `VITE_${network}_ETCSWAP_${part}`)
      .concat(`VITE_${network}_WETC`, `VITE_${network}_USC`),
  ),
  "VITE_MORDOR_FAUCET",
];
// What `--rpc default` means: "the build's own endpoint variables". Never in a release.
const ENDPOINT_VARS = [
  "VITE_RPC_URL",
  ...Object.values(RPC_VARS),
  ...Object.values(RPC_VARS).map((name) => `${name}_FAILOVER`),
];

// A VITE_ value is public once compiled. The production-only guard in vite.config.js does not run
// for a development-mode (draft tenant) build, so it is repeated here for every edition build.
const SECRET_VARS = ["VITE_PINATA_JWT", "VITE_PINATA_API_KEY", "VITE_PINATA_API_SECRET"];

function fail(message) {
  throw new Error(`[build-edition] ${message}`);
}

/**
 * The rule of frontend/src/lib/network/endpointStore.js#validateRpcUrl, mirrored because a build
 * script does not import app code: https, or http on localhost/127.0.0.1, and no credentials.
 */
function rpcUrlError(value) {
  if (value.length > 2048) return "is too long";
  let url;
  try {
    url = new URL(value);
  } catch {
    return "is not a valid URL";
  }
  if (url.protocol === "ws:" || url.protocol === "wss:") return "must be HTTP(S); WebSocket RPC is not supported";
  if (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    return "must use https (http is allowed only on localhost or 127.0.0.1)";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "must be an https endpoint";
  if (url.username || url.password) return "must not carry credentials";
  return null;
}

function parseArgs(argv) {
  const positional = [];
  const values = { base: "/", version: null, rpc: null };
  let release = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const option = /^--(base|version|rpc)(?:=(.*))?$/.exec(arg);
    if (option) {
      const [, name, inline] = option;
      const value = inline ?? argv[++i];
      if (value === undefined || value === "") fail(`--${name} needs a value. ${USAGE}`);
      values[name] = value;
    } else if (arg === "--release") release = true;
    else if (arg.startsWith("-")) fail(`unknown option "${arg}". ${USAGE}`);
    else positional.push(arg);
  }
  if (positional.length !== 2) fail(USAGE);
  const [tenantId, network] = positional;
  const { base, version } = values;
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
  if (version !== null && !VERSION_PATTERN.test(version)) {
    fail(`--version "${version}" is not MAJOR.MINOR.PATCH (no prefix, no leading zeros, no suffix)`);
  }
  const rpc = values.rpc ?? (release ? "same-origin" : "default");
  if (rpc !== "default") {
    if (!RPC_VARS[network]) fail(`--rpc is not supported for network ${network} (known: ${Object.keys(RPC_VARS).join(", ")})`);
    const error = rpc === "same-origin" ? null : rpcUrlError(rpc);
    // The value is not echoed: a provider URL may carry a key.
    if (error) fail(`--rpc ${error}`);
  }
  return { tenantId, chainId: Number(network), base, version, rpc, release };
}

const versionParts = (version) => VERSION_PATTERN.exec(version).slice(1).map(Number);

function compareVersions(a, b) {
  const [left, right] = [versionParts(a), versionParts(b)];
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

/** The newest edition version among tag names, or null. Other tag shapes are not releases. */
function newestEditionVersion(tags) {
  return (
    tags
      .filter((tag) => tag.startsWith(EDITION_TAG_PREFIX))
      .map((tag) => tag.slice(EDITION_TAG_PREFIX.length))
      .filter((version) => VERSION_PATTERN.test(version))
      .sort(compareVersions)
      .pop() ?? null
  );
}

/**
 * Why this may not be a release. Tags are immutable, so every unknown refuses.
 * @returns {string[]} empty when a release may be built
 */
function releaseRefusals({ lifecycle, version, status, shallow, tags, onMain, refusedEnv = [] }) {
  const refusals = [];
  if (refusedEnv.length) {
    refusals.push(
      `${refusedEnv.join(", ")} is set (shell or frontend/.env*) and is not an edition setting; a release is ` +
        "built from the commit and the documented settings only. Unset it.",
    );
  }
  if (status === null) refusals.push("cannot tell whether there are uncommitted changes (git status failed)");
  else if (status !== "") refusals.push(`there are uncommitted changes:\n${status}`);
  if (lifecycle !== "live") {
    refusals.push(`the tenant's lifecycle is "${lifecycle}", so this would be a development-mode build; it must be "live"`);
  }
  if (!version) refusals.push("--release needs --version X.Y.Z");
  else if (!VERSION_PATTERN.test(version)) refusals.push(`"${version}" is not a MAJOR.MINOR.PATCH version`);
  else if (tags === null || shallow !== false) {
    refusals.push("cannot read every existing release tag (git failed or the clone is shallow)");
  } else {
    const newest = newestEditionVersion(tags);
    if (newest && compareVersions(version, newest) <= 0) {
      refusals.push(`version ${version} is not greater than the newest existing tag ${EDITION_TAG_PREFIX}${newest}`);
    }
  }
  if (onMain !== true) {
    refusals.push(
      onMain === false
        ? "HEAD is not contained in origin/main; a release is built from main"
        : "cannot tell whether HEAD is contained in origin/main (is origin/main fetched?)",
    );
  }
  return refusals;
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
  // A bundle is served by one node and signs for its network only.
  if (manifest.settings.bundle !== "per-network") {
    fail(`tenant "${tenantId}" does not build one bundle per network (settings.bundle is not "per-network")`);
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

function git(args, cwd = ROOT) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** What the repository says. null always means "could not be read". */
function repositoryFacts(cwd = ROOT) {
  const shallow = git(["rev-parse", "--is-shallow-repository"], cwd);
  const tags = git(["tag", "--list", `${EDITION_TAG_PREFIX}*`], cwd);
  const ancestry = spawnSync("git", ["merge-base", "--is-ancestor", "HEAD", RELEASE_BRANCH], { cwd, stdio: "ignore" });
  const platformVersion = git(["describe", "--tags", "--match", "v[0-9]*", "--exclude", "*-rc*", "--abbrev=0"], cwd);
  const commitTime = git(["log", "-1", "--format=%ct"], cwd);
  return {
    commit: git(["rev-parse", "HEAD"], cwd),
    commitTime: commitTime ? Number(commitTime) : null,
    status: git(["status", "--porcelain"], cwd),
    shallow: shallow === null ? null : shallow === "true",
    tags: tags === null ? null : tags.split("\n").filter(Boolean),
    // 0: contained, 1: not; anything else (no such ref) is unknown.
    onMain: ancestry.status === 0 ? true : ancestry.status === 1 ? false : null,
    platformVersion,
    platformVersionReason: platformVersion
      ? null
      : shallow === "true"
        ? "no platform v* tag is reachable in this shallow clone"
        : "no platform v* tag is reachable from this commit",
  };
}

/**
 * The endpoint variables a build states. The literal "same-origin" is resolved by the app at run
 * time, to the origin that served it. Such a build also blanks the variables that would put another
 * host beside that node: the app reads an empty one as unset, and Vite lets the process
 * environment, empty or not, win over frontend/.env* (so no env file can bring one back).
 */
function rpcOverrides(rpc, chainId) {
  if (rpc === "default") return {};
  const stated = { [RPC_VARS[chainId]]: rpc };
  if (rpc !== "same-origin") return stated;
  const blank = ["VITE_RPC_URL", ...Object.values(RPC_VARS).map((name) => `${name}_FAILOVER`)];
  return { ...Object.fromEntries(blank.map((name) => [name, ""])), ...stated };
}

/**
 * What the child build is given. `found` is every VITE_ name Vite would compile in (loadEnv: the
 * process environment over frontend/.env*), `stated` is what this build sets itself. Returns the
 * variables to set, the names taken from the environment, and the names refused to it; only the
 * last block a release.
 */
function editionEnv(found, stated, { rpc, release }) {
  const allowed = new Set(rpc === "default" && !release ? [...SETTINGS, ...ENDPOINT_VARS] : SETTINGS);
  const set = (name) => String(found[name] ?? "").trim() !== "";
  const names = Object.keys(found).filter((name) => name.startsWith("VITE_")).sort();
  const others = names.filter((name) => !(name in stated) && !allowed.has(name));
  return {
    // Empty, not deleted: only a process variable, empty or not, wins over frontend/.env*.
    env: { ...Object.fromEntries(others.map((name) => [name, ""])), ...stated },
    inputs: names.filter((name) => allowed.has(name) && !(name in stated) && set(name)),
    ignored: names.filter((name) => set(name) && (others.includes(name) || stated[name] === "")),
    refused: others.filter(set),
  };
}

/**
 * Everything done to Vite's output to make it an edition bundle, ending with the checks and the
 * digests. Separate from main() so it is tested without a Vite build.
 */
function finishBundle(outDir, { policy, editionConf, info }) {
  const indexPath = path.join(outDir, "index.html");
  const html = removePreconnects(fs.readFileSync(indexPath, "utf8"));
  fs.writeFileSync(indexPath, injectMetaCsp(html, buildNativePolicy(policy)));
  fs.writeFileSync(path.join(outDir, "nginx-edition.conf"), editionConf);
  fs.writeFileSync(path.join(outDir, "HEADERS.json"), `${JSON.stringify(hostHeaders(editionConf), null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "EDITION.json"), `${JSON.stringify(info, null, 2)}\n`);
  assertNoReservedFiles(listFiles(outDir));
  assertBundle(outDir);
  // Last: it covers every other file in the bundle.
  fs.writeFileSync(path.join(outDir, DIGEST_FILE), fileDigests(outDir));
}

async function main(argv) {
  const { tenantId, chainId, base, version, rpc, release } = parseArgs(argv);
  const manifest = loadEdition(tenantId, chainId);
  const mode = buildModeFor(manifest);
  const facts = repositoryFacts();
  const { commit, commitTime, status } = facts;

  const overrides = {
    VITE_TENANT_ID: tenantId,
    VITE_NETWORK_ID: String(chainId),
    // Vite takes NODE_ENV from the shell; a development React build must never be shipped.
    NODE_ENV: "production",
  };
  if (commit) overrides.VITE_COMMIT_SHA = commit.slice(0, 7);
  if (!process.env.SOURCE_DATE_EPOCH && commitTime) overrides.SOURCE_DATE_EPOCH = String(commitTime);
  Object.assign(overrides, rpcOverrides(rpc, chainId));

  // What Vite would compile in: the process environment over frontend/.env*.
  const { loadEnv } = await import(pathToFileURL(fromFrontend.resolve("vite")).href);
  const found = loadEnv(mode, FRONTEND, "VITE_");
  const secrets = SECRET_VARS.filter((name) => (found[name] || "").trim() !== "");
  if (secrets.length) {
    fail(`${secrets.join(", ")} is set (shell or frontend/.env*) and would be published in the bundle. Unset it.`);
  }
  const childEnv = editionEnv(found, overrides, { rpc, release });
  if (release) {
    const refusals = releaseRefusals({
      ...facts,
      lifecycle: manifest.lifecycle,
      version,
      refusedEnv: childEnv.refused,
    });
    if (refusals.length) fail(`not a release:\n  - ${refusals.join("\n  - ")}`);
  }
  if (childEnv.ignored.length) {
    console.log(`[build-edition] ignored, not an edition setting: ${childEnv.ignored.join(", ")}`);
  }
  if (childEnv.inputs.length) {
    console.log(`[build-edition] taken from the environment: ${childEnv.inputs.join(", ")}`);
  }
  Object.assign(process.env, childEnv.env);
  const env = loadEnv(mode, FRONTEND, "VITE_");

  const nginxConf = fs.readFileSync(path.join(FRONTEND, "nginx.conf"), "utf8");
  const policy = buildEditionPolicy(parseNginxCsp(nginxConf), {
    features: manifest.settings.features,
    gatewayUrls: [env.VITE_IPFS_GATEWAY, env.VITE_PINATA_GATEWAY, ...(env.VITE_MINIAPP_GATEWAY || "").split(",")]
      .map((url) => (url || "").trim())
      .filter(Boolean),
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

    const editionConf = editionNginxConf(nginxConf, policy);
    const info = {
      hostContract: HOST_CONTRACT,
      tenantId,
      networkId: chainId,
      // The bound: the only networks this bundle reads or signs for.
      networks: [chainId],
      version: version ?? DEV_VERSION,
      // Only --release has been through the refusals, so only it may say so.
      release,
      platformVersion: facts.platformVersion,
      ...(facts.platformVersion ? {} : { platformVersionReason: facts.platformVersionReason }),
      commit,
      commitTime,
      // null: not a git checkout, so whether the tree was clean is unknown.
      uncommittedChanges: status === null ? null : status !== "",
      buildMode: mode,
      base,
      rpc: rpc !== "default" ? rpc : (env[RPC_VARS[chainId]] || "").trim() || "default",
      // Names only: which settings came from the environment or frontend/.env*.
      inputs: childEnv.inputs,
      reservedPaths: RESERVED_PATHS,
      connectSrc: parsePolicy(policy).get("connect-src").split(" "),
    };
    finishBundle(outDir, { policy, editionConf, info });
  } catch (error) {
    // A half-written edition (no policy, no EDITION.json) must not be left to be shipped.
    fs.rmSync(outDir, { recursive: true, force: true });
    throw error;
  }
  console.log(`\n[build-edition] wrote ${path.relative(ROOT, outDir)} (${tenantId}, network ${chainId}, ${mode} mode)`);
  console.log(`[build-edition] version ${version ?? DEV_VERSION}, ${release ? "RELEASE" : "not a release"}, rpc ${rpc}`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {
  parseArgs,
  rpcUrlError,
  rpcOverrides,
  editionEnv,
  SETTINGS,
  newestEditionVersion,
  releaseRefusals,
  repositoryFacts,
  loadEdition,
  buildModeFor,
  removePreconnects,
  finishBundle,
};
