# Contract: the edition bundle and the host that serves it

**Contract version: 1.** Recorded in every bundle as `EDITION.json` ▸ `hostContract`. A host checks
it before serving. A change that a version-1 host would serve wrongly raises the number.

The host is expected to be an Ethereum Classic node (fukuii). Nothing here is specific to one
client: any server that meets the contract can serve the bundle.

Decisions behind it (owner, 2027-01-01):

| Question | Decision |
| :-- | :-- |
| Where the app is served | The same listener as JSON-RPC: `GET` serves the app, `POST /` stays JSON-RPC |
| How the host gets the bundle | Pinned at the host's build time by version and SHA-256 |
| Versioning | The edition's own semver, tags `classic-vMAJOR.MINOR.PATCH` |
| What cuts a release | A person dispatches the release workflow with a version |

## 1. What a release publishes

One release, `classic-vX.Y.Z`, publishes for each network of the edition:

| File | What it is |
| :-- | :-- |
| `fairwins-classic-X.Y.Z-61.tar.gz` | The bundle for Ethereum Classic (chain 61) |
| `fairwins-classic-X.Y.Z-63.tar.gz` | The bundle for Mordor (chain 63) |
| `SHA256SUMS` | The SHA-256 of each tarball |

A tarball unpacks to one directory. Inside it:

| Path | Purpose |
| :-- | :-- |
| `index.html`, `assets/`, `sw.js`, `manifest.webmanifest`, icons | The app |
| `EDITION.json` | What this bundle is (section 2) |
| `HEADERS.json` | The response headers the host must send (section 4) |
| `FILES.sha256` | The SHA-256 of every other file in the directory |
| `nginx-edition.conf` | The headers and static-file rules as an nginx configuration. It does not forward `POST /` or the host's own paths, so on its own it is not a host under this contract. |

A tarball that is not a release is named `…-dryrun.tar.gz` and says `"release": false`. A host never
pins one.

The network is fixed when the bundle is built. A host serves the bundle whose `networkId` is the
chain it runs, and refuses to serve any other.

## 2. `EDITION.json`

```json
{
  "hostContract": 1,
  "tenantId": "classic",
  "networkId": 61,
  "networks": [61],
  "version": "0.1.0",
  "release": true,
  "platformVersion": "v1.21.4",
  "commit": "<40 hex>",
  "commitTime": 1798830369,
  "uncommittedChanges": false,
  "buildMode": "production",
  "base": "/",
  "rpc": "same-origin",
  "reservedPaths": ["/health", "/readiness", "/healthcheck", "/buildinfo", "/graphql", "/mcp"],
  "inputs": ["VITE_IPFS_GATEWAY"],
  "connectSrc": ["'self'", "https:", "http://localhost:*", "http://127.0.0.1:*"]
}
```

- `networkId` is the only network the bundle reads or signs for; `networks` states that bound.
- `rpc: "same-origin"` means the app's default endpoint is the origin that served the page.
- `inputs` lists, by name only, the build settings that were set. The build passes on a fixed
  list of settings and ignores every other `VITE_` variable; a release refuses one instead.
- `release` is true only for a bundle built by the release workflow from `main`.
- `platformVersion` is the newest final platform release the commit contains. When none can be
  found it is `null` and `platformVersionReason` says why.
- A release is never built from a tree with uncommitted changes or in development mode. A bundle
  that says otherwise is not a release.

## 3. Serving rules

1. **Root of an origin.** The app is served at `/` of its own scheme, host and port. A sub-path, a
   relative base and `file://` do not work.
2. **Methods.** `GET` and `HEAD` serve files. `POST /` is the host's JSON-RPC and is not touched.
3. **Files first.** A `GET` whose path names a file in the bundle returns that file with its media
   type (`.js` as `text/javascript`, `.webmanifest` as `application/manifest+json`). The build refuses
   a bundle that holds a file under one of the host's paths.
4. **Then the host's own paths.** The paths in `reservedPaths` belong to the host. The app defines
   no route under them, and a test in this repository fails if it ever does.
5. **Then the app.** Any other `GET` returns `index.html` with status 200. The app's router reads
   the path (`/app`, `/wallet`, `/fund/<words>`, `/apps/<slug>`, `/admin/<app>` and others).
6. **Caching.** `HEADERS.json` ▸ `cache` holds the rules: the first rule whose pattern matches the
   path of the file actually served gives `Cache-Control`, else `default`. A path answered with
   `index.html` is matched as `/index.html`. Some files matched as immutable carry no content hash
   in their name; that is the platform's existing rule, mirrored here, not a promise about them.
7. **Secure context.** The app needs one for hardware wallets, passkeys and the service worker.
   `http://localhost` and `http://127.0.0.1` qualify. Any other host name needs https.

## 4. Headers

`HEADERS.json` lists the headers for every response that serves a bundle file or `index.html`:

```json
{
  "all": { "Content-Security-Policy": "…", "X-Content-Type-Options": "nosniff", "…": "…" },
  "httpsOnly": { "Strict-Transport-Security": "max-age=31536000" },
  "cache": {
    "appliesTo": "served-file",
    "default": "no-cache",
    "rules": [
      { "pattern": "/sw\\.js$", "ignoreCase": true, "value": "no-cache" },
      { "pattern": "\\.(?:js|mjs|css|png|…)$", "ignoreCase": true, "value": "public, max-age=31536000, immutable" }
    ]
  }
}
```

- The host sends `all` as given and `httpsOnly` only over https.
- `index.html` also carries the content security policy in a meta tag, so a host that sends no
  headers still applies that one policy. It loses framing protection, `nosniff`, the referrer and
  permissions policies and the opener policy, which a meta tag cannot carry.
- The host does not add these headers to its JSON-RPC responses.

## 5. JSON-RPC the app needs

- `POST /` on the same origin, JSON-RPC 2.0. The app sends single requests only, never a batch, to
  the bundle's `networkId` and no other chain.
- No CORS response header is needed: the app and the endpoint share an origin. The app reads a
  403 as "the host refused this page" and names it.

**Which requests the host answers.** A browser sends an `Origin` header on every `POST`, its own
origin included, so the host has to accept its own. How it decides what "its own" is matters: a
page on another site whose name is re-pointed at the host's address (DNS rebinding) is, to the
browser, the same origin as the host, and can send `application/json` and read the answers.

1. The host's origins are a **configured list** of scheme, host and port. They are never taken
   from the request's `Host` header.
2. A request whose `Host` is not on that list is refused, `GET` included.
3. A request whose `Origin` is present and not on that list is refused with 403. `null` is not on
   the list. A request with no `Origin` (a command-line client) may pass; rule 2 still applies.
4. `POST /` without `Content-Type: application/json` is refused with 415. The host never supplies
   a content type the request did not carry.
5. The host sends no `Access-Control-Allow-*` header and answers no preflight for another origin.
6. A host that stands in front of a node may drop `Origin` **only after** rules 2 and 3 passed.

A stock fukuii does not yet do this (measured on nightly `9b5d7678`, `cors-allowed-origins`
unset): it answers 403 to any request that carries `Origin`, its own included; it does not check
`Host`; it does refuse a `POST` that is not JSON (415) and a preflight (405). So it cannot serve a
browser directly today, and a front host that only drops `Origin` removes the one check a rebound
page fails. Such a host must apply rules 1 to 3 itself.
- A method the host does not serve degrades the one surface that needs it and is named in place.

**The node check.** Before anything else the app sends `POST /` `eth_chainId`. To pass, the host
answers within 8 seconds with a 2xx JSON-RPC response whose `result` is a hex string equal to the
bundle's `networkId`.

- A 429, a 5xx other than 501, a timeout or a JSON-RPC error reads as "did not answer" and is asked
  again.
- Any other non-2xx status, a reply that is not JSON, or a malformed result reads as "not a node".
- A different chain id stops all reads until the member asks again or the tab is shown again.
- After a pass, the node is asked again only when the tab is shown again. A node moved to another
  chain while the tab stays in front is not noticed until then.
- While the node is being asked again, requests wait for the answer.

**Methods.** Established from the code. Only `eth_chainId`, `eth_call` and `eth_getBalance` were
seen on the wire.

| Method | Used by | Required or degrades | Notes |
| :-- | :-- | :-- | :-- |
| `eth_chainId` | node check, every client | required | asked first |
| `eth_call` | all contract reads | required | no Multicall3; one call per read |
| `eth_getBalance` | wallet, portfolio, wrap, sweeps | required | |
| `eth_getCode` | vaults, passkey, verify, hardware, hashprice | required | |
| `eth_getStorageAt` | vault guard slot | degrades | |
| `eth_blockNumber` | log scans, receipt waits | required | polled |
| `eth_getBlockByNumber` | fees, receipt waits, reports | required | may ask for full transactions |
| `eth_getLogs` | vault proposals and policy events, notifications, hashprice positions | degrades | first window 1,000,000 blocks (10,000 on a member endpoint), narrows to 1,000 on error, 4 at a time |
| `eth_getLogs` | wager pools, vouchers, oracle conditions | degrades | ONE request from the deploy block (0 if unrecorded) to head |
| `eth_getLogs` | funding pools, ClearPath governor | degrades | halves on error down to 2,000 |
| `eth_getLogs` | legacy market and wager events, reports | degrades | 10,000-block windows; reports 5,000 down to 200 |
| `eth_getTransactionReceipt`, `eth_getTransactionByHash` | every send, history | required | |
| `eth_getTransactionCount` | hardware and recovered-key signers, sweeps | required for those | `pending` tag |
| `eth_estimateGas` | every send | required | |
| `eth_gasPrice` | fees | required | transactions are legacy type; nothing needs `baseFeePerGas` |
| `eth_maxPriorityFeePerGas` | fee data | degrades | an error is tolerated |
| `eth_fillTransaction` | hardware and recovered-key signers | degrades | tried first, falls back; if served, the node's gas and fee fields are used |
| `eth_sendRawTransaction` | hardware and recovered-key signers | required for those | a browser wallet broadcasts through its own endpoint |
| `eth_newFilter`, `eth_getFilterChanges`, `eth_uninstallFilter` | oracle condition listener | degrades | not known to be reachable on 61 or 63 |

`eth_subscribe`, `eth_getProof`, `eth_feeHistory`, `debug_*` and `trace_*` are not used.

**The node console (spec 129).** A build for a host that is a node also has a console at `/node`,
which reads and changes the node itself. Everything it sends is listed in
`specs/129-node-operator-apps/contracts/node-rpc.md`: methods in `web3`, `net`, `eth`, `miner`,
`pool`, `txpool` and `admin`, the node's `tools/call` and `resources/read` summaries, and `GET`
`/healthcheck` and `/buildinfo` (two of the reserved paths, now read by the app).

- **Every one of them degrades.** A host that serves only the public namespaces is a complete
  host: each operator view then says the namespace is not enabled, in place.
- **`rpc_modules` decides whether app packages start.** In a bundle a node serves, a third-party
  app package (Token Mint, ClearPath on Mordor) is started only after the host has answered
  `rpc_modules` and every namespace it lists is a public one. A host or proxy that does not answer
  `rpc_modules` is a complete host for everything else, and starts no package.
- **The listener has no credential.** Whoever can reach it can send the same commands. The app
  warns where the page is not on loopback and an operator namespace is served, and starts a
  third-party app package only in a page whose own origin answers nothing but `rpc`, `eth`, `net`,
  `web3`, `fukuii`, `txpool` and `pool`.
- **A host that wants both apps and the console** serves the operator namespaces on a different
  listener, and that listener must refuse the app listener's origin (rule 3) and must not sit
  behind a proxy that drops `Origin`. The bundle's policy lets a page connect to any loopback
  port, so a second port alone is not a boundary.
- **Where an operator namespace is served, section 4's `X-Frame-Options: SAMEORIGIN` (or
  `frame-ancestors 'self'`) is required, not optional.** A console drawn inside another page can
  be clicked through, and its requests carry the host's own origin. The console also refuses to
  render inside a frame.
- The console does not use `personal`, `debug`, `test`, `testing`, `qa` or `trace`.

The node check does not cover WalletConnect. Where a deployment sets a WalletConnect project id,
the connector reads through its own client from the same endpoint without asking for
`eth_chainId` first.

A host should test `eth_getLogs` over 1,000,000 blocks and from block 0, since a node may cap the
range or the result size.

## 6. What the app contacts besides the host

With nothing configured at build time:

| Destination | When | Off switch |
| :-- | :-- | :-- |
| The host itself | Every chain read and every transaction | None |
| A public IPFS gateway | Mordor only: loading a mini-app package, or the terms of a wager that keeps them on IPFS. Wagers made by this build never do: their terms are in the wager. Package bytes are checked against the chain. | Build setting, or the member's: their own gateway, or off |
| An IPFS gateway or upload endpoint the member names | Only if the member names one in Network settings: a test request when saved and when the panel is opened, then reads or uploads. The member's own choice of host, and it applies even where the build set IPFS reading to `off`. | The member's setting |
| An endpoint the member saves | If the member sets their own RPC endpoint | The member's setting |
| `connect.trezor.io` | Only after the member turns Trezor on, then on each connect or sign | Off by default |

Nothing else is contacted. WalletConnect appears only when the build configures it. IPFS uploads
appear when the build configures an endpoint or the member names one. The edition has no FairWins
gateway.

A wallet asked to add the bundle's network is given the serving origin when that is https or http on
`localhost` or `127.0.0.1`. Otherwise it is given that network's public host, which the app names
before it asks the wallet. A wallet that already knows the network keeps whatever endpoint it has.
The app never asks a wallet to add or switch to any other network.

The bundle's content security policy is wider than this table. It always names the WalletConnect
relay, the Trezor frame and the public IPFS gateway, because it is fixed at build time and derived
from the platform's policy by removal. It also allows a connection to any https host, which is what
lets a member use their own node. The table says what the app does; the policy says what the
browser would permit.

## 7. What the host verifies

1. The tarball's SHA-256 equals the digest the host pinned.
2. `EDITION.json` ▸ `hostContract` is a version the host implements.
3. `networkId` is the chain the host runs.
4. Optional, at start: every file matches `FILES.sha256`.

A host that cannot verify the bundle does not serve it. The node runs without the app.

## 8. What this contract does not cover

- How the host packages the files (inside its own artifact, or beside it).
- An update channel. A new app version reaches a member through a new host release.
- Signing. The digest is pinned in the host's source, which is what the host's own release signs.
