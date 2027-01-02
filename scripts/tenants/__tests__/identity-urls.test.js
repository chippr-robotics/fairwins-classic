// Spec 072 — the identity URLs the app parses, with must-fail fixtures.
//
// The app calls `new URL(identity.appUrl)` at render and builds links from `identity.docsUrl`.
// A value the validator accepts and the parser rejects crashes the screen that reads it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { validateManifest } = require("../validate-tenant-manifest.js");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const features = new Set(
  JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "tenants", "features.json"), "utf8")).features
);
const manifest = (identity) => {
  const base = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, "tenants", "fairwins", "manifest.json"), "utf8")
  );
  return { ...base, identity: { ...base.identity, ...identity } };
};
const errorsFor = (identity) => validateManifest("fairwins", manifest(identity), features);

test("the default tenant's own URLs pass", () => {
  assert.deepEqual(errorsFor({}), []);
});

for (const appUrl of ["https://", "https://exa mple.com", "https://a:99999", "http://fairwins.app", "fairwins.app", 7]) {
  test(`appUrl ${JSON.stringify(appUrl)} is refused`, () => {
    assert.ok(errorsFor({ appUrl }).some((e) => /identity\.appUrl/.test(e)));
  });
}

for (const docsUrl of ["https://", "https://docs.example.com/", "http://docs.example.com", "docs.example.com"]) {
  test(`docsUrl ${JSON.stringify(docsUrl)} is refused`, () => {
    assert.ok(errorsFor({ docsUrl }).some((e) => /identity\.docsUrl/.test(e)));
  });
}

test("a tenant with no docsUrl passes", () => {
  const { docsUrl: _none, ...identity } = manifest({}).identity;
  assert.deepEqual(validateManifest("fairwins", { ...manifest({}), identity }, features), []);
});
