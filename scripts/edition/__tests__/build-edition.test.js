const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const {
  parseArgs,
  rpcOverrides,
  loadEdition,
  SETTINGS,
  buildModeFor,
  removePreconnects,
} = require("../build-edition.js");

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

test("a tenant that does not build one bundle per network is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edition-tenants-"));
  try {
    const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../tenants/classic/manifest.json"), "utf8"));
    delete manifest.settings.bundle;
    fs.mkdirSync(path.join(dir, "classic"));
    fs.writeFileSync(path.join(dir, "classic", "manifest.json"), JSON.stringify(manifest));
    fs.copyFileSync(path.resolve(__dirname, "../../../tenants/features.json"), path.join(dir, "features.json"));
    assert.throws(() => loadEdition("classic", 61, dir), /does not build one bundle per network/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("no gateway address is an edition setting", () => {
  for (const name of ["VITE_RELAYER_URL", "VITE_CHALLENGE_SITEKEY"]) assert.ok(!SETTINGS.includes(name), name);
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

test("a same-origin build blanks every variable that would put another host beside the node", () => {
  const blanked = {
    VITE_RPC_URL: "",
    VITE_RPC_URL_ETC_FAILOVER: "",
    VITE_RPC_URL_MORDOR_FAILOVER: "",
  };
  assert.deepStrictEqual(rpcOverrides("same-origin", 61), { ...blanked, VITE_RPC_URL_ETC: "same-origin" });
  assert.deepStrictEqual(rpcOverrides("same-origin", 63), { ...blanked, VITE_RPC_URL_MORDOR: "same-origin" });
  assert.deepStrictEqual(rpcOverrides("default", 61), {});
  assert.deepStrictEqual(rpcOverrides("https://node.example", 61), {
    VITE_RPC_URL_ETC: "https://node.example",
  });
});

// What the blanking rests on, asked of the installed Vite rather than assumed.
test("Vite lets an empty process variable win over frontend/.env*", async () => {
  const { loadEnv } = await import(
    pathToFileURL(createRequire(path.resolve(__dirname, "../../../frontend/package.json")).resolve("vite")).href
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edition-env-"));
  const overrides = rpcOverrides("same-origin", 61);
  const before = Object.fromEntries(Object.keys(overrides).map((name) => [name, process.env[name]]));
  try {
    for (const file of [".env", ".env.local", ".env.production", ".env.production.local"]) {
      fs.writeFileSync(
        path.join(dir, file),
        Object.keys(overrides)
          .map((name) => `${name}=https://elsewhere.example`)
          .join("\n"),
      );
    }
    for (const name of Object.keys(overrides)) delete process.env[name];
    assert.strictEqual(loadEnv("production", dir, "VITE_").VITE_RPC_URL, "https://elsewhere.example");
    Object.assign(process.env, overrides);
    const env = loadEnv("production", dir, "VITE_");
    for (const [name, value] of Object.entries(overrides)) assert.strictEqual(env[name], value, name);
  } finally {
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
