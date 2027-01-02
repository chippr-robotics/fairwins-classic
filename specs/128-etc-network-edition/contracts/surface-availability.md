# Contract: surface availability

One table decides whether a feature exists on a chain. The menu, the drawer search index, the
router and deep-link handling read it. Nothing else decides.

## `config/surfaceAvailability.js`

```
SURFACE_NEEDS: { [featureId]: Need[] }
isSurfaceAvailable(featureId, chainId = getCurrentChainId()) -> boolean
whyAbsent(featureId, chainId) -> 'not-in-edition' | 'not-on-network' | 'no-gateway' | null
```

`isSurfaceAvailable` is about one chain. The menu, search, router and deep links ask a different
question, about the build:

```
isSurfaceOffered(featureId) -> boolean
whyNotOffered(featureId)    -> the same reasons, or null
unavailableSurfacePolicy()  -> 'disclose' | 'hide'   (manifest settings.unavailableSurfaces)
```

A feature the tenant has not enabled is never offered. Under `hide`, neither is a surface that is
available on no network of the build's cohort. Under `disclose` (the default tenant) every enabled
surface is offered and says in place where it is missing, as it always has (research R11).

An id with no row throws. "Unknown" must not read as "available".

## The table

| Feature id | Needs | Mordor 63 today | Ethereum Classic 61 today |
|---|---|---|---|
| `wagers` | contract `wagerRegistry` | available | absent |
| `wager-create` (under `wagers`) | somewhere to put encrypted terms (`inline-terms.md`), contract `wagerRegistry` | available | absent |
| `pools` | contract `wagerPoolFactory` | available | absent |
| `funding-pools` (under `pools`) | contract `fundingPoolFactory` | absent | absent |
| `membership` | homeContract `membershipManager` | available | absent |
| `swap` | capability `dex` | absent until addresses are set (R7) | available |
| `wrap` (no feature switch) | wrapped native resolvable | available | available |
| `bridge` | capability `bridge` and contract `bridgeRouter` | absent | absent |
| `earn` | capability `earn` | absent | absent |
| `staking` | capability `staking` | absent | absent |
| `protect` | contract `safeProposalHub` | available | available |
| `miniapps` | IPFS reading on, homeContract `miniAppRegistry` | available | absent |
| `token-mint` | `miniapps` and contract `tokenFactory` | available | absent |
| `clearpath` | `miniapps` and capability `clearpath` | available | absent |
| `hashperp` | `swap` enabled, contracts `hashPerp` and `hashPerpAccountFactory` | available | absent |
| `callsigns` | contract `callsignRegistry` | absent | absent |
| `predict` | capability `predict` and gateway | absent | absent |
| `collect` | capability `collectibles` and gateway | absent | absent |
| `perps` | gateway and a venue in the cohort | absent | absent |
| `bitcoin` | nonEvm `bitcoin`, passkey session, gateway | absent | absent |
| `cross-chain-recovery` | nonEvm `solana` | absent | absent |
| `recovery` | none | available | available |
| `backup` (under `recovery`) | IPFS reading on, IPFS upload, homeContract `backupPointerRegistry` | with an upload endpoint | absent |
| `assistant` | gateway, or `assistant-byok` enabled | per deployment | per deployment |
| `news` | gateway | per deployment | per deployment |
| `assistant-byok` | `assistant` enabled | not in the edition | not in the edition |
| `node-console` | the build reads the chain from the origin that served it (`same-origin`, spec 129) | in a copy a node serves | in a copy a node serves |
| `passkey-signup` | `isPasskeySupported(chain)` | absent | absent |
| `passkey-recovery` (under `recovery`) | `isPasskeySupported(chain)` | absent | absent |

"Available" in the two right-hand columns assumes the `classic` manifest enables the feature.

IPFS reading is on unless a deployment sets `VITE_IPFS_GATEWAY=off`, which removes `miniapps`,
`token-mint`, `clearpath` and `backup` for every tenant. It removes `wager-create` only for a tenant
with the built-in accounts, which never stores terms on the network. "With an upload endpoint"
applies to a tenant with `settings.serviceAccounts: "deployment"`, such as `classic`: the deployment
sets `VITE_IPFS_UPLOAD_API`. A tenant with the built-in accounts always has one.

## Rules

1. **Absence is total.** When `isSurfaceAvailable` is false, the menu entry, the search result, the
   route and the deep link are all gone. A followed link lands on the home screen with one notice
   built from `whyAbsent`.
2. **The record decides.** A contract need is met by `getContractAddressForChain` and by nothing
   else. A capability flag that disagrees with the record is a bug in the flag.
3. **No second matrix.** `NAV_FEATURE_IDS`, `destinationAvailability.js` and the route guards read
   this table. They do not restate it.
4. **Availability is not reachability.** An available surface whose read fails shows the existing
   unreadable state. It does not disappear.
5. **Changing chain re-evaluates.** In a one-network cohort this cannot happen; the rule is stated
   for the default tenant, where it can.
6. **Sub-surfaces** (funding pools, wrap, backup, membership purchase, passkey sign-up) are rows of
   their own, so a parent that is available does not imply them.

## Routes that gain a guard

`/pools/:address`, `/fund/:ref`, `/vouchers`, `/friend-market/accept`, `/apps/:slug`, and the
`/wallet?tab=` values `earn`, `custody`, `security`, `predict`, `collectibles`, `apps`, `assistant`.

## Tests

- Table-driven: for each row, a recorded and an unrecorded chain.
- Every id in `tenants/features.json` has a row (a feature with no row fails the test).
- Every guarded route redirects when its feature is absent, under an injected manifest.
