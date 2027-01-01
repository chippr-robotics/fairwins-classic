#!/usr/bin/env node
/**
 * Package built edition bundles as release tarballs (spec 128, host contract section 1).
 *
 *   npm run package:edition -- dist/edition/classic-61 dist/edition/classic-63 [--out <dir>]
 *
 * Writes fairwins-<tenant>-<version>-<chain>.tar.gz per bundle and SHA256SUMS into
 * dist/edition/packages/. A bundle that is not a release (EDITION.json `release: false`) is named
 * ...-dryrun.tar.gz, so a release's file name cannot be produced from it.
 *
 * DETERMINISTIC: entries sorted, mtime = SOURCE_DATE_EPOCH or the commit's time, uid/gid 0, fixed
 * modes, no gzip timestamp or file name. The same bundle gives the same bytes on the same zlib.
 * The tar writer is here, and short, because the flags that make GNU tar deterministic do not
 * exist in bsdtar.
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { DIGEST_FILE, listFiles, sha256, fileDigests } = require("./hostContract.js");

const ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_OUT = path.join(ROOT, "dist", "edition", "packages");
const SUMS_FILE = "SHA256SUMS";
const BLOCK = 512;

function fail(message) {
  throw new Error(`[package-edition] ${message}`);
}

const packageName = ({ tenantId, version, networkId, release }) =>
  `fairwins-${tenantId}-${version}-${networkId}${release ? "" : "-dryrun"}`;

/** One ustar header. */
function header(name, { size, mtime, mode, type }) {
  let prefix = "";
  let short = name;
  if (Buffer.byteLength(short) > 100) {
    // ustar splits a long path at a "/" into a 155-byte prefix and a 100-byte name.
    for (let at = name.indexOf("/"); at !== -1; at = name.indexOf("/", at + 1)) {
      if (Buffer.byteLength(name.slice(0, at)) <= 155 && Buffer.byteLength(name.slice(at + 1)) <= 100 && at < name.length - 1) {
        prefix = name.slice(0, at);
        short = name.slice(at + 1);
        break;
      }
    }
    if (!prefix) fail(`path too long for a tar entry: ${name}`);
  }
  const block = Buffer.alloc(BLOCK);
  const text = (value, offset, length) => block.write(value, offset, length, "utf8");
  const octal = (value, offset, length) => text(`${value.toString(8).padStart(length - 1, "0")}\0`, offset, length);
  text(short, 0, 100);
  octal(mode, 100, 8);
  octal(0, 108, 8); // uid
  octal(0, 116, 8); // gid
  octal(size, 124, 12);
  octal(mtime, 136, 12);
  block.fill(" ", 148, 156);
  text(type, 156, 1);
  text("ustar\x0000", 257, 8);
  text(prefix, 345, 155);
  const checksum = block.reduce((sum, byte) => sum + byte, 0);
  text(`${checksum.toString(8).padStart(6, "0")}\0 `, 148, 8);
  return block;
}

/** The .tar.gz bytes of `dir`, under one top-level directory `top`. */
function tarball(dir, top, mtime) {
  const files = listFiles(dir);
  const directories = new Set([""]);
  for (const file of files) {
    const parts = file.split("/");
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join("/"));
  }
  const entries = [
    ...[...directories].map((relative) => ({ name: relative ? `${top}/${relative}/` : `${top}/` })),
    ...files.map((relative) => ({ name: `${top}/${relative}`, source: path.join(dir, relative) })),
  ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const blocks = [];
  for (const { name, source } of entries) {
    const content = source ? fs.readFileSync(source) : Buffer.alloc(0);
    blocks.push(header(name, { size: content.length, mtime, mode: source ? 0o644 : 0o755, type: source ? "0" : "5" }));
    blocks.push(content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK));
  }
  blocks.push(Buffer.alloc(BLOCK * 2));
  const gzip = zlib.gzipSync(Buffer.concat(blocks), { level: 9 });
  gzip[9] = 3; // the "operating system" byte, which otherwise follows the packaging machine
  return gzip;
}

/** EDITION.json of a complete bundle whose files are exactly the ones FILES.sha256 names. */
function readBundle(dir) {
  const infoPath = path.join(dir, "EDITION.json");
  const digestPath = path.join(dir, DIGEST_FILE);
  if (!fs.existsSync(infoPath) || !fs.existsSync(digestPath)) fail(`${dir} is not a built edition bundle`);
  if (fs.readFileSync(digestPath, "utf8") !== fileDigests(dir)) {
    fail(`${dir} does not match its ${DIGEST_FILE}; rebuild it`);
  }
  const info = JSON.parse(fs.readFileSync(infoPath, "utf8"));
  for (const key of ["tenantId", "networkId", "version", "release", "commit"]) {
    if (info[key] === undefined || info[key] === null) fail(`${infoPath} has no "${key}"`);
  }
  if (info.release && (info.uncommittedChanges !== false || info.buildMode !== "production")) {
    fail(`${infoPath} says it is a release, but is not a clean production build`);
  }
  return info;
}

function packageEditions(dirs, outDir = DEFAULT_OUT, env = process.env) {
  if (!dirs.length) fail("usage: npm run package:edition -- <bundle dir>... [--out <dir>]");
  const bundles = dirs.map((dir) => ({ dir, info: readBundle(dir) }));
  const [{ info: first }] = bundles;
  for (const { info } of bundles) {
    for (const key of ["tenantId", "version", "release", "commit"]) {
      if (info[key] !== first[key]) fail(`the bundles differ in "${key}"; one release is one build of one commit`);
    }
  }
  if (new Set(bundles.map(({ info }) => info.networkId)).size !== bundles.length) fail("two bundles for one network");

  fs.mkdirSync(outDir, { recursive: true });
  // Only this tool's own outputs are removed: --out may be a directory with other things in it.
  for (const name of fs.readdirSync(outDir)) {
    if (name === SUMS_FILE || /^fairwins-.*\.tar\.gz$/.test(name)) fs.rmSync(path.join(outDir, name));
  }
  const names = bundles.map(({ dir, info }) => {
    const mtime = Number(env.SOURCE_DATE_EPOCH || info.commitTime);
    if (!Number.isSafeInteger(mtime) || mtime < 0) fail("no usable SOURCE_DATE_EPOCH or commit time");
    const name = packageName(info);
    fs.writeFileSync(path.join(outDir, `${name}.tar.gz`), tarball(dir, name, mtime));
    return `${name}.tar.gz`;
  });
  const sums = names.sort().map((name) => `${sha256(path.join(outDir, name))}  ${name}\n`).join("");
  fs.writeFileSync(path.join(outDir, SUMS_FILE), sums);
  return { outDir, names, sums };
}

function main(argv) {
  const dirs = [];
  let outDir = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") outDir = path.resolve(argv[++i] ?? fail("--out needs a value"));
    else if (argv[i].startsWith("-")) fail(`unknown option "${argv[i]}"`);
    else dirs.push(path.resolve(argv[i]));
  }
  const result = packageEditions(dirs, outDir);
  process.stdout.write(`[package-edition] wrote ${path.relative(ROOT, result.outDir) || "."}\n${result.sums}`);
}

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { packageEditions, packageName, tarball };
