# Contract: network bound and edition home

The interface between the tenant manifest and every part of the product that names a network.

## `config/networkBound.js` (pure, no imports from `networks.js`)

```
boundChainIds(manifest) -> Set<number>
  mainnet ∪ testnet of manifest.settings.chains.

applyNetworkBound(networks, manifest) -> networks
  Deletes every entry whose id is not in boundChainIds(manifest). Mutates and returns the same
  object, so the `const NETWORKS = { … }` literal keeps its name and shape.
  Throws when the result is empty.

homeChainId(manifest, cohort) -> number | undefined
  manifest.settings.chains.home?.[cohort].
```

Rules:

1. `NETWORKS` is narrowed exactly once, at module load of `config/networks.js`, before any export
   is read.
2. After narrowing, a chain outside the bound is indistinguishable from a chain the product never
   declared: `isSupportedChainId` is false and `NETWORKS[id]` is `undefined`.
3. No function in `networks.js` listed in `COHORT_FUNCTIONS` of
   `scripts/release/check-promotion-config.js` changes its body.
4. Any table that lists chains and does not derive from `NETWORKS` filters through
   `isSupportedChainId`: `wagmi.js#chains`, the contract maps in `config/contracts.js`, the curated
   asset registry, `MULTICALL3_CHAIN_IDS`, the gateway-facing chain lists in the client.
5. `getNetwork(chainId)` keeps its fallback to the current chain. Custody code keeps using strict
   `NETWORKS[chainId]` lookups.

## Wallet on a chain outside the bound

- Treated as an unsupported network, by the path that already handles an unknown chain.
- The notice names the edition's network for the build and offers the switch to it. The target is
  `getCurrentChainId()`, not `PRIMARY_CHAIN_ID`, so a testnet build offers Mordor.
- No read is issued against the wallet's chain.

## Build

```
VITE_TENANT_ID=classic VITE_NETWORK_ID=61   # mainnet build
VITE_TENANT_ID=classic VITE_NETWORK_ID=63   # testnet build
```

- `VITE_NETWORK_ID` outside the tenant's bound fails the build.
- `NETWORK_CONFIG` in `config/contracts.js` is built from `NETWORKS[ACTIVE_CHAIN_ID]`. There is no
  fallback to another chain's name, RPC or explorer.

## Must-fail fixtures (validator)

| Manifest | Expected |
|---|---|
| `mainnet: [61]`, no `home` | error: a tenant without 137 must state `home.mainnet` |
| `home.mainnet: 137`, `mainnet: [61]` | error: home not in the list |
| `home.testnet: 61` | error: home in the wrong cohort |
| `mainnet: []`, `lifecycle: live` | error: empty bound |
| `mainnet: [999]` | error: unknown chain (exists today) |

## Invariants tested

- Default tenant: `Object.keys(NETWORKS)` after narrowing equals the declared set.
- `classic`, `VITE_NETWORK_ID=61`: `cohortChainIds()` is `[61]`; `membershipChainId()` is 61;
  `miniAppChainId()` is 61; `screeningChainIds()` is `[61]`; wagmi `chains` is `[61, 63]`.
- `classic`, `VITE_NETWORK_ID=63`: the same with 63.
