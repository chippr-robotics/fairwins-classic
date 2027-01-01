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
| Payment link `?chain=` | `components/fairwins/HomeScreen.jsx` |
| Any network switch, hence `wallet_addEthereumChain` | `lib/network/useDisclosedSwitchChain.js`, `contexts/WalletContext.jsx#switchNetwork` |
| Wallet transaction or typed data, and `sendCalls` | `lib/network/bundleSigner.js`, `contexts/WalletContext.jsx` |
| Unlocked recovered account, hardware account | `lib/chains/localKeySigner.js`, `lib/hardware/connectAccount.js` |
| Pasted vault address with a network prefix | `hooks/useCustodyVaults.js` |
| Signed-message document | `components/custody/VerifyMessageForm.jsx` (not adopted; the offline check still runs) |

Records saved for the other network (vault references, address-book addresses) are kept and not
shown. A personal message signature carries no network and is not refused. Open-challenge and wager
links carry no network, so the app cannot tell which one they were made on.

## What the edition offers

With nothing configured at build time:

| Network | Surfaces |
| :-- | :-- |
| Ethereum Classic (61) | Payments, Protect, Recovery, Swap, Wrap |
| Mordor (63) | The above without Swap, plus Wagers, Wager pools, Funding pools, Membership, Hashprice, Apps (Token Mint, ClearPath) |

Swap on Mordor stays absent until each ETCswap address there is confirmed by an on-chain read
(task T045).

## What needs more than a node

| Feature | Needs | Without it |
| :-- | :-- | :-- |
| Mini-app packages; wager terms stored on IPFS | An IPFS gateway for reads. The default is the public gateway; `VITE_IPFS_GATEWAY` names another, and `off` disables reads. | With `off`: the feature says IPFS reading is turned off |
| Encrypted backup; wager terms longer than 280 bytes | An upload endpoint: `VITE_IPFS_UPLOAD_API`, which must speak Pinata's `pinJSONToIPFS` and hold its own credential (none is compiled in) | Backup is not offered. Wager terms are stored on the network instead (below). |
| WalletConnect | `VITE_WALLETCONNECT_PROJECT_ID` | Browser wallets, hardware wallets and recovered accounts only |
| Gasless actions, passkey accounts | A relayer and a bundler. The edition has no gateway, and no bundler exists for 61 or 63. | The member submits and pays the network fee |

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

A build with `serviceAccounts: "deployment"` and no upload endpoint stores a wager's encrypted
terms in the wager itself. The reference is `encrypted:inline:v1:` followed by the packed envelope.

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

## Not yet verified

- The release workflow has not run in Actions.
- No real wallet, Trezor, fukuii node or Mordor transaction has been exercised.
- Byte-identical builds were measured on one machine.
- The edition has no Cypress coverage (slice 5).
