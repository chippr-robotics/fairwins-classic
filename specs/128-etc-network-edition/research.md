# Research: ETC network edition

Code facts are from `origin/staging` at `b0e12285`, read on 2027-01-01. "Recorded" means present in
`deployments/`; no chain was read, because the session's network does not reach an ETC or Mordor RPC.

## R1. Where the network bound is applied

**Decision**: narrow `NETWORKS` in place, once, straight after its literal in `config/networks.js`,
by deleting the entries the tenant does not list. The rule lives in a pure function in
`config/networkBound.js`.

**Rationale**: `listSupportedChainIds`, `cohortChainIds`, `getSelectableNetworks`, `getSwapChainIds`,
`getClearPathChainIds`, `getEarnNetworks`, `getStakingNetworks`, `isSupportedChainId` and
`screeningChainIds` all derive from `NETWORKS`. One narrowing bounds all of them and every consumer
behind them: the network panel, portfolio, asset pickers, swap pairs, address book, vault creation,
screening, estate reads and the apps host. A chain outside the bound then takes the path an unknown
chain already takes ("unsupported network").

The literal keeps its name and shape. `scripts/release/check-promotion-config.js` and
`scripts/finops/check-finops-coverage.js` parse `const NETWORKS = {` as text, and both fail closed
on a file they cannot parse.

**Alternatives considered**:
- Filter in each consumer (`tenantChainIds()` intersected at every call site). Rejected: spec 072
  specified exactly this and it was never wired in; about 30 call sites would each have to remember.
- A second exported map (`BOUNDED_NETWORKS`). Rejected: every direct `NETWORKS[chainId]` read, of
  which there are many, would keep answering for chains the edition does not have.
- Remove the other chains from the source on the edition branch. Rejected for now: it turns every
  merge from `staging` into a conflict. It becomes reasonable after the fork.

## R2. What the default tenant lists

**Decision**: `tenants/fairwins/manifest.json` lists every chain it serves today: mainnet
`[137, 1, 10, 8453, 42161, 61]` (unchanged), testnet `[80002, 63, 11155111, 560048, 1337]` (three
added). A test asserts that the default tenant's bound equals the full `NETWORKS` key set.

**Rationale**: the bound then applies to every tenant by one rule, with no opt-in flag, and the
default build is unchanged because its list is complete. The validator already accepts all three
ids as testnet chains. No script or service reads `settings.chains` besides the validator, so
adding ids triggers nothing.

**Alternatives considered**: an opt-in flag (`settings.chains.bounded`). Rejected: two rules, and
the default manifest would keep stating a list that is not true.

## R3. The edition home

**Decision**: add optional `settings.chains.home: { mainnet, testnet }` to the manifest schema.
`PRIMARY_CHAIN_ID` and `MAINNET_CHAIN_ID` become `home.mainnet ?? 137`; `TESTNET_CHAIN_ID` becomes
`home.testnet ?? 80002`. `MINIAPP_TESTNET_CHAIN_ID` stays `63`. No resolver function changes.

With `home = { mainnet: 61, testnet: 63 }`:

| Resolver | Mainnet build | Testnet build |
|---|---|---|
| `membershipChainId()` | 61 | 63 |
| `miniAppChainId()` | 61 | 63 |
| `getCurrentChainId()` (no `VITE_NETWORK_ID`) | 61 | n/a (the testnet build sets 63) |
| `TESTNET_MAINNET_PAIR` | 61 | 63 |

The backup pointer's network (`CANONICAL_CHAIN_ID`, now resolved in `lib/backup/backupRegistry.js`)
is the home for the build's cohort when a home is STATED, and Polygon otherwise; the existing
`VITE_BACKUP_CANONICAL_CHAIN_ID` override still wins. It is keyed on a stated home and not on
whether the list contains 137, so editing a tenant's list cannot move where its members' backups
are looked for (review by `latch`, 2027-01-01).

Validator rules: each home must be in its own cohort list and in the right cohort; a tenant whose
list does not contain the default home (137, 80002) must state one; a tenant must list at least one
network. Each has a must-fail fixture in `scripts/tenants/__tests__/network-bound.test.js`.

NOT enforced by a gate: a stated home must not change once members have bought membership or
written a backup pointer there. The validator sees one manifest at one moment and cannot see that
a value changed. It is stated in the schema's description and in the tenant documentation, and a
change is a migration.

**Rationale**: the comment on `membershipChainId()` says the value is "not runtime-configurable,
deliberately", because it is a payment destination. It stays a build-time constant; only its source
moves from a literal to the manifest, which is already the single source of truth for a tenant.

**Alternatives considered**: a `VITE_` variable. Rejected: a payment destination must not be
settable per build invocation; the manifest is validated and reviewed.

## R4. Membership on the edition home

**Decision**: the edition reads and sells membership on its home. On Mordor that is the recorded
`membershipManager` (`0x68bC…d541`). On Ethereum Classic no manager is recorded, so no purchase is
offered and role-gated surfaces are absent until one is.

**Rationale**: Mordor's `WagerRegistry`, pools, mini-app registry and voucher already call their
local manager (`WagerRegistryCore.sol`). Spec 071 pointed the app at Amoy, so today a member who
buys on Amoy passes the app's check and is still refused by Mordor's contract. Reading the local
manager is what the contracts already do.

**Open, not blocking**: the payment token on Mordor is recorded at the USC address. USC has no
transfer-by-authorization (spec 036 read `BraleToken` on 61), so the purchase is approve-then-buy,
self-submitted. S5 proves this on the local chain.

## R5. Surface availability

**Decision**: one table, `config/surfaceAvailability.js`, maps each feature id to what it needs:
recorded contract keys, a network capability, a gateway, or a non-EVM network. `isSurfaceAvailable
(featureId, chainId)` is `tenant enables it` AND `needs are met on that chain`. Menu, search index,
routes and deep links all ask it. See [contracts/surface-availability.md](contracts/surface-availability.md).

**Rationale**: today gating is scattered and mostly menu-only. `NAV_FEATURE_IDS` removes a menu
entry; `/pools/:address`, `/fund/:ref`, `/vouchers`, `/friend-market/accept` and `/apps/:slug` have
no check; `pools`, `staking`, `bridge`, `callsigns` and `bitcoin` are read by nothing; perps has no
id. `capabilities.friendMarkets` is `true` on 61 where no `wagerRegistry` is recorded. Asking the
deployment record is what makes SC-005 true: record a contract, rebuild, and the surface appears.

**Alternatives considered**: extend `capabilities` flags per network. Rejected: a flag is a second
copy of what the deployment record already says, and the 61 flag is already wrong.

## R6. RPC-only core

**Decision**: the edition builds with no `VITE_RELAYER_URL`. S4 audits every consumer of that
variable and of `VITE_BITCOIN_GATEWAY_URL`, `VITE_BUNDLER_URLS_*` and the paymaster variables, and
proves each surface is absent, not broken, when unset. The manifest enables `assistant` and `news`
so that a deployment which does configure a gateway gets them; `assistant-byok` stays off, because
that rail sends the member to a third-party sign-up (FR-010).

**Rationale**: the gateway modules are already optional by rule ("unset ⇒ every surface hides").
The audit checks the rule holds for an entire build with no gateway, which no build has exercised.

**Passkey accounts**: the account stack is recorded on both chains and no bundler serves either, so
a passkey member can sign in and cannot send. In the edition the passkey sign-up path is offered
only where `isPasskeySupported(home)` is true. Where it is not, the entry point is absent; existing
passkey members still sign in and get the write-rail reason before the tap.

## R7. Exchange on Mordor

**Decision**: S4 sets the ETCswap V3 addresses for Mordor as build arguments, after each is
confirmed by an on-chain read. Until then swap is absent on the Mordor build.

**Rationale**: `NETWORKS[63].dex` is built from `VITE_MORDOR_ETCSWAP_*` only, and no build file sets
them. Spec 033 research records that the ETCswap SDK lists the same addresses for 61 and 63 and
that they were never verified on Mordor. An unverified router must not receive funds.

**Needs**: network access to a Mordor RPC from the session, or a read by the operator.

## R8. Native price

**Decision**: `usePriceConversion` takes the native asset from the chain, not a fixed POL id. For
61 and 63 the price comes from the existing ETCswap spot read against USC (`config/priceFeeds.js`
already does this for the portfolio). Where no pool can be read, the fiat value is unavailable.

**Rationale**: the hook is hardwired to CoinGecko's `polygon-ecosystem-token`, so ETC balances are
valued at the POL price wherever `convertToUsd` is used. A price from a third-party API also breaks
the RPC-only rule.

## R9. Non-EVM networks

**Decision**: the `bitcoin` switch gets consumers at every Bitcoin entry point (network panel,
portfolio, pay, request, receive, asset picker, stamps). A new `cross-chain-recovery` switch gates
the Solana scan inside Recovery. The `classic` manifest enables neither.

## R10. Protocols to admit later (not decided here)

Recorded so the follow-up specs start from evidence.

- **Exchange**: ETCswap V3 is integrated and in-app on 61. WETC/USC is the only pair the portfolio
  registry allows. GeckoTerminal showed about $2,360 of liquidity in the 1% pool.
- **Stablecoin**: USC (`0xDE09…c52a`, 6 decimals), issued by Brale on Ethereum Classic and Polygon.
  EIP-2612 permit; no EIP-3009; an issuer allow/deny list, which is a candidate screening source.
- **Bridge**: none confirmed as operating. Across, LayerZero, Axelar and Wormhole do not list chain
  61. Aggregator listings (SOY, MVM, Transit Swap) could not be verified. USC moves between ETC and
  Polygon only through Brale's KYC'd mint and redeem, which is not an in-app flow.
- **Lending**: with pool depth in the low thousands of dollars, a pool-priced oracle can be moved
  for less than any loan worth making. That points to an oracle-free design. Ajna is the known
  example; its licence restricts new deployments and an August 2026 exploit is reported, both to be
  checked in that spec. Morpho Blue compiles for `paris` and would deploy, and needs an oracle.
- **EVM limits**: `paris` and `shanghai` bytecode runs. `cancun` bytecode does not. The comment in
  `hardhat.config.js` saying ETC lacks `PUSH0` is out of date: HashPerp (`shanghai`) is live on
  Mordor.
- **Chain 61 estate**: `deploy.js --network etc` aborts today: no `etc` token row, no deploy-flag
  row, and it requires a Chainalysis oracle address that does not exist for ETC. A draft fork could
  cap deployments near 5,108 bytes (`docs/research/frame-transactions-and-pq-signatures.md`), which
  argues for deploying the registry before it.

## R11. Hide or disclose: a tenant setting, not one rule for everyone

**Decision**: `settings.unavailableSurfaces: "disclose" | "hide"` in the manifest, default
`disclose`. `classic` sets `hide`. `config/surfaceAvailability.js#isSurfaceOffered(id)` is the
question the menu, search, router and deep links ask: a feature the tenant has not enabled is never
offered; under `hide`, neither is a surface available on no network of the build's COHORT.

**Rationale**: the default product deliberately keeps some surfaces where they cannot be used and
says so in place: Earn "self-discloses per-network availability", Perps shows a mainnet-only notice
on a testnet build (spec 082). With eleven networks that is right, because the member can usually
switch to one that has the feature. Applying FR-007's "absence is total" to every tenant would
remove Earn, Bridge and Perps from every default testnet build, which breaks the rule that the
default tenant reproduces the current product. In a two-network edition the same entry leads
nowhere, so it is hidden. That is a product choice per tenant, so it is stated in the manifest.

The cohort, not the whole bound: the exchange is recorded on Ethereum Classic and not on Mordor. A
Mordor build cannot reach Ethereum Classic, so it does not offer Swap.

**Alternatives considered**: hide for every tenant (changes the default product); hide when the
bound has fewer than N networks (a threshold nobody chose); gate on the tenant id (the code must
never ask which tenant it is).
