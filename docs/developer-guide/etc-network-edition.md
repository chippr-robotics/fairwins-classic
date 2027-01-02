# The Ethereum Classic edition

FairWins Classic is the tenant `classic`: the app bounded to Ethereum Classic (61) and Mordor (63),
built as one static bundle per network, each bound to that network alone, which a node serves beside
its JSON-RPC endpoint. This page says how the
edition differs from the default tenant, what a build contacts, and how a release is cut. The
requirements are in `specs/128-etc-network-edition/`.

For how this repository relates to the platform, see [`classic-fork.md`](./classic-fork.md).

## Where the differences live

The edition is the platform's code with a different tenant manifest. No module asks which tenant
the build is. Each difference is a manifest setting that the default tenant does not state.

| Setting in `tenants/classic/manifest.json` | Effect | Read through |
| :-- | :-- | :-- |
| `settings.chains` | Every network not listed is deleted from `NETWORKS` once, at module load. `home` is where membership and backup pointers live. | `config/networkBound.js` |
| `settings.bundle: "per-network"` | Each build reads, lists and signs for the one network it is built for (`VITE_NETWORK_ID`), and no other. | `config/networkBound.js`, `config/bundle.js` |
| `settings.unavailableSurfaces: "hide"` | A surface with no deployment on the build's cohort is absent from the menu, search, routes and deep links. | `config/surfaceAvailability.js#isSurfaceOffered` |
| `settings.serviceAccounts: "deployment"` | Nothing uses an account FairWins holds with a third party. WalletConnect and IPFS uploads exist only when the deployment configures its own. | `config/externalServices.js` |
| `settings.venueLinks: "hide"` | No link leaves the app for a trading venue. Explorer, legal and support links stay. | `config/externalServices.js#linkOutAllowed` |
| `settings.trezor: "opt-in"` | Trezor is off until the member turns it on in Protect, because its connect frame loads from `connect.trezor.io`. | `lib/hardware/trezorOptIn.js` |

Rules for a change:

- Put a new difference in the manifest and read it through one of the modules above.
- The default tenant must behave as before. `src/test/edition/defaultTenantUnchanged.test.js` and
  the byte-identical nginx files check this.
- Prefer a new file to an edit of a platform file. The upstream sync then merges without conflict.
- Edition tests load the real manifest through `src/test/edition/editionHarness.js`.

## One bundle, one network

The tenant lists two networks; each bundle holds one of them. The narrowing is made once, in
`applyNetworkBound`, so every roster, home and wallet chain follows from the map. The other cohort is
empty: there is no cohort switch, no "testnet tokens" choice, and no mention of the sibling except
when something outside the app names it.

A chain id that arrives from data is refused by name, never re-aimed at this network. The sentence
comes from `config/bundle.js#otherNetworkRefusal`.

| Path | Refused in |
| :-- | :-- |
| Scanned payment request (`@63`) | `components/fairwins/PayPanel.jsx` |
| Scanned address in any other field (`@63`, `?chain=63`, `etcm:0x…`) | `lib/addressBook/scanNetwork.js`, said under the field |
| Wager, pool or funding-pool link `?chain=` | `components/routing/SurfaceRoute.jsx` |
| Open-challenge link or scanned wager link | `components/fairwins/HomeScreen.jsx`, `components/fairwins/WagerActions.jsx` |
| Unlock, device-connect or move-funds step opened with the wallet elsewhere | `components/account/LegacyUnlockDialog.jsx`, `components/account/HardwareConnectDialog.jsx`, `components/account/LegacyKeyRecoveryPanel.jsx` |
| Membership purchase with the wallet moved mid-purchase | `components/ui/PremiumPurchaseModal.jsx` signs with the wallet context's signer |
| Payment link `?chain=` | `components/fairwins/HomeScreen.jsx` |
| Any network switch, hence `wallet_addEthereumChain` | `lib/network/useDisclosedSwitchChain.js`, `contexts/WalletContext.jsx#switchNetwork` |
| Wallet transaction or typed data, and `sendCalls` | `lib/network/bundleSigner.js`, `contexts/WalletContext.jsx` |
| An admin-console proposal on the Safe that names, or is hashed for, another network | `lib/admin/safeProposingSigner.js`, before the simulation. Approve, execute and cancel go through the owner's signer, which refuses |
| A Predict order (Polygon only; the edition does not offer Predict) | `lib/predict/tradeSigner.js`, before the tap; `bundleAccount` in `hooks/usePredictTrade.js`, on the typed data |
| A vault proposal payload link (no screen reads one today) | `lib/custody/proposalHub.js#parsePayloadLink` |
| Opening a recovered or hardware account | `lib/recovery/legacyKeys.js`, `lib/hardware/connectAccount.js`, `lib/chains/localKeySigner.js` |
| What a recovered key, a challenge code or a device signs | `bundleAccount` in `lib/network/bundleSigner.js`, `lib/hardware/hardwareSigner.js` |
| A transaction that names another network, or a chain id that is not a number | `namedNetworkRefusal` in `config/bundle.js`, asked by `sendTransaction` in `lib/network/bundleSigner.js`, `lib/chains/localKeySigner.js` and `lib/hardware/hardwareSigner.js`, and by `sendCalls` |
| An API key or an assistant session (typed data that names no network) | `signedNetworkRefusal` in `lib/network/bundleSigner.js`, asked by all four signers: wallet, held key, device and passkey (`lib/passkey/intentSigner.js`). A release bundle offers neither control: the build script passes no relayer URL and the manifest has no `assistant-byok`. A classic build given `VITE_RELAYER_URL` by hand offers the assistant and still signs no grant |
| Pasted vault address with a network prefix, known to the app or not | `hooks/useCustodyVaults.js` |
| Vault creation or deployment | `lib/custody/vaultDeployment.js#buildDeploymentPlan`, `lib/custody/safeVault.js#buildCreateVaultCalldata` |
| Signed-message document | `components/custody/VerifyMessageForm.jsx` (not adopted; the offline check still runs) |

The signing checks read the payload, not an argument beside it. Typed data with no chain id, or with
one written as a string (viem leaves it out of the hashed domain), is refused, and so is a
transaction a device would sign with no chain id: each would be valid on any network.

Passkey recovery and the bundle's own address:

| What | Where |
| :-- | :-- |
| "Recover a passkey account", its search result and the "Lost your passkey?" link are absent on 61 and 63. Neither network has a bundler, so the member would pay a fee to add a passkey that cannot send. Recovery of an old key or word list stays. | `passkey-recovery` in `config/surfaceAvailability.js` |
| If a bundle's network gains a bundler, the host that recovery tells the member to open is the one that served the page. A node serves the bundle from its own address, not the manifest's `appUrl`. | `servedHost` in `config/bundle.js`, read by `components/account/RecoverAccountPanel.jsx` |

Records saved for the other network (vault references, address-book addresses) are kept and not
shown. "Remove from Protect" removes only this network's reference. A vault creation record names no
network and replays to the same address in either bundle, but a vault known only on the other network
is not listed, so this bundle does not offer to deploy it here.

A personal message signature carries no network and is not refused. Links are covered under
[Links](#links-in-a-single-network-bundle).

## What the edition offers

With nothing configured at build time:

| Network | Surfaces |
| :-- | :-- |
| Ethereum Classic (61) | Payments, Protect, Recovery, Swap, Wrap |
| Mordor (63) | The above without Swap, plus Wagers, Wager pools, Membership, Hashprice, Apps (Token Mint, ClearPath) |

A bundle built for a node to serve (`--rpc same-origin`) also has the **node console** (`/node`,
spec 129): Mining and Node, which read and change the node itself. See
[Node operator apps](node-operator-apps.md). In such a copy the Apps packages start only while
the serving listener answers nothing beyond the public namespaces.

Swap on Mordor stays absent until each ETCswap address there is confirmed by an on-chain read
(task T045).

## What needs more than a node

| Feature | Needs | Without it |
| :-- | :-- | :-- |
| Mini-app packages; wager terms stored on IPFS | An IPFS gateway for reads. The default is the public gateway; `VITE_IPFS_GATEWAY` or the member names another, and `off` disables reads. | With `off`: the feature says IPFS reading is turned off |
| Encrypted backup | An upload endpoint: `VITE_IPFS_UPLOAD_API`, which must speak Pinata's `pinJSONToIPFS` and hold its own credential (none is compiled in), or one the member names (below) | Backup is not offered. Wager terms never need one: they are stored on the network (below). |
| WalletConnect | `VITE_WALLETCONNECT_PROJECT_ID` | Browser wallets, hardware wallets and recovered accounts only |
| Gasless actions, passkey accounts | A relayer and a bundler. The edition has no gateway, and no bundler exists for 61 or 63. | The member submits and pays the network fee |

## IPFS: what the host sets and what the member sets

Network settings has an IPFS section below the networks, in a tenant with
`serviceAccounts: "deployment"` (`memberIpfsSettingsOffered()`). The default tenant does not show
it and ignores a stored value. Each setting is resolved in `config/externalServices.js`, in this
order: **the member's setting, then the build setting, then the built-in default**.

| | Host operator, at build time | Member, on their device |
| :-- | :-- | :-- |
| Gateway for reads | `VITE_IPFS_GATEWAY` (a URL, or `off`); unset is the public gateway | App default, a gateway they name, or off. A member may name one where the build says `off`. |
| Mini-app package gateway | `VITE_MINIAPP_GATEWAY` | A gateway the member names replaces it |
| Upload endpoint | `VITE_IPFS_UPLOAD_API` (`pinJSONToIPFS`, no credential sent); unset is none | App default, an endpoint they name, or off |
| API type and credential | Not settable: a proxy holds its own | Pinning service or IPFS node; bearer token or a named header |

Rules:

- A named address is https, or http on `localhost` or `127.0.0.1`. `http://[::1]` is refused: a
  content security policy cannot name an IPv6 address, so the browser would block it. An address
  with `?`, `#` or a user name is refused.
- The setting is kept in `fw_global_prefs.ipfs_services`, needs no wallet, and is not in
  `lib/backup/syncedObjects.js`. The credential goes in a request header to that address only. A
  redirect on an upload is an error.
- A gateway is probed with the identity CID `bafkqablimvwgy3y`, whose content (`hello`) is in the
  CID. A 2xx with other content is refused. No answer, or another status (a 404 included: some
  gateways serve only what they hold), saves with the failure shown.
- A node is probed with `POST /api/v0/version`. A pinning service has no request that tests it
  without uploading, so the app says only that the address answers.
- A change takes effect at once. The menu is built when the app loads, so turning IPFS reading off
  or on says to reload.
- The returned CID is checked for its format, not against the uploaded bytes. Reads are not checked
  against the CID either, except mini-app packages (spec 073).
- What a member uploads is only as available as where they put it. Terms of a wager pinned to a
  node that is offline cannot be read by the other side.

### A local kubo node

The gateway is `http://127.0.0.1:8080` (at `localhost`, kubo redirects to a subdomain address the
policy does not admit). The upload address is `http://127.0.0.1:5001` with API type IPFS node. A
browser may call the API only after the node allows the app's address; run these with the address
the app is served from, then restart the node:

```bash
ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["http://127.0.0.1:8545"]'
ipfs config --json API.HTTPHeaders.Access-Control-Allow-Methods '["POST"]'
```

The node API controls the whole node. Do not open its port to a network.

## The address book in a single-network bundle

- Lists, counts, badges, search, pickers, the edit form, name lookups and import conflicts cover
  only the rows for this network. A contact with no such row is not listed.
- Saving a contact puts the other rows back as they were. A new row is filed under this network,
  whatever network the wallet is on.
- **Delete contact** removes the rows you can see. A contact that also holds rows for the other
  network keeps them, under the same name, and is no longer listed.
- An import adds rows for either network. A conflict on a hidden row is not asked about, and the
  saved row stays.
- The export file is the whole book, hidden rows included.
- The screening explainer and the in-progress line describe the lists this build's roster holds
  (`components/ui/screeningRoster.js`): none on 61, the FairWins guard alone on 63.

## Links in a single-network bundle

A single-network bundle puts `chain=<id>` on the links it makes: a wager's accept link, an
open-challenge or wager-pool phrase link (`/app?oc=take&code=…`) and a funding-pool link
(`/fund/…`). A bundle opening a link that names another network refuses it by name, because the
same id means something else there. A link without `chain=` is read as before: links made earlier,
links typed by hand, a copied address-bar URL of a pool page, and the four words on their own carry
no network. The default tenant's links are unchanged.

## No gateway

The edition has no FairWins gateway, relayer, bundler or paymaster. `VITE_RELAYER_URL` and
`VITE_CHALLENGE_SITEKEY` are not edition settings, so `build:edition` blanks them and a release
refuses a value. Each module that reads one of these is absent or silent when it is unset:

| Variable | Readers | With it unset |
| :-- | :-- | :-- |
| `VITE_RELAYER_URL` | `lib/relay/intentClient.js`, `hooks/useGatewayStatus.js`, and the Predict, Collect, perps, news and Bitcoin clients | No request and no probe. A relayable action is self-submitted with no relay signature asked for. The surfaces behind the gateway are not offered on 61 or 63. |
| `VITE_BITCOIN_GATEWAY_URL` | `lib/bitcoin/gatewayClient.js` | Bitcoin is outside the tenant's network bound |
| `VITE_BUNDLER_URLS_*`, paymaster variables | `config/passkeySupport.js`, `lib/passkey/bundlerTransport.js` | No passkey rail is offered and no bundler or paymaster is called |

`src/test/edition/rpcOnlyRequests.test.jsx` asserts these on the requests made. A wager linked to a
Polymarket market is not looked up by a build without Predict.

## Wager terms on the network

A build with `serviceAccounts: "deployment"` stores a wager's encrypted terms in the wager itself,
whether or not an upload endpoint is set. Terms belong to both parties, and the other party must be
able to read them with nothing but an RPC endpoint; an upload to one party's own node or pinning
account cannot promise that. An upload endpoint serves what is the member's alone (a data backup). The reference is `encrypted:inline:v1:` followed by the packed envelope.

- The typed description is limited to 280 UTF-8 bytes and the whole reference to 1,400 characters.
- The form says before signing that the terms are stored permanently and cannot be removed.
- Cost is about 720 gas per character of reference.
- The default tenant reads these references and never writes one.

The reader has three outcomes: plain text, an envelope, or unreadable. Anything shaped like an
envelope that cannot be opened is unreadable; it is never shown as text. Decrypted text passes
through `utils/termsBody.js#readTermsBody` before it is rendered. Format:
`specs/128-etc-network-edition/contracts/inline-terms.md`.

## Same-origin RPC

A release bundle is built with `--rpc same-origin`. The app then reads the chain from the origin
that served it.

- `config/sameOriginRpc.js` resolves the setting once, after the `NETWORKS` literal.
- Before any other request the app asks the node for `eth_chainId` (`lib/network/nodeCheck.js`). A
  node on another chain gets that one request and no more, and the app says so.
- The node is asked again when the tab is shown again, and from "Try again" on the notice.
- The bundle holds its own network only. A "same-origin" build that holds a second one stops at load.
- A wallet asked to add the bundle's own network is given the serving origin when it is https or
  loopback http. Served over plain http from any other host, the wallet is given the network's
  public host, and the app names the host and asks before it asks the wallet. Every switch goes through
  `lib/network/useDisclosedSwitchChain.js`; `walletSwitchBoundary.test.js` fails on another caller.

The methods a node must serve are listed in the host contract, section 5.

## Building a bundle

```bash
npm run build:edition -- classic 61 --version 0.1.0 --rpc same-origin
npm run build:edition -- classic 63 --version 0.1.0 --rpc same-origin
npm run package:edition -- dist/edition/classic-61 dist/edition/classic-63
npm run test:edition
```

- `--rpc` takes `same-origin`, a URL, or `default` (the platform's public endpoints).
- A same-origin build ignores any `VITE_RPC_URL` and failover variable in the environment.
- Every `VITE_*` value Vite sees is compiled into a bundle, used or not. `build:edition` therefore
  passes on only the settings listed in `SETTINGS` (`scripts/edition/build-edition.js`): the IPFS,
  WalletConnect and app URL settings, and the ETC and Mordor token and swap
  addresses. With `--rpc default` the ETC and Mordor RPC variables too. Any other name in the
  shell or `frontend/.env*` is blanked and listed, and `--release` refuses it. `EDITION.json` ▸
  `inputs` names the settings taken. Add a new setting to `SETTINGS`, never a credential.
- The bundle's content security policy is derived from `frontend/nginx.conf` by removal
  (`scripts/edition/editionCsp.js`). It is never widened by hand.
- The bundle check refuses a cross-origin script or stylesheet in `index.html`, a policy that
  differs between the meta tag and `HEADERS.json`, and a same-origin bundle that lacks the resolver.
- Two builds of one commit on one machine give byte-identical tarballs.

CI builds, packages and verifies both bundles on every pull request (`edition-build.yml`).

## Cutting a release

1. Actions ▸ Edition Release ▸ Run workflow, on `main`, with a version. `dry_run` defaults to true
   and publishes nothing.
2. A real run needs approval on the `edition-release` environment.
3. The run builds both bundles, verifies them, attests them, creates a draft release, downloads
   the assets back and compares them, then publishes. Publishing creates the tag
   `classic-vX.Y.Z` on the built commit.

A release is refused when the tree has uncommitted changes, the tenant is not `lifecycle: live`,
the version is missing or not greater than the last, or the commit is not on `main`.

The tenant is `lifecycle: draft` today, so no release can be cut until that is changed.

## What a host does

`specs/128-etc-network-edition/contracts/host-contract.md` is the contract with a host such as
fukuii: what a release publishes, how the bundle is served, the headers, the JSON-RPC methods, what
the app contacts, and what the host verifies.

## What a stock fukuii does not yet do

It does not serve the bundle, and it answers HTTP 403 to any request that carries an `Origin`
header, its own origin included (measured on nightly `9b5d7678`). A browser sends that header on
every `POST`. Until the node does both, a host in front of it serves the files and passes requests
through without the header, **after checking `Host` and `Origin` against its own configured
origins** (host contract, section 5): a host that only drops the header lets a DNS-rebound page
reach the node.

## Not yet verified

- The release workflow has not run in Actions.
- No real wallet, Trezor, fukuii node or Mordor transaction has been exercised.
- Byte-identical builds were measured on one machine.
- Cypress specs 60 to 62 cover the edition (`npm run test:e2e:classic:61` or `:63` in `frontend/`); they run against a
  dev server and a stand-in node, not the built bundle, and membership purchase is not covered (T054).
