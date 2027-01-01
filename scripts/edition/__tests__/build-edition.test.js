const test = require("node:test");
const assert = require("node:assert");
const { parseArgs, loadEdition, buildModeFor, removePreconnects } = require("../build-edition.js");

test("arguments: tenant and network, base defaults to /", () => {
  assert.deepStrictEqual(parseArgs(["classic", "61"]), {
    tenantId: "classic",
    chainId: 61,
    base: "/",
    version: null,
    rpc: "default",
    release: false,
  });
});

test("arguments: refused shapes", () => {
  assert.throws(() => parseArgs([]), /usage/);
  assert.throws(() => parseArgs(["classic"]), /usage/);
  assert.throws(() => parseArgs(["../classic", "61"]), /not a tenant id/);
  assert.throws(() => parseArgs(["classic", "0x3d"]), /not a chain id/);
  assert.throws(() => parseArgs(["classic", "61", "--out", "x"]), /unknown option/);
  assert.throws(() => parseArgs(["classic", "61", "--base"]), /needs a value/);
});

test("arguments: a sub-path or relative base is refused, not built broken", () => {
  assert.throws(() => parseArgs(["classic", "61", "--base", "./"]), /not supported/);
  assert.throws(() => parseArgs(["classic", "61", "--base=/classic/"]), /not supported/);
});

test("the edition's own networks load; any other is refused", () => {
  assert.strictEqual(loadEdition("classic", 61).id, "classic");
  assert.strictEqual(loadEdition("classic", 63).id, "classic");
  assert.throws(() => loadEdition("classic", 137), /network 137 is not one of tenant "classic"'s networks \(61, 63\)/);
});

test("an unknown tenant and a tenant that is not an edition are refused", () => {
  assert.throws(() => loadEdition("nobody", 61), /unknown tenant/);
  assert.throws(() => loadEdition("fairwins", 137), /not a network edition/);
});

test("build mode follows the manifest lifecycle", () => {
  assert.strictEqual(buildModeFor({ lifecycle: "draft" }), "development");
  assert.strictEqual(buildModeFor({ lifecycle: "live" }), "production");
  assert.throws(() => buildModeFor({ id: "x", lifecycle: "suspended" }), /suspended/);
});

test("third-party preconnects are removed and nothing else", () => {
  const html =
    '<head>\n    <!-- Preconnect to common external origins -->\n    <link rel="preconnect" href="https://fonts.googleapis.com" crossorigin>\n    <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n    <title>t</title>\n</head>';
  assert.strictEqual(removePreconnects(html), "<head>\n    <title>t</title>\n</head>");
});
