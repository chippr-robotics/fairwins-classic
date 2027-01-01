/**
 * The bundle-side half of the host contract (spec 128,
 * specs/128-etc-network-edition/contracts/host-contract.md).
 *
 * HEADERS.json is READ FROM the generated nginx-edition.conf, which is itself frontend/nginx.conf
 * with its one policy replaced. There is no second list of headers or cache rules to drift. A line
 * this parser does not understand throws, so a new nginx rule is handled here or fails the build.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { buildNativePolicy } = require("../native/nativeCsp.js");

const HOST_CONTRACT = 1;

/** Paths that belong to the host serving the bundle. The app defines no route under them. */
const RESERVED_PATHS = Object.freeze(["/health", "/readiness", "/healthcheck", "/buildinfo", "/graphql", "/mcp"]);

/**
 * The literal the app's same-origin resolver (frontend/src/config/sameOriginRpc.js) must leave in
 * the built JavaScript. Without it the app takes the word "same-origin" for a URL and reads no chain.
 */
const SAME_ORIGIN_RPC_MARKER = "fairwins:same-origin-rpc:v1";

const HTTPS_ONLY_HEADERS = ["Strict-Transport-Security"];
const CACHE_VARIABLE = "$fw_cache_control";
const DIGEST_FILE = "FILES.sha256";

function fail(message) {
  throw new Error(`[host-contract] ${message}`);
}

const uncommented = (conf) => conf.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));

/** The nginx `map $uri $fw_cache_control` block, as ordered rules. nginx takes the first match. */
function cacheRules(lines) {
  const start = lines.findIndex((line) => line.startsWith("map $uri " + CACHE_VARIABLE));
  if (start === -1) fail(`the nginx config has no "map $uri ${CACHE_VARIABLE}" block`);
  const end = lines.indexOf("}", start);
  if (end === -1) fail("the cache map is not closed");
  let fallback = null;
  const rules = [];
  for (const line of lines.slice(start + 1, end)) {
    let match;
    if ((match = /^default\s+"([^"]*)";$/.exec(line))) fallback = match[1];
    else if ((match = /^"~(\*?)([^"]+)"\s+"([^"]*)";$/.exec(line))) {
      rules.push({ pattern: match[2], ignoreCase: match[1] === "*", value: match[3] });
    } else fail(`unhandled line in the cache map: ${line}`);
  }
  if (fallback === null) fail("the cache map has no default");
  return { appliesTo: "served-file", default: fallback, rules };
}

/**
 * @param {string} conf the text of nginx-edition.conf
 * @returns {{all: object, httpsOnly: object, cache: object}}
 */
function hostHeaders(conf) {
  const lines = uncommented(conf);
  // nginx drops every server-level add_header inside a location that has one of its own, so a
  // header there means "all responses" is no longer true of this config.
  let depth = 0;
  let locationDepth = null;
  const out = { all: {}, httpsOnly: {} };
  let cache = null;
  const seen = new Set();
  for (const line of lines) {
    if (/^location\b/.test(line) && line.endsWith("{")) locationDepth = depth;
    if (line.startsWith("add_header ")) {
      if (locationDepth !== null) fail(`add_header inside a location block is not expressible: ${line.slice(0, 60)}`);
      const match = /^add_header\s+([A-Za-z0-9-]+)\s+(?:"([^"]*)"|(\$[a-z_]+))(?:\s+always)?;$/.exec(line);
      if (!match) fail(`unhandled add_header line: ${line.slice(0, 80)}`);
      const [, name, literal, variable] = match;
      if (seen.has(name.toLowerCase())) fail(`${name} is set twice`);
      seen.add(name.toLowerCase());
      if (variable) {
        if (name !== "Cache-Control" || variable !== CACHE_VARIABLE) fail(`unhandled variable header: ${name} ${variable}`);
        cache = cacheRules(lines);
      } else if (name === "Cache-Control") {
        fail("Cache-Control is expected to come from the cache map");
      } else {
        out[HTTPS_ONLY_HEADERS.includes(name) ? "httpsOnly" : "all"][name] = literal;
      }
    }
    if (line.endsWith("{")) depth += 1;
    else if (line === "}") {
      depth -= 1;
      if (depth === locationDepth) locationDepth = null;
    }
  }
  if (!out.all["Content-Security-Policy"]) fail("no Content-Security-Policy header found");
  if (!cache) fail("no Cache-Control header found");
  return { ...out, cache };
}

/** Every file under `dir`, as sorted "/"-separated relative paths. Anything else throws. */
function listFiles(dir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    // sha256sum escapes these two, and a bundle has no reason to carry them.
    if (/[\\\n]/.test(entry.name)) fail(`unsupported file name: ${JSON.stringify(relative)}`);
    if (entry.isDirectory()) out.push(...listFiles(dir, relative));
    else if (entry.isFile()) out.push(relative);
    else fail(`${relative} is not a regular file`);
  }
  // Code-unit order, not locale order: the same list on every machine.
  return out.sort();
}

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** FILES.sha256 in `sha256sum` format, over every file except itself. */
function fileDigests(dir) {
  return listFiles(dir)
    .filter((file) => file !== DIGEST_FILE)
    .map((file) => `${sha256(path.join(dir, file))}  ${file}\n`)
    .join("");
}

/** A bundle file at a reserved path would be served in place of the host's own answer. */
function assertNoReservedFiles(files) {
  for (const file of files) {
    const first = `/${file.split("/")[0]}`;
    if (RESERVED_PATHS.includes(first)) fail(`the bundle has "${file}", which is under the host's path ${first}`);
  }
}

/** The value of one attribute of an HTML start tag, or null. */
function attribute(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : null;
}

const FETCHING_RELS = ["preconnect", "dns-prefetch", "preload", "stylesheet", "modulepreload"];
// A scheme other than data:/blob:, or protocol-relative. The host's own origin is not known at
// build time, so any absolute URL is somebody else's.
const isOtherOrigin = (url) => /^\s*(?!data:|blob:)([a-z][a-z0-9+.-]*:|[/\\]{2})/i.test(url);

/** index.html loads nothing from another origin, and carries the one policy the headers state. */
function assertIndexHtml(indexHtml, headers) {
  // Comments are NOT removed first. A browser ends `<!-->` at once, so removing "<!-- … -->" as
  // text would hide a tag the browser loads. A tag inside a real comment is refused too: that is
  // the safe direction, and the built page has none.
  const html = indexHtml;
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rels = (attribute(tag, "rel") || "").toLowerCase().split(/\s+/);
    const href = attribute(tag, "href");
    if (href && rels.some((rel) => FETCHING_RELS.includes(rel)) && isOtherOrigin(href)) {
      fail(`index.html reaches another origin: ${tag}`);
    }
  }
  for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) {
    const source = attribute(tag, "src");
    if (source && isOtherOrigin(source)) fail(`index.html reaches another origin: ${tag}`);
  }
  const policies = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => (attribute(tag, "http-equiv") || "").toLowerCase() === "content-security-policy");
  if (policies.length !== 1) fail(`index.html has ${policies.length} CSP meta tags; it needs exactly one`);
  const header = headers.all?.["Content-Security-Policy"];
  // The same policy as a <meta> can state it: no trailing ";", none of the header-only directives.
  if (!header || attribute(policies[0], "content") !== buildNativePolicy(header)) {
    fail("the CSP meta tag of index.html is not the Content-Security-Policy of HEADERS.json");
  }
}

/** What must be true of a finished bundle, checked on the built one and again on the packaged one. */
function assertBundle(dir) {
  const read = (file) => fs.readFileSync(path.join(dir, file), "utf8");
  assertIndexHtml(read("index.html"), JSON.parse(read("HEADERS.json")));
  if (JSON.parse(read("EDITION.json")).rpc === "same-origin") {
    const resolves = listFiles(dir).some((file) => /^assets\/.*\.m?js$/.test(file) && read(file).includes(SAME_ORIGIN_RPC_MARKER));
    if (!resolves) {
      fail(
        `the built app has no same-origin RPC resolver ("${SAME_ORIGIN_RPC_MARKER}" is in no assets/*.js), ` +
          `so it would treat "same-origin" as a URL and reach no chain; build with --rpc default or a URL ` +
          `until the resolver is merged.`,
      );
    }
  }
}

module.exports = {
  HOST_CONTRACT,
  SAME_ORIGIN_RPC_MARKER,
  assertIndexHtml,
  assertBundle,
  RESERVED_PATHS,
  DIGEST_FILE,
  hostHeaders,
  listFiles,
  sha256,
  fileDigests,
  assertNoReservedFiles,
};
