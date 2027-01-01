const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");
const { parseNginxCsp } = require("../../native/nativeCsp.js");
const { buildEditionPolicy, editionNginxConf } = require("../editionCsp.js");
const {
  HOST_CONTRACT,
  RESERVED_PATHS,
  hostHeaders,
  fileDigests,
  assertNoReservedFiles,
} = require("../hostContract.js");
const { packageEditions } = require("../package-edition.js");
const { verifyPackages } = require("../verify-packages.js");

const ROOT = path.resolve(__dirname, "..", "..", "..");
const nginxConf = fs.readFileSync(path.join(ROOT, "frontend", "nginx.conf"), "utf8");
const policy = buildEditionPolicy(parseNginxCsp(nginxConf), { features: [] });
const conf = editionNginxConf(nginxConf, policy);

test("the script's host contract is the document's", () => {
  const doc = fs.readFileSync(path.join(ROOT, "specs/128-etc-network-edition/contracts/host-contract.md"), "utf8");
  assert.strictEqual(Number(/\*\*Contract version: (\d+)\.\*\*/.exec(doc)[1]), HOST_CONTRACT);
  assert.deepStrictEqual(JSON.parse(/"reservedPaths": (\[[^\]]*\])/.exec(doc)[1]), [...RESERVED_PATHS]);
});

test("headers are the nginx config's, with HSTS for https only", () => {
  const headers = hostHeaders(conf);
  assert.strictEqual(headers.all["Content-Security-Policy"], policy);
  assert.deepStrictEqual(headers.httpsOnly, { "Strict-Transport-Security": "max-age=31536000" });
  const names = [...conf.matchAll(/^\s*add_header\s+(\S+)/gm)].map((m) => m[1]).sort();
  assert.deepStrictEqual(
    [...Object.keys(headers.all), ...Object.keys(headers.httpsOnly), "Cache-Control"].sort(),
    names,
  );
});

test("cache rules answer as the nginx map does", () => {
  const { cache } = hostHeaders(conf);
  const value = (file) =>
    cache.rules.find((r) => new RegExp(r.pattern, r.ignoreCase ? "i" : "").test(`/${file}`))?.value ?? cache.default;
  const immutable = "public, max-age=31536000, immutable";
  for (const file of ["index.html", "sw.js", "manifest.webmanifest", "EDITION.json"]) {
    assert.strictEqual(value(file), "no-cache", file);
  }
  assert.strictEqual(value("assets/index-abc123.js"), immutable);
  assert.strictEqual(value("assets/font-abc123.woff2"), immutable);
});

test("an nginx rule the parser does not understand fails the build", () => {
  const inLocation = conf.replace("default_type application/manifest+json;", 'add_header X-A "b";');
  assert.throws(() => hostHeaders(inLocation), /inside a location/);
  assert.throws(() => hostHeaders(conf.replace('"nosniff" always', "$other")), /unhandled variable header/);
  assert.throws(() => hostHeaders(conf.replace('"nosniff" always', "nosniff always")), /unhandled add_header/);
  assert.throws(() => hostHeaders(conf.replace(/default\s+"no-cache";/, "include x;")), /unhandled line in the cache map/);
});

test("a bundle file under a host path is refused", () => {
  assert.throws(() => assertNoReservedFiles(["health"]), /host's path \/health/);
  assert.throws(() => assertNoReservedFiles(["mcp/x.js"]), /host's path \/mcp/);
  assertNoReservedFiles(["assets/health", "index.html"]);
});

function fixture(root, networkId, overrides = {}) {
  const dir = path.join(root, `classic-${networkId}`);
  fs.mkdirSync(path.join(dir, "assets", "d".repeat(90)), { recursive: true });
  const info = {
    hostContract: HOST_CONTRACT,
    tenantId: "classic",
    networkId,
    version: "0.1.0",
    release: false,
    platformVersion: "v1.0.0",
    commit: "a".repeat(40),
    commitTime: 1700000000,
    uncommittedChanges: false,
    buildMode: "development",
    base: "/",
    rpc: "same-origin",
    reservedPaths: RESERVED_PATHS,
    ...overrides,
  };
  const files = {
    "index.html": "<html></html>",
    "sw.js": "",
    "manifest.webmanifest": "{}",
    "HEADERS.json": "{}",
    "nginx-edition.conf": "",
    "assets/a.js": "x".repeat(1500),
    [`assets/${"d".repeat(90)}/${"f".repeat(60)}.js`]: "long",
    "EDITION.json": JSON.stringify(info),
  };
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  fs.writeFileSync(path.join(dir, "FILES.sha256"), fileDigests(dir));
  return dir;
}

function withTemp(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edition-pack-"));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("packages are byte-identical for the same bundle, and pass verification", () => {
  withTemp((root) => {
    const dirs = [fixture(root, 61), fixture(root, 63)];
    const first = packageEditions(dirs, path.join(root, "one"), {});
    // Neither file times nor modes on disk reach the archive.
    fs.utimesSync(path.join(dirs[0], "index.html"), new Date(0), new Date(0));
    fs.chmodSync(path.join(dirs[0], "index.html"), 0o600);
    const second = packageEditions(dirs, path.join(root, "two"), {});
    assert.strictEqual(first.sums, second.sums);
    assert.deepStrictEqual(first.names, [
      "fairwins-classic-0.1.0-61-dryrun.tar.gz",
      "fairwins-classic-0.1.0-63-dryrun.tar.gz",
    ]);
    const bytes = fs.readFileSync(path.join(root, "one", first.names[0]));
    assert.deepStrictEqual([...bytes.subarray(3, 8)], [0, 0, 0, 0, 0], "no gzip name or timestamp");
    const listing = execFileSync("tar", ["--numeric-owner", "--full-time", "-tvzf", path.join(root, "one", first.names[0])], {
      encoding: "utf8",
      env: { ...process.env, TZ: "UTC" },
    });
    for (const line of listing.trim().split("\n")) assert.match(line, /^(-rw-r--r--|drwxr-xr-x) 0\/0 .*2023-11-14 22:13:20/);
    verifyPackages({ dir: path.join(root, "one"), commit: "a".repeat(40), version: "0.1.0", release: false, chains: [61, 63] });
    assert.ok(zlib.gunzipSync(bytes).length % 512 === 0);
  });
});

test("only a release bundle gets a release file name", () => {
  withTemp((root) => {
    const dir = fixture(root, 61, { release: true, buildMode: "production" });
    const out = path.join(root, "out");
    assert.deepStrictEqual(packageEditions([dir], out, {}).names, ["fairwins-classic-0.1.0-61.tar.gz"]);
    assert.throws(
      () => verifyPackages({ dir: out, commit: "a".repeat(40), version: "0.1.0", release: false, chains: [61] }),
      /files in the package directory/,
    );
  });
});

test("a changed, mixed or falsely released bundle is not packaged", () => {
  withTemp((root) => {
    const out = path.join(root, "out");
    const a = fixture(root, 61);
    assert.throws(() => packageEditions([a, fixture(root, 63, { version: "0.2.0" })], out, {}), /differ in "version"/);
    fs.writeFileSync(path.join(a, "extra.js"), "");
    assert.throws(() => packageEditions([a], out, {}), /does not match its FILES\.sha256/);
    const b = fixture(root, 63, { release: true });
    assert.throws(() => packageEditions([b], out, {}), /not a clean production build/);
  });
});
