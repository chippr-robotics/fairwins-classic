const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");
const { parseNginxCsp, parsePolicy } = require("../../native/nativeCsp.js");
const { buildEditionPolicy, editionNginxConf } = require("../editionCsp.js");
const {
  HOST_CONTRACT,
  RESERVED_PATHS,
  hostHeaders,
  fileDigests,
  assertNoReservedFiles,
  SAME_ORIGIN_RPC_MARKER,
  assertIndexHtml,
  assertBundle,
} = require("../hostContract.js");
const { finishBundle } = require("../build-edition.js");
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
    networks: [networkId],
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
    "index.html": `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'"></head></html>`,
    "sw.js": "",
    "manifest.webmanifest": "{}",
    "HEADERS.json": JSON.stringify({ all: { "Content-Security-Policy": "default-src 'self';" } }),
    "nginx-edition.conf": "",
    "assets/a.js": `const m="${SAME_ORIGIN_RPC_MARKER}";${"x".repeat(1500)}`,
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

const EXTERNAL_HEAD = [
  "<!-- Preconnect to common external origins -->",
  '<link rel="preconnect" href="https://fonts.googleapis.com" crossorigin>',
  '<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>',
].join("\n    ");

/** What Vite leaves behind, as far as the finishing steps care. */
function viteOutput(root, { head = EXTERNAL_HEAD, script = "" } = {}) {
  const dir = path.join(root, "out");
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "index.html"),
    `<html><head>\n    ${head}\n    <link rel="stylesheet" href="/assets/a.css">\n    ` +
      `<script type="module" src="/assets/a.js"></script>\n</head></html>`,
  );
  fs.writeFileSync(path.join(dir, "assets", "a.js"), script);
  return dir;
}

const finish = (dir, rpc) => finishBundle(dir, { policy, editionConf: conf, info: { rpc } });

test("finishing a build removes the third-party preconnects and states one policy", () => {
  withTemp((root) => {
    const dir = viteOutput(root);
    finish(dir, "default");
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    assert.doesNotMatch(html, /preconnect|googleapis|jsdelivr/);
    assert.strictEqual(html.match(/http-equiv="Content-Security-Policy"/g).length, 1);
    assert.ok(fs.existsSync(path.join(dir, "FILES.sha256")));
  });
});

test("a build whose index.html reaches another origin fails", () => {
  for (const head of [
    '<link href="https://fonts.googleapis.com/css" rel="stylesheet">',
    "<link rel='dns-prefetch' href='//cdn.example.org'>",
    '<link crossorigin href="https://a.example" rel="preconnect">',
    '<link rel="preload" as="font" href="https://a.example/f.woff2">',
    '<link rel="modulepreload" href="http://a.example/x.js">',
    '<script src="https://a.example/x.js"></script>',
    "<script defer src=//a.example/x.js></script>",
  ]) {
    withTemp((root) => {
      const dir = viteOutput(root, { head });
      assert.throws(() => finish(dir, "default"), /reaches another origin/, head);
      assert.ok(!fs.existsSync(path.join(dir, "FILES.sha256")), head);
    });
  }
});

test("exactly one CSP meta tag, equal to the header", () => {
  const headers = hostHeaders(conf);
  const meta = (content) => `<meta http-equiv="Content-Security-Policy" content="${content}">`;
  const good = meta(headers.all["Content-Security-Policy"].replace(/;$/, ""));
  assertIndexHtml(`<link rel="canonical" href="https://a.example">${good}`, headers);
  assert.throws(() => assertIndexHtml("<html></html>", headers), /0 CSP meta tags/);
  // What a browser reads as an empty comment followed by a live tag is not hidden by comment syntax.
  assert.throws(
    () => assertIndexHtml(`<!--> <script src="https://a.example/x.js"></script> -->${good}`, headers),
    /reaches another origin/,
  );
  assert.throws(
    () => assertIndexHtml(`<!-<!-- x -->- <link rel="stylesheet" href="//a.example/x.css">${good}`, headers),
    /reaches another origin/,
  );
  assert.throws(() => assertIndexHtml(good + good, headers), /2 CSP meta tags/);
  assert.throws(() => assertIndexHtml(meta("default-src *"), headers), /is not the Content-Security-Policy/);
});

test("a same-origin bundle needs the app's resolver; other settings do not", () => {
  assert.strictEqual(SAME_ORIGIN_RPC_MARKER, "fairwins:same-origin-rpc:v1");
  withTemp((root) => {
    const dir = viteOutput(root, { script: 'const url="same-origin"' });
    assert.throws(() => finish(dir, "same-origin"), /no same-origin RPC resolver.*would treat "same-origin" as a URL/);
    finish(dir, "default");
    finish(dir, "https://etc.example.org");
    // Only the app's own chunks count: a file copied from public/ is not the app.
    fs.writeFileSync(path.join(dir, "sw.js"), SAME_ORIGIN_RPC_MARKER);
    assert.throws(() => finish(dir, "same-origin"), /no same-origin RPC resolver/);
    fs.writeFileSync(path.join(dir, "assets", "a.js"), `d.dataset.rpc="${SAME_ORIGIN_RPC_MARKER}"`);
    finish(dir, "same-origin");
    assertBundle(dir);
  });
});

test("verification applies the same checks to a package", () => {
  withTemp((root) => {
    const dir = fixture(root, 61);
    fs.writeFileSync(path.join(dir, "assets", "a.js"), "no resolver");
    fs.writeFileSync(path.join(dir, "FILES.sha256"), fileDigests(dir));
    const out = path.join(root, "pkg");
    packageEditions([dir], out, {});
    const options = { dir: out, commit: "a".repeat(40), version: "0.1.0", release: false, chains: [61] };
    assert.throws(() => verifyPackages(options), /no same-origin RPC resolver/);
    assert.throws(() => verifyPackages({ ...options, rpc: "default" }), /EDITION\.json rpc/);
  });
});

test("the policy drops the gateway's challenge origin from every directive", () => {
  // Turnstile guards the gateway, and an edition has none.
  // Compared source by source, as a browser reads a policy, not as text.
  const CHALLENGE_HOST = "challenges.cloudflare.com";
  const hostsOf = (text) =>
    [...parsePolicy(text).values()]
      .flatMap((value) => value.split(/\s+/))
      .filter((source) => /^https?:\/\//.test(source))
      // Not `new URL`: a policy source may carry a wildcard host or port.
      .map((source) => source.replace(/^https?:\/\//, "").split(/[/:]/)[0]);
  assert.ok(
    hostsOf(parseNginxCsp(nginxConf)).some((host) => host === CHALLENGE_HOST),
    "the premise: the web policy names it",
  );
  assert.deepStrictEqual(
    hostsOf(policy).filter((host) => host === CHALLENGE_HOST),
    [],
    policy,
  );
});
