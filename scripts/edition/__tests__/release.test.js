const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const {
  parseArgs,
  rpcUrlError,
  newestEditionVersion,
  releaseRefusals,
  repositoryFacts,
} = require("../build-edition.js");

const releasable = { lifecycle: "live", version: "0.2.0", status: "", shallow: false, tags: ["classic-v0.1.0"], onMain: true };

test("--release defaults to the same-origin endpoint; a dev build changes nothing", () => {
  assert.strictEqual(parseArgs(["classic", "61", "--release", "--version", "0.1.0"]).rpc, "same-origin");
  assert.strictEqual(parseArgs(["classic", "61"]).rpc, "default");
  assert.strictEqual(parseArgs(["classic", "63", "--rpc=same-origin"]).rpc, "same-origin");
  assert.strictEqual(parseArgs(["classic", "61", "--rpc", "http://localhost:8546"]).rpc, "http://localhost:8546");
});

test("--version is MAJOR.MINOR.PATCH and nothing else", () => {
  assert.strictEqual(parseArgs(["classic", "61", "--version=10.0.3"]).version, "10.0.3");
  for (const bad of ["1.0", "v1.0.0", "1.0.0-rc.1", "01.0.0", "1.0.0 ", "classic-v1.0.0"]) {
    assert.throws(() => parseArgs(["classic", "61", "--version", bad]), /not MAJOR\.MINOR\.PATCH/, bad);
  }
  assert.throws(() => parseArgs(["classic", "61", "--version"]), /needs a value/);
});

test("--rpc follows the app's endpoint rule", () => {
  assert.strictEqual(rpcUrlError("https://etc.example.org/v1/key"), null);
  assert.strictEqual(rpcUrlError("http://127.0.0.1:8546"), null);
  assert.match(rpcUrlError("http://192.168.1.5:8545"), /https/);
  assert.match(rpcUrlError("http://[::1]:8545"), /https/);
  assert.match(rpcUrlError("wss://etc.example.org"), /WebSocket/);
  assert.match(rpcUrlError("https://user:pw@etc.example.org"), /credentials/);
  assert.match(rpcUrlError("ftp://etc.example.org"), /https/);
  assert.match(rpcUrlError("nonsense"), /not a valid URL/);
  assert.throws(() => parseArgs(["classic", "61", "--rpc", "http://example.org"]), /--rpc must use https/);
  assert.throws(() => parseArgs(["fairwins", "137", "--rpc", "same-origin"]), /not supported for network 137/);
});

test("newest edition tag is by version, and platform tags are not ours", () => {
  assert.strictEqual(newestEditionVersion(["v9.9.9", "classic-v0.9.0", "classic-v0.10.0", "classic-v0.2.0"]), "0.10.0");
  assert.strictEqual(newestEditionVersion(["v1.21.4", "classic-v1.0.0-rc.1"]), null);
});

test("a releasable state has no refusal, including the first release", () => {
  assert.deepStrictEqual(releaseRefusals(releasable), []);
  assert.deepStrictEqual(releaseRefusals({ ...releasable, tags: [] }), []);
});

const refusals = [
  ["uncommitted changes", { status: " M file" }, /uncommitted changes/],
  ["unreadable status", { status: null }, /cannot tell whether there are uncommitted/],
  ["a draft tenant", { lifecycle: "draft" }, /lifecycle is "draft".*development-mode/],
  ["no version", { version: null }, /needs --version/],
  ["a malformed version", { version: "1.2" }, /not a MAJOR\.MINOR\.PATCH/],
  ["a version already tagged", { version: "0.1.0" }, /not greater than the newest existing tag classic-v0\.1\.0/],
  ["an older version", { version: "0.0.9" }, /not greater than/],
  ["a shallow clone", { shallow: true }, /cannot read every existing release tag/],
  ["a commit off main", { onMain: false }, /not contained in origin\/main/],
  ["no origin/main", { onMain: null }, /cannot tell whether HEAD is contained/],
];
for (const [name, change, message] of refusals) {
  test(`--release refuses ${name}`, () => {
    const found = releaseRefusals({ ...releasable, ...change });
    assert.strictEqual(found.length, 1, found.join("; "));
    assert.match(found[0], message);
  });
}

test("repository facts: tags, containment in origin/main and the platform version", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "edition-git-"));
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...args], {
      cwd: dir,
      stdio: "pipe",
    });
  try {
    git("init", "-q");
    git("commit", "-q", "--allow-empty", "-m", "one");
    assert.match(repositoryFacts(dir).platformVersionReason, /no platform v\* tag/);
    assert.strictEqual(repositoryFacts(dir).onMain, null);
    git("tag", "v1.2.3");
    git("tag", "classic-v0.1.0");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    let facts = repositoryFacts(dir);
    assert.strictEqual(facts.platformVersion, "v1.2.3");
    assert.deepStrictEqual(facts.tags, ["classic-v0.1.0"]);
    assert.deepStrictEqual([facts.onMain, facts.status, facts.shallow], [true, "", false]);
    git("commit", "-q", "--allow-empty", "-m", "two");
    fs.writeFileSync(path.join(dir, "stray"), "");
    facts = repositoryFacts(dir);
    assert.strictEqual(facts.onMain, false);
    assert.match(facts.status, /stray/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the command refuses to release the draft tenant and builds nothing", () => {
  const script = path.join(__dirname, "..", "build-edition.js");
  const result = spawnSync(process.execPath, [script, "classic", "61", "--release", "--version", "0.1.0"], { encoding: "utf8" });
  assert.strictEqual(result.status, 1);
  assert.match(result.stderr, /not a release:/);
  assert.match(result.stderr, /lifecycle is "draft"/);
});
