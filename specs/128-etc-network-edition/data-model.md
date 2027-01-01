# Data Model: ETC network edition

No on-chain state and no stored member data is added. The entities are build-time configuration and
derived values.

## Tenant manifest additions

`tenants/<id>/manifest.json`, `settings.chains`:

| Field | Type | Required | Rule |
|---|---|---|---|
| `mainnet` | integer[] | yes (exists) | Every id is a known mainnet chain. Now also the roster the build uses. |
| `testnet` | integer[] | yes (exists) | Every id is a known testnet chain. Now also the roster the build uses. |
| `home.mainnet` | integer | when `mainnet` lacks 137 | Must be listed in `mainnet`. |
| `home.testnet` | integer | when `testnet` lacks 80002 | Must be listed in `testnet`. |

Further rules (validator):

- A tenant with `lifecycle: live` must list at least one chain in each cohort it is built for. An
  empty list for the cohort being built fails the build (FR-003).
- `home` is immutable once any deployment record exists for the tenant, as `id` is.
- A tenant that states no `home` resolves 137 and 80002, and must list both.

`tenants/features.json` gains two ids: `perps`, `cross-chain-recovery`.

## Network bound (derived)

```
bound(manifest) = set(manifest.settings.chains.mainnet) ∪ set(manifest.settings.chains.testnet)
NETWORKS        = { id: entry | id ∈ declared networks ∧ id ∈ bound }
```

- Computed once at module load. Not stored, not switchable at run time.
- A manifest id with no declared network is a validator error, not a silent drop.
- `cohortChainIds()` is then `bound ∩ build cohort`, with no change to that function.

## Edition home (derived)

| Value | Source | `fairwins` | `classic` |
|---|---|---|---|
| `PRIMARY_CHAIN_ID` | `home.mainnet ?? 137` | 137 | 61 |
| `MAINNET_CHAIN_ID` | `home.mainnet ?? 137` | 137 | 61 |
| `TESTNET_CHAIN_ID` | `home.testnet ?? 80002` | 80002 | 63 |
| `membershipChainId()` | cohort pick of the two above | 137 / 80002 | 61 / 63 |
| `miniAppChainId()` | mainnet home, or 63 on testnet | 137 / 63 | 61 / 63 |
| backup pointer chain | env override, else mainnet home | 137 | 61 |

## Surface availability (derived)

```
isSurfaceAvailable(featureId, chainId) =
      tenant.settings.features includes featureId
  AND every need of featureId is met on chainId
```

A need is one of:

| Kind | Met when |
|---|---|
| `contract: <key>` | `getContractAddressForChain(key, chainId)` returns an address |
| `capability: <name>` | `NETWORKS[chainId].capabilities[name]` is true |
| `homeContract: <key>` | the contract is recorded on the edition home for the build's cohort |
| `gateway` | the build has a gateway URL |
| `nonEvm: <network>` | the tenant enables the switch that owns that network |

States: a surface is `available` or `absent`. There is no "present but disabled" state. A surface
that is available and whose read fails keeps the existing three-state read rules; availability says
nothing about reachability.

## `classic` tenant

| Field | Value |
|---|---|
| `id` | `classic` |
| `identity.displayName` | FairWins Classic |
| `identity.domains` | `classic.fairwins.app` |
| `lifecycle` | `draft` until S4, then `live` |
| `settings.chains` | mainnet `[61]`, testnet `[63]`, home `{61, 63}` |
| `settings.features` | wagers, pools, swap, protect, miniapps, clearpath, token-mint, recovery, hashperp, assistant, news |
| `contractSet.mode` | `shared` |
| `native` | absent (no native channel) |
| brand | the FairWins marks and theme tokens, unchanged |

Not enabled: predict, collect, earn, staking, bridge, callsigns, bitcoin, assistant-byok, perps,
cross-chain-recovery. `earn` and `bridge` are enabled by the specs that admit a protocol.

## Member records outside the bound

Vault references, address-book entries, legacy accounts and activity rows are keyed by chain id.
Records for a chain outside the bound are kept in storage and in backups and are filtered at read
time by `isSupportedChainId`. Nothing is migrated or deleted. A backup written by the edition
carries them through unchanged.
