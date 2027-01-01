#!/usr/bin/env node
/**
 * Check packaged edition tarballs the way a host would, before they are uploaded or published.
 *
 *   node scripts/edition/verify-packages.js --commit <sha> --version X.Y.Z --release false \
 *     --chains 61,63 [--dir dist/edition/packages] [--rpc same-origin]
 *
 * SHA256SUMS matches the tarballs; each unpacks to one directory named like the file; FILES.sha256
 * holds for exactly the files inside (`sha256sum -c`); EDITION.json says what was asked for (--rpc
 * defaults to same-origin, which is what a release is); index.html and the RPC resolver pass the
 * same checks the build runs on its own output.
 * Uses the system tar and sha256sum on purpose: our own writer is not checked by our own reader.
 */
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { HOST_CONTRACT, RESERVED_PATHS, DIGEST_FILE, listFiles, assertBundle } = require("./hostContract.js");
const { packageName } = require("./package-edition.js");

const ROOT = path.resolve(__dirname, "..", "..");

function verifyPackages({ dir, commit, version, release, chains, rpc = "same-origin", tenantId = "classic" }) {
  const expected = chains
    .map((networkId) => `${packageName({ tenantId, version, networkId, release })}.tar.gz`)
    .sort();
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ["SHA256SUMS", ...expected].sort(), "files in the package directory");
  const listed = fs.readFileSync(path.join(dir, "SHA256SUMS"), "utf8").trim().split("\n").map((line) => line.split("  ")[1]);
  assert.deepStrictEqual(listed, expected, "files named by SHA256SUMS");
  execFileSync("sha256sum", ["-c", "--strict", "--quiet", "SHA256SUMS"], { cwd: dir, stdio: "inherit" });

  for (const networkId of chains) {
    const name = packageName({ tenantId, version, networkId, release });
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "edition-verify-"));
    try {
      execFileSync("tar", ["-xzf", path.resolve(dir, `${name}.tar.gz`), "-C", work], { stdio: "inherit" });
      assert.deepStrictEqual(fs.readdirSync(work), [name], "one top-level directory");
      const bundle = path.join(work, name);
      execFileSync("sha256sum", ["-c", "--strict", "--quiet", DIGEST_FILE], { cwd: bundle, stdio: "inherit" });
      const named = fs.readFileSync(path.join(bundle, DIGEST_FILE), "utf8").trim().split("\n").map((l) => l.slice(66));
      assert.deepStrictEqual(listFiles(bundle).filter((f) => f !== DIGEST_FILE), named, `${DIGEST_FILE} names every file`);
      for (const file of ["index.html", "sw.js", "manifest.webmanifest", "HEADERS.json", "nginx-edition.conf"]) {
        assert.ok(named.includes(file), `${name} has no ${file}`);
      }
      const info = JSON.parse(fs.readFileSync(path.join(bundle, "EDITION.json"), "utf8"));
      const want = {
        hostContract: HOST_CONTRACT,
        tenantId,
        networkId,
        networks: [networkId],
        version,
        release,
        commit,
        uncommittedChanges: false,
        base: "/",
        rpc,
        reservedPaths: [...RESERVED_PATHS],
        ...(release ? { buildMode: "production" } : {}),
      };
      for (const [key, value] of Object.entries(want)) {
        assert.deepStrictEqual(info[key], value, `${name} EDITION.json ${key}`);
      }
      assertBundle(bundle);
      console.log(`[verify-packages] ${name}: ${named.length} files, platform ${info.platformVersion}`);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }
}

function main(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const match = /^--(dir|commit|version|release|chains|rpc)$/.exec(argv[i]);
    if (!match || argv[i + 1] === undefined) throw new Error(`[verify-packages] bad argument "${argv[i]}"`);
    options[match[1]] = argv[i + 1];
  }
  const { commit, version, release, chains } = options;
  if (!commit || !version || !chains || !["true", "false"].includes(release)) {
    throw new Error("[verify-packages] needs --commit, --version, --release true|false and --chains");
  }
  verifyPackages({
    dir: path.resolve(options.dir || path.join(ROOT, "dist", "edition", "packages")),
    commit,
    version,
    release: release === "true",
    chains: chains.split(",").map(Number),
    rpc: options.rpc,
  });
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { verifyPackages };
