/**
 * What the build passes to Vite (spec 128). Every VITE_ value Vite sees ends up in the bundle's
 * text, so a stray one, from the shell or frontend/.env*, must not reach it.
 */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");
const { editionEnv, releaseRefusals, rpcOverrides, SETTINGS } = require("../build-edition.js");

const vite = () =>
  import(pathToFileURL(createRequire(path.resolve(__dirname, "../../../frontend/package.json")).resolve("vite")).href);

const STRAY = {
  VITE_RPC_URL_POLYGON: "https://x.example/SECRETKEY-polygon",
  VITE_RPC_URL_MORDOR: "https://x.example/SECRETKEY-mordor",
  VITE_RPC_URL_FAILOVER: "https://x.example/SECRETKEY-unread",
  VITE_BUNDLER_URLS_ETC: "https://x.example/SECRETKEY-bundler",
  VITE_SUBGRAPH_URL_ETC: "https://x.example/SECRETKEY-graph",
  VITE_ANYTHING: "SECRETKEY-anything",
};
const ALLOWED = { VITE_IPFS_GATEWAY: "https://gateway.example", VITE_ETC_WETC: "0x" + "1".repeat(40) };

/** Vite's own view of a directory of env files plus the shell, then what this build makes of it. */
async function childBuild({ shell = {}, file = {}, rpc = "same-origin", release = false }) {
  const { loadEnv, build } = await vite();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edition-env-"));
  const saved = { ...process.env };
  try {
    for (const name of Object.keys(process.env)) if (name.startsWith("VITE_")) delete process.env[name];
    fs.writeFileSync(path.join(dir, ".env.local"), Object.entries(file).map(([k, v]) => `${k}=${v}`).join("\n"));
    // The read of an env object by a computed name is what compiles the whole of it in.
    fs.writeFileSync(path.join(dir, "entry.js"), "export const read = (key) => import.meta.env[key]\n");
    Object.assign(process.env, shell);
    const plan = editionEnv(loadEnv("production", dir, "VITE_"), rpcOverrides(rpc, 61), { rpc, release });
    Object.assign(process.env, plan.env);
    const out = await build({
      root: dir,
      logLevel: "silent",
      configFile: false,
      build: { write: false, minify: false, lib: { entry: "entry.js", formats: ["es"] } },
    });
    return { plan, code: (Array.isArray(out) ? out[0] : out).output[0].code };
  } finally {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

for (const where of ["shell", "file"]) {
  test(`a stray value in the ${where} is not in the built text, and a setting is`, async () => {
    const { plan, code } = await childBuild({ [where]: { ...STRAY, ...ALLOWED } });
    assert.ok(!code.includes("SECRETKEY"), code);
    for (const value of Object.values(ALLOWED)) assert.ok(code.includes(value), value);
    assert.deepStrictEqual(plan.ignored, Object.keys(STRAY).sort());
    assert.deepStrictEqual(plan.refused, Object.keys(STRAY).sort());
    assert.deepStrictEqual(plan.inputs, Object.keys(ALLOWED).sort());
    // Names only: nothing reported carries a value.
    assert.ok(!JSON.stringify([plan.ignored, plan.refused, plan.inputs]).includes("SECRETKEY"));
  });
}

test("what a same-origin build blanks for itself is listed and does not refuse a release", async () => {
  const { plan, code } = await childBuild({ shell: { VITE_RPC_URL: "https://x.example/SECRETKEY" }, release: true });
  assert.ok(!code.includes("SECRETKEY"));
  assert.deepStrictEqual(plan.ignored, ["VITE_RPC_URL"]);
  assert.deepStrictEqual(plan.refused, []);
});

test("--rpc default takes the edition networks' endpoint variables, except in a release", () => {
  const found = { VITE_RPC_URL_ETC: "https://node.example", VITE_RPC_URL_POLYGON: "https://x.example/SECRETKEY" };
  const dev = editionEnv(found, {}, { rpc: "default", release: false });
  assert.deepStrictEqual(dev.inputs, ["VITE_RPC_URL_ETC"]);
  assert.deepStrictEqual(dev.refused, ["VITE_RPC_URL_POLYGON"]);
  assert.deepStrictEqual(editionEnv(found, {}, { rpc: "default", release: true }).refused, [
    "VITE_RPC_URL_ETC",
    "VITE_RPC_URL_POLYGON",
  ]);
});

test("--release refuses a stray variable by name", () => {
  const releasable = { lifecycle: "live", version: "0.2.0", status: "", shallow: false, tags: [], onMain: true };
  const found = releaseRefusals({ ...releasable, refusedEnv: ["VITE_ANYTHING"] });
  assert.strictEqual(found.length, 1);
  assert.match(found[0], /VITE_ANYTHING is set .* not an edition setting/);
  // An empty one is not "set".
  assert.deepStrictEqual(editionEnv({ VITE_ANYTHING: "" }, {}, { rpc: "same-origin", release: true }).refused, []);
});

test("no setting is a credential", () => {
  for (const name of SETTINGS) assert.doesNotMatch(name, /JWT|SECRET|API_KEY|PRIVATE|RPC_URL|BUNDLER|SUBGRAPH/);
});
