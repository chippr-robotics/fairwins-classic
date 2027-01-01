// Spec 128 — `settings.chains` as the network bound, and `settings.chains.home`.
//
// Same convention as the other suites here: a rule is proven by a fixture the
// validator must REJECT. A bound that accepts everything and a bound that
// enforces its rules both print "valid" for the three manifests in the repo.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { validateManifest } = require("../validate-tenant-manifest.js");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

function features() {
  const catalog = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "tenants", "features.json"), "utf8"));
  return new Set(catalog.features);
}

function manifest(id) {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "tenants", id, "manifest.json"), "utf8"));
}

function classic(mutate) {
  const m = manifest("classic");
  mutate(m.settings.chains);
  return validateManifest("classic", m, features());
}

function rejects(errors, pattern) {
  assert.ok(errors.some((e) => pattern.test(e)), `expected ${pattern}, got:\n${errors.join("\n") || "(no errors)"}`);
}

test("the three manifests in the repo are valid", () => {
  for (const id of ["fairwins", "example", "classic"]) {
    assert.deepEqual(validateManifest(id, manifest(id), features()), [], id);
  }
});

test("classic is bounded to Ethereum Classic and Mordor, and is at home on them", () => {
  const { chains } = manifest("classic").settings;
  assert.deepEqual(chains.mainnet, [61]);
  assert.deepEqual(chains.testnet, [63]);
  assert.deepEqual(chains.home, { mainnet: 61, testnet: 63 });
});

test("the default tenant lists every network the product declares, and states no home", () => {
  // The bound applies to every tenant by one rule. The default build stays as
  // it was only because its list is complete; frontend/src/test/edition/
  // defaultTenantUnchanged.test.js holds the list to the declared networks.
  const { chains } = manifest("fairwins").settings;
  assert.deepEqual([...chains.mainnet].sort((a, b) => a - b), [1, 10, 61, 137, 8453, 42161]);
  assert.deepEqual([...chains.testnet].sort((a, b) => a - b), [63, 1337, 80002, 560048, 11155111]);
  assert.equal(chains.home, undefined);
});

test("MUST-FAIL: a tenant without Polygon that states no mainnet home", () => {
  rejects(
    classic((c) => { delete c.home.mainnet; }),
    /settings\.chains\.mainnet does not list 137.*home\.mainnet must name one of its own networks/,
  );
});

test("MUST-FAIL: a tenant without Amoy that states no home at all", () => {
  const errors = classic((c) => { delete c.home; });
  rejects(errors, /settings\.chains\.mainnet does not list 137/);
  rejects(errors, /settings\.chains\.testnet does not list 80002/);
});

test("MUST-FAIL: a home that is not in the tenant's own list", () => {
  rejects(classic((c) => { c.home.mainnet = 137; }), /home\.mainnet: 137 is not listed in settings\.chains\.mainnet/);
});

test("MUST-FAIL: a home in the other cohort", () => {
  rejects(classic((c) => { c.home.testnet = 61; }), /home\.testnet: 61 is in the other cohort/);
  rejects(classic((c) => { c.home.mainnet = 63; }), /home\.mainnet: 63 is in the other cohort/);
});

test("MUST-FAIL: a home that is not a chain id, or an unknown home key", () => {
  rejects(classic((c) => { c.home.mainnet = "61"; }), /home\.mainnet must be an integer chain id/);
  rejects(classic((c) => { c.home.staging = 63; }), /home: unknown key "staging"/);
  rejects(classic((c) => { c.home = [61, 63]; }), /home must be an object when present/);
});

test("MUST-FAIL: a tenant that lists no network", () => {
  rejects(
    classic((c) => { c.mainnet = []; c.testnet = []; delete c.home; }),
    /a tenant must list at least one network/,
  );
});

test("MUST-FAIL: a home stated for a cohort the tenant does not list", () => {
  rejects(classic((c) => { c.mainnet = []; }), /home\.mainnet: 61 is not listed in settings\.chains\.mainnet/);
});

test("MUST-FAIL: the apps catalog offered on testnet without its testnet network", () => {
  // The catalog's testnet chain is Mordor whatever the tenant's home is. A tenant that lists
  // other testnets only would have the chain its catalog is read from removed by the bound.
  const m = manifest("fairwins");
  m.settings.chains.testnet = m.settings.chains.testnet.filter((id) => id !== 63);
  rejects(validateManifest("fairwins", m, features()), /testnet must list 63: the "miniapps" feature/);
});

test("a tenant without the apps catalog may leave its testnet network out", () => {
  const m = manifest("example");
  assert.ok(!m.settings.features.includes("miniapps"));
  assert.ok(!m.settings.chains.testnet.includes(63));
  assert.deepEqual(validateManifest("example", m, features()), []);
});

test("a testnet-only tenant needs no mainnet home", () => {
  assert.deepEqual(classic((c) => { c.mainnet = []; delete c.home.mainnet; }), []);
});

test("a tenant that keeps Polygon and Amoy needs no home", () => {
  assert.deepEqual(validateManifest("example", manifest("example"), features()), []);
});

test("classic hides what its networks do not have; the default tenant keeps disclosing in place", () => {
  assert.equal(manifest("classic").settings.unavailableSurfaces, "hide");
  assert.equal(manifest("fairwins").settings.unavailableSurfaces, undefined);
});

test("MUST-FAIL: an unknown policy for unavailable surfaces", () => {
  const m = manifest("classic");
  m.settings.unavailableSurfaces = "grey-out";
  rejects(validateManifest("classic", m, features()), /unavailableSurfaces must be one of disclose, hide/);
});

test("classic brings no service accounts of its own; the default tenant uses the built-in ones", () => {
  assert.equal(manifest("classic").settings.serviceAccounts, "deployment");
  assert.equal(manifest("fairwins").settings.serviceAccounts, undefined);
});

test("MUST-FAIL: an unknown policy for service accounts", () => {
  const m = manifest("classic");
  m.settings.serviceAccounts = "none";
  rejects(validateManifest("classic", m, features()), /serviceAccounts must be one of built-in, deployment/);
});

test("classic links out to no venue; the default tenant keeps its links", () => {
  assert.equal(manifest("classic").settings.venueLinks, "hide");
  assert.equal(manifest("fairwins").settings.venueLinks, undefined);
});

test("MUST-FAIL: an unknown policy for venue links", () => {
  const m = manifest("classic");
  m.settings.venueLinks = "some";
  rejects(validateManifest("classic", m, features()), /venueLinks must be one of show, hide/);
});

test("classic hides Trezor until the member turns it on; the default tenant lists it", () => {
  assert.equal(manifest("classic").settings.trezor, "opt-in");
  assert.equal(manifest("fairwins").settings.trezor, undefined);
});

test("MUST-FAIL: an unknown policy for Trezor", () => {
  const m = manifest("classic");
  m.settings.trezor = "off";
  rejects(validateManifest("classic", m, features()), /trezor must be one of listed, opt-in/);
});
