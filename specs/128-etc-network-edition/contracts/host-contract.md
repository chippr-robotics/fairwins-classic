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
  "gatewayConfigured": false,
  "inputs": ["VITE_IPFS_GATEWAY"],
  "connectSrc": ["'self'", "https:", "http://localhost:*", "http://127.0.0.1:*"]
}
```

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
  chain 61 or 63.
- No CORS entry is needed: the app and the endpoint share an origin.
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
| An IPFS gateway or upload endpoint the member names | Only if the member names one in Network settings: a test request when saved and when the panel is opened, then reads or uploads. The member's own choice of host. | The member's setting |
| An endpoint the member saves | If the member sets their own RPC endpoint | The member's setting |
| `connect.trezor.io` | Only after the member turns Trezor on, then on each connect or sign | Off by default |
| The other network's public host | Never by the app. A bundle for one network has no default endpoint for the other and reads it only through an endpoint the member saves. A WALLET asked to add the other network is given its public host (`rpc.mordor.etccooperative.org` from a 61 bundle, `etc.etcdesktop.com` from a 63 bundle), and the app names that host and waits for the member to continue before it asks the wallet. | The member does not switch |

Nothing else is contacted. WalletConnect and a FairWins gateway appear only when the build
configures them. IPFS uploads appear when the build configures an endpoint or the member names one.

A wallet asked to add the bundle's own network is given the serving origin when that is https or
http on `localhost` or `127.0.0.1`. Otherwise it is given the network's public host, which the app
names. A wallet that already knows the network keeps whatever endpoint it has.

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
