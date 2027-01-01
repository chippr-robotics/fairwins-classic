# FairWins Classic

The Ethereum Classic edition of FairWins: a self-custody web app that an Ethereum Classic node
serves beside its own JSON-RPC endpoint. A member opens the node's address in a browser and the app
reads the chain from the node that served it. It needs no other server.

> **Status: unreleased.** No `classic-v*` release has been cut, and the tenant is `lifecycle: draft`,
> which the release workflow refuses. Nothing here has been exercised against a real wallet, a
> hardware device, a fukuii node or a live Mordor transaction. See
> [Not yet verified](docs/developer-guide/etc-network-edition.md#not-yet-verified).

## What it is

- **One static bundle per network.** A bundle is built for Ethereum Classic (chain 61) or for Mordor
  (chain 63), and it lists, reads and signs for that network only. A link, a scanned request or a
  saved record that names the other network is refused by name, never re-aimed.
- **Served by the node.** On the node's JSON-RPC port, `GET` serves the app and `POST /` stays
  JSON-RPC. Before anything else the app asks `eth_chainId`; a node on another chain gets that one
  request and no more.
- **No FairWins server.** There is no gateway, relayer, bundler, paymaster or indexer. Every number
  on screen is a chain read through the node.
- **The member is the only signer.** Every transaction is sent from the member's own wallet, a
  hardware device or a recovered account, and pays the network fee in ETC.
- **No third-party account compiled in.** Nothing uses an account FairWins holds with another
  service. Where a feature needs one (an IPFS upload endpoint, WalletConnect), the host operator or
  the member supplies it, or the feature is absent.

## What a bundle offers

With nothing configured at build time:

| Network | Surfaces |
| :-- | :-- |
| Ethereum Classic (61) | Payments, Protect (multisig vaults, message signing, hardware accounts), Recovery, Swap, Wrap |
| Mordor (63) | The above without Swap, plus Wagers, Wager pools, Membership, Hashprice, Apps (Token Mint, ClearPath) |

A surface with no deployment on the bundle's network is absent from the menu, search, routes and
deep links. It is not shown disabled.

Not offered, and why:

| | Reason |
| :-- | :-- |
| Swap on Mordor | Each ETCswap address there must first be confirmed by an on-chain read |
| Bridges | None meets the admission rules today: [survey](docs/research/etc-bridges.md) |
| Lending | An oracle-priced market cannot be admitted at current liquidity: [survey](docs/research/etc-lending.md) |
| Passkey accounts, gasless actions | No bundler exists for 61 or 63, and the edition has no relayer |
| Prediction markets, perps, NFTs, Bitcoin, the assistant | They run on other networks or behind the platform's gateway |

Wager terms are stored encrypted in the wager itself, limited to 280 bytes of text, so the other
party can read them with nothing but an RPC endpoint.

## What the app contacts

| Destination | When | Off switch |
| :-- | :-- | :-- |
| The node that served it | Every chain read and every transaction | None |
| A public IPFS gateway | Mordor only: loading a mini-app package, or terms another build stored on IPFS. Package bytes are checked against the chain. | The member names their own gateway or turns IPFS reading off |
| An IPFS gateway or upload endpoint the member names | Only after the member sets one in Network settings | The member's setting |
| An RPC endpoint the member saves | Only after the member sets one | The member's setting |
| `connect.trezor.io` | Only after the member turns Trezor on | Off by default |

Nothing else is contacted. WalletConnect appears only when a build configures its own project id.
The bundle's content security policy is wider than this table; the
[host contract](specs/128-etc-network-edition/contracts/host-contract.md) says why.

## How it reaches a member

A release publishes one tarball per network and a `SHA256SUMS` file. A host pins a tarball by
version and digest when the host itself is built, verifies it, and serves it from the JSON-RPC
listener. There is no run-time download and no update channel: a new app version reaches a member
through a new host release.

The expected host is [fukuii](https://github.com/chippr-robotics/fukuii), the Ethereum Classic
client. Host support there is not built yet. Nothing in the contract is specific to one client: any
server that meets it can serve the bundle.

- [Host contract, version 1](specs/128-etc-network-edition/contracts/host-contract.md): what a
  release publishes, the serving rules, the headers, the JSON-RPC methods the app needs, and what a
  host verifies.
- Releases are tagged `classic-vMAJOR.MINOR.PATCH` and cut by hand (Actions ▸ Edition Release). Each
  bundle records the platform version it was built on. `v*` tags in this repository belong to the
  platform.

## Build a bundle

Node 22 or later.

```bash
npm ci
npm run build:edition -- classic 61 --version 0.1.0 --rpc same-origin
npm run build:edition -- classic 63 --version 0.1.0 --rpc same-origin
npm run package:edition -- dist/edition/classic-61 dist/edition/classic-63
npm run test:edition
```

- `--rpc same-origin` is what a release uses. `--rpc <url>` or `--rpc default` builds a bundle that
  reads from a named endpoint, for a static host that is not a node.
- Every `VITE_*` value the build sees is compiled into the bundle, so `build:edition` passes on only
  the settings it lists and blanks the rest. Never put a credential in one.
- Two builds of one commit on one machine give byte-identical tarballs.

To look at a bundle without a node, build it with `--rpc <url>` naming an RPC endpoint for that
network and serve `dist/edition/classic-<id>` with any static file server. The `dev:classic:61` and
`dev:classic:63` scripts in `frontend/` start a dev server that expects a node at its own origin;
the Cypress specs use them with a stand-in (`npm run test:e2e:classic:61` or `:63`).

## Relation to the platform

This repository is a fork of
[`chippr-robotics/fairwins-platform`](https://github.com/chippr-robotics/fairwins-platform), the
multi-network FairWins product, and is kept as close to it as possible. The edition is the
platform's code under a different tenant manifest (`tenants/classic/manifest.json`); no module asks
which tenant the build is.

| | Platform | This repository |
| :-- | :-- | :-- |
| Product | FairWins, many networks, hosted at fairwins.app | FairWins Classic, one network per bundle, served by a node |
| Trunk | `staging`, promoted to `main` | `main`; `staging` only mirrors the platform's |
| Releases | `v*`, from the release train | `classic-v*`, by manual dispatch |
| Backend | Relay gateway, bundler, paymaster, subgraph | None |

The whole platform tree is present here (contracts, services, infrastructure, every tenant),
because a fork that deleted it could not take the platform's changes. The edition builds from the
`classic` tenant and uses none of the services.

- A change that is not specific to this edition goes to the platform first and returns through the
  `staging` sync.
- Spec numbers and work claims are made in the platform, which shares both namespaces with this
  repository.
- Issues are off here. Use the platform's tracker.

Details: [Working in the fork](docs/developer-guide/classic-fork.md).

## Where things are

| Path | What |
| :-- | :-- |
| `tenants/classic/manifest.json` | The edition: identity, network bound, and every setting that makes it differ |
| `specs/128-etc-network-edition/` | Requirements, plan, tasks, the host contract and the on-chain terms format |
| `docs/developer-guide/etc-network-edition.md` | How the edition differs, what a build contacts, how a release is cut |
| `scripts/edition/` | Build, package and verify a bundle; derive its content security policy |
| `frontend/src/config/networkBound.js`, `bundle.js`, `surfaceAvailability.js`, `externalServices.js`, `sameOriginRpc.js` | The seams the manifest settings are read through |
| `frontend/src/test/edition/`, `frontend/cypress/e2e/fast/6*-classic-edition-*.cy.js` | Edition tests |
| `.github/workflows/edition-build.yml`, `edition-release.yml` | Build and verify on every pull request; cut a release |
| `deployments/etc-chain61-v2.json`, `mordor-chain63-v2.json` | Recorded contract addresses on the two networks |
| `docs/research/etc-bridges.md`, `etc-lending.md` | Surveys behind what is not offered |

## Development

```bash
npm ci
npm run check:deps          # says whether the install is sound
npm run tenants:validate    # tenant manifests
npm run test:edition        # bundle tooling
cd frontend && npx vitest run src/test/edition    # scope frontend runs; the whole suite is for CI
```

Work is spec-driven ([Spec Kit](https://github.com/github/spec-kit)); the standards are in
`.specify/memory/constitution.md` and the agent guide is [CLAUDE.md](CLAUDE.md). Two rules matter
most here: the default tenant must behave exactly as before, and a difference belongs in the
manifest, read through one of the seams above.

## Assurance status

**Nothing here has been audited by a third party.** No external firm has reviewed the contracts the
edition calls, the app, or the bundle tooling, and no audit report exists. Anyone deciding whether
to put funds at risk should weigh that directly.

- The Hashprice market on Mordor fronts HashPerp, which is research code and likewise not audited.
- What does exist is the platform's: internal review of every contract change, Slither and Medusa
  in CI, a storage-layout gate on upgrades, a byte-level bytecode diff, and an on-chain money-path
  test suite. None of that is independent.
- The edition adds checks on the bundle: the content security policy is derived from the
  platform's by removal, a build that would ship a stray setting is refused for a release, and a
  host verifies the tarball's digest before serving it.
- Mentions of audits elsewhere in this repository refer to other projects' audits of their own
  code (OpenZeppelin, Safe and the like), not to this one.

## License

Apache License 2.0.

## Security

Report a security concern to security@fairwins.app.
