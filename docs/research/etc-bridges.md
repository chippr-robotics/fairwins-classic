# Bridges that work on Ethereum Classic — survey against FR-011 and FR-012

Research date: 2027-01-01 (UTC). Scope: Ethereum Classic (chain 61) and Mordor (chain 63), judged
against `specs/128-etc-network-edition/spec.md` FR-002, FR-010, FR-011, FR-012 and FR-017.

## Summary

- **Nothing is admissible today.** No bridge that lists chain 61 meets FR-011 and FR-012, and the
  two that still claim to operate (NerveBridge, and instant-exchange routing behind aggregators such
  as Rubic) are custody by a validator set or by a company, driven through their own APIs.
- **Every historic ETC bridge is defunct or emptied.** Multichain stopped on 2023-07-14 and its
  bridged tokens on ETC have had no redemption path since. The SOY/Callisto bridge was reported
  emptied on its BSC, ETC and Ethereum sides. The ETC Labs/ChainBridge WETC and DAI bridges (2020)
  and the POA ETH–ETC AMB could not be shown to be operating.
- **The general messaging layers do not list ETC.** Wormhole, Symbiosis, LI.FI (86 chains) and the
  Hyperlane registry have no entry for 61 or 63 (read in their repositories). LayerZero, Axelar,
  CCIP, Across and IBC: no listing found; their primary lists could not be opened from this session.
- **USC moves between chains only through its issuer**, by burn and mint on a verified business
  account over the issuer's API. That is not an on-chain bridge and cannot be an in-app flow.
- **Finality is the design input.** After the August 2020 attacks (one reorg above 7,000 blocks) ETC
  ran MESS from block 11,380,000 (October 2020) and switched it off at block 19,250,000 (February
  2024). Exchanges still wait thousands of blocks: Coinbase 3,000 (July 2025), Kraken 2,880
  (February 2024), Pionex 8,000. 3,000 blocks is about 10.8 hours.
- **FR-002 is the binding rule, before FR-011.** A bounded build may not read or write another
  network, and a trust-minimised bridge needs the member to check and sign on the other side. Either
  the bridge spec widens the bound for one named counterpart network, or the bridge is "send out
  only" and the member trusts validators to deliver.
- **Cheapest honest design:** an immutable hash-time-locked swap contract on 61 and on one
  counterpart chain, with offers posted on chain 61 so that discovery needs only an RPC. Nobody
  holds value in transit; an unfinished swap refunds after a timeout. It needs a market maker, who
  does not exist yet, and long timeouts because of ETC reorg depth.
- **Second option:** a Hyperlane deployment with a disclosed validator set. It is more usable and
  is a custody arrangement in everything but name; it needs operators, and its current contracts are
  built for `cancun`, which ETC does not run.

## 0. Method and limits

WebSearch was available. WebFetch could open `github.com` pages only. `ecips.ethereumclassic.org`,
`ethereumclassic.org` and `etc.blockscout.com` were outside the session's allowed network domains,
and no other host was tried after that. Consequences:

- ECIPs were read from the `ethereumclassic/ECIPs` repository on GitHub, which is their source.
- **No contract on 61 or 63 was read on-chain or on Blockscout.** Every address below is marked
  accordingly. There was no ETC RPC.
- Where a fact comes from a search-result summary and the page itself was not opened, the source
  list says "search summary".

## 1. Inputs every bridge design inherits

### 1.1 What "in the app" permits: FR-002, FR-010, FR-017

| Rule | Text (short) | Effect on a bridge |
| :-- | :-- | :-- |
| FR-002 | A bounded build sends no read or write to a network outside its bound | The app may not read the other chain to check a lock, a balance or a delivery, and may not submit a transaction there |
| FR-010 | No link to another application as a step in a flow | The member cannot be sent to a bridge UI, an exchange or another wallet app to finish |
| FR-017 | Everything works with only an RPC endpoint for the edition's networks | No bridge API, no quote server, no relayer status endpoint, no order-matching network |

Read together, only two shapes can be offered in the edition:

1. **Outbound only, delivery by someone else.** The member signs one transaction on chain 61. A
   validator set or relayer delivers on the other chain. The app can show what the member signed
   and nothing about delivery. This is compatible with FR-002 and is a trust-based design.
2. **A trust-minimised swap, with the bound widened.** The member checks and signs on both chains.
   This needs the bridge spec to allow reads and writes to one named counterpart network, on the
   bridge surface only, through an RPC the deployment or the member supplies (the FR-018 pattern).
   Without that amendment no trust-minimised design passes.

Inbound transfers always start on the other chain, so under FR-002 as written no inbound bridge can
be offered at all.

### 1.2 EVM level on 61 and 63

| Fork (ECIP) | Status | Mainnet block | What it brought or left out |
| :-- | :-- | :-- | :-- |
| Mystique (ECIP-1104) | Final | 14,525,000 (2022-02-13) | EIP-3529, EIP-3541. **Omitted: EIP-1559, EIP-3198 (`BASEFEE`)**, EIP-3554 |
| Spiral (ECIP-1109) | Final | 19,250,000 (Mordor 9,957,000) | EIP-3651, EIP-3855 (`PUSH0`), EIP-3860, EIP-6049. **Omitted: EIP-4399 (`PREVRANDAO`; the opcode still returns difficulty)**, EIP-4895 |
| Olympia (ECIP-1111, 1112 and others) | Draft | TBD | EIP-1559 transactions and `BASEFEE`, with the base fee credited to a fixed address instead of burned, 1 gwei floor. ECIP-1111 and 1112 were updated to "post-implementation draft" on 2026-09-08 |
| ECIP-1121 | Draft (created 2025-12-14) | TBD | EIP-1153, 5656, 6780, 2537, 7951, 2935, 7702, 7623, 7825, 7883, 7934, 7939, 7910. States "ETC does not implement blobs" |
| Bastion (ECIP-1130) | Draft (created 2026-06-30) | TBD | EIP-1153, 5656, 6780, 2537, 7823, 7883, 7939, 7951. Defers 2935, 7623, 7702, 7825, 7935. Does not change fees |

As of the ECIPs repository on 2027-01-01 (last commit 2026-12-29) **no activation block is set for
any of the three drafts**, on Mordor or on mainnet. Community checkpoints in April and May 2026 said
Olympia was on track for activation before 2027; that did not happen by the research date as far as
this survey could find. Core-developer call summaries describe the community as divided on Olympia
and a narrower, fee-neutral fork being specified instead (ECIP-1130 fits that description).

What is absent on ETC today, relative to Ethereum mainnet:

| Ethereum feature | On ETC 61/63 today |
| :-- | :-- |
| Type-2 (EIP-1559) transactions, base fee burn | Absent. The whole fee goes to the miner |
| `BASEFEE` opcode (EIP-3198) | Absent. Bytecode that executes it fails |
| `PREVRANDAO` semantics | Absent. Opcode returns block difficulty |
| Cancun: `TLOAD`/`TSTORE` (EIP-1153), `MCOPY` (EIP-5656), `BLOBHASH`/`BLOBBASEFEE`, blob transactions, point-evaluation precompile, beacon-root contract (EIP-4788), EIP-6780 `SELFDESTRUCT` change | All absent. `SELFDESTRUCT` still deletes |
| Prague: EIP-7702 set-code transactions, BLS12-381 precompiles (EIP-2537), history contract (EIP-2935), EIP-7623 | All absent |
| Fusaka: `CLZ` (EIP-7939), `P256VERIFY` (EIP-7951), MODEXP changes | All absent |

Practical rule for FR-011.1: bytecode built for `paris` or `shanghai` runs; bytecode built for
`cancun` or later may not. Solidity releases from 0.8.25 target `cancun` by default and can emit
`MCOPY`, so a candidate's compiler settings decide whether its published bytecode runs unmodified.
Recompiling for `shanghai` produces different bytecode and different CREATE2 addresses, which is an
FR-011.2 question. The repository's own evidence agrees: HashPerp (`shanghai`, solc 0.8.28) is
recorded as deployed on Mordor (`deployments/hashperp-create2.json`).

### 1.3 Finality: what happened and what depth services use

| Date | Event | Source |
| :-- | :-- | :-- |
| 2020-08-01, 08-06, 08-29 | Three 51% attacks. The first double-spent about 807,260 ETC. The third reorganised more than 7,000 blocks | The Block, via search summary |
| 2020-08 | ETC developers advised exchanges and miners to require at least 7,000 confirmations. Coinbase extended ETC deposit time to about two weeks (announced 2020-08-08) | The Block; ForkLog, via search summary |
| 2020-10 | MESS (ECBP-1100) activated in Core-Geth at block 11,380,000 (ETA 2020-10-09); Mordor 2,380,000. It multiplies the difficulty a reorg must beat by up to 31×, peaking at about 7 hours of reorg depth, and only on fully synced nodes with enough peers | ECIP-1100 (GitHub) |
| 2022-09 | Ethereum left proof-of-work; ECBP-1110 later cites this as the reason the risk fell and puts ETC at about 85% of the hashrate of its kind | ECIP-1110 (GitHub) |
| 2024-02 | MESS deactivated by default at block 19,250,000, with Spiral (Mordor: 10,400,000). ECIP-1066 is reported to date it 2024-02-04 | ECIP-1110 (GitHub); search summary for the date |
| 2024-02 | Kraken: 2,880 confirmations, about 12 hours | ETC blog of 2024-02-13, via search summary |
| 2025-07 | Coinbase: 3,000 confirmations (Ethereum 14, Bitcoin 2 on the same page). The ETC community asked for about 20 | The Defiant, 2025-07-22, via search summary |
| undated | Pionex: 8,000 confirmations, about 33.3 hours | Pionex help article, via search summary |
| 2026 | A Core-Geth v1.13.0 change briefly removed the configuration that turns MESS off at 19,250,000; miners moved back after a warning | crypto.news, via search summary |

Binance and OKX figures were not found. A pre-2020 bridge, the POA ETH–ETC AMB, finalised ETC
messages after **8 blocks** (its own documentation), which shows how far below today's practice the
historic bridges sat.

There is no protocol finality on ETC today. MESS is off, no checkpointing is active, and a bridge
must choose its own depth.

### 1.4 What a reorg costs today (derived, with assumptions)

Block reward since block 25,000,001 (2026-07-22): 1.6384 ETC. Block time about 13 s, so about 277
blocks an hour. ETC traded between $4.31 and $6.72 from 2026-11-11 to 2026-12-10 (search summary);
$5 is used below. These are the rewards the honest network earns over the same span, which is the
usual first estimate of what a majority of hashpower costs to run for that span.

| Depth | Time | Reward over the span at $5 |
| :-- | :-- | :-- |
| 138 blocks | 30 min | ≈ $1,130 |
| 277 blocks | 1 h | ≈ $2,270 |
| 2,880 blocks | 10.4 h | ≈ $23,600 |
| 3,000 blocks | 10.8 h | ≈ $24,600 |
| 7,000 blocks | 25.3 h | ≈ $57,300 |

Two corrections in opposite directions. An attacker whose chain wins keeps the block rewards, so the
net cost is well below the table. Against that, the hashpower has to exist: ECBP-1110 argues that
most hashpower of this type already mines ETC, so a majority cannot be rented from idle supply the
way it was in 2020. Current rental supply was not measured (see Not verified). The last hashrate
figure found is 166.82 TH/s (May 2026).

The consequence for a bridge: **value released against one ETC deposit window should be capped well
below the reward over the confirmation depth.** At 3,000 confirmations and $5 that is a cap in the
low thousands of dollars per 11 hours, not per transfer.

### 1.5 Liquidity a bridged asset would land in

| Measure | Figure | Date | Source |
| :-- | :-- | :-- | :-- |
| ETC DeFi TVL, all protocols | $92,999 | 2026-11-16 | DefiLlama, search summary |
| ETCswap V3 TVL | $23,406 | 2026-12-11 | DefiLlama, search summary |
| ETCswap V2 TVL | $3,155 | 2026-12-10 | DefiLlama, search summary |
| HebeSwap TVL | $25,725 | 2026-12-30 | DefiLlama, search summary |
| USC supply | $13,500 on 2 chains, $13,499 of it on ETC; a chain page shows $47,102 of stablecoins on ETC | undated / 2026-11-16 | DefiLlama, search summary; the two figures disagree |
| WETC/USC 1% pool | about $2,360 | undated | `research.md` R10 (GeckoTerminal); not re-measured |

The WETC/USC pool depth could not be re-measured: GeckoTerminal and the ETCswap info site were not
reachable from this session.

## 2. Candidates

### 2.1 Overview

| # | Candidate | Status | Who holds or validates value in transit | Backend or API needed | Mordor |
| :-- | :-- | :-- | :-- | :-- | :-- |
| A | USC issuer mint/redeem and cross-chain transfer | Operating, for verified businesses | The issuer | Yes: issuer API with OAuth credentials | No evidence |
| B | Multichain (Anyswap) | Defunct since 2023-07-14 | Was a 21-node MPC set; in practice one person held access | n/a | n/a |
| C | HebeSwap | DEX operating at low volume; it has no bridge of its own | Its foreign tokens came through Multichain | n/a | n/a |
| D | ETCswap | DEX operating; no bridge | n/a | n/a | V3 addresses on 63 unverified |
| E | ETC Labs WETC and DAI bridges (ChainBridge) | Unverifiable; launched 2020 | Relayer set run by the sponsor | Relayers | Unknown |
| F | POA TokenBridge ETH–ETC AMB | Unverifiable; described as an experiment | Bridge validators (set and threshold not stated) | Validator oracles | Unknown |
| G | NerveNetwork / NerveBridge | Claims to operate; ETC added 2023-09-03 | Nerve "virtual bank": up to 15 consensus nodes, 66% signatures | Yes: Nerve chain and its API | Unknown |
| H | Callisto / SOY bridge | Reported emptied; must not be used | Three founder addresses; threshold reported lowered to one | n/a | n/a |
| I | Custodial wrappers (exchange-pegged ETC on BSC; "wrapped ETC" on Ethereum) | Exchange-pegged ETC appears to exist on BSC | The exchange | Exchange account | No |
| J | Chainge | Unverifiable | MPC set (shares lineage with Multichain's DCRM) | Yes | Unknown |
| K | Aggregators (Rubic, XY, Orbiter, Router, Symbiosis, deBridge, cBridge, Squid, Stargate, Hop, Synapse, Connext, LI.FI) | Not listed, except Rubic, which names the chain | For Rubic: whichever provider it routes to | Yes | No |
| L | Messaging layers (Hyperlane, LayerZero, Axelar, Wormhole, CCIP, IBC) | Not deployed on 61 | Their validator, DVN or guardian sets | Relayers and validators | No |
| M | Atomic swaps (Komodo; THORChain-type; bespoke HTLC) | Komodo lists ETC with a swap contract; THORChain does not list ETC | Nobody (HTLC) | Komodo: yes, its P2P order network. Bespoke: no | Unknown |
| N | Centralised exchanges and instant exchangers | Operating | The exchange | Account or third-party app | n/a |

### 2.2 Notes per candidate

**A. USC (Classic USD) through the issuer.** USC is issued by a US money transmitter. Issuance and
redemption are for businesses in supported jurisdictions on the issuer's platform: mint 1:1 with
USD, USDC or USDP, redeem for USD. The issuer's documentation describes moving a stablecoin between
chains as burn on one and mint on the other through its transfers API (`transfer_type` selects the
chain, `value_type` the asset, OAuth2 client credentials). No on-chain bridge contract for USC was
found. DefiLlama reports USC on two chains; `research.md` names the second as Polygon.
*Trust:* the issuer, who is already trusted by every USC holder and who can deny-list addresses.
*Incomplete transfer:* an account matter with the issuer. *Time:* not published for ETC; the
issuer's own confirmation depth for chain 61 was not found. *Fees:* not found. *Verdict:* sound
custody model, but it needs a verified account, an API and credentials. It fails FR-017, FR-010 and
FR-011.4 as an in-app flow.

**B. Multichain.** Integrated with ETC in June 2022 for USDC, USDT, DAI, ETH, WETC, WBTC, BNB and
BUSD. It announced the end of operations on 2023-07-14 after about $126M left its bridge contracts
on 2023-07-06/07; reporting at the time said one person had sole access to the funds. The ETC
community's own post carries a later note that custody of the bridged assets is exposed. The
Multichain-issued tokens on chain 61 have had no working redemption since. How much remains on 61
was not measured. *Verdict:* defunct. Any token on 61 that came through it must not be presented as
the asset it names.

**C. HebeSwap.** A 2023 ecosystem article states that all its external tokens reached ETC through
Multichain. DefiLlama shows $25,725 TVL and $84.79 of 30-day volume (2026-12-30). No separate
"Hebe bridge" was found. *Verdict:* not a bridge; its foreign-asset pairs inherit B.

**D. ETCswap.** The organisation's repositories are forks of Uniswap V2/V3 components (last updates
May to September 2026). No bridge repository and no bridge statement were found. *Verdict:* not a
bridge.

**E. ETC Labs WETC and DAI bridges.** Launched in 2020 on ChainSafe's ChainBridge: ETC locked on
61, an ERC-20 "WETC" minted on Ethereum, and the reverse; the same template carried DAI to ETC.
ChainBridge is a relayer-threshold design. No statement of current operation, no relayer set and no
contract addresses were found. Note the name clash: the WETC the edition records on 61
(`0x1953…7a5a`) is the local wrapper of native ETC, not this Ethereum-side token.
*Verdict:* unverifiable; treat as not working (FR-012).

**F. POA TokenBridge ETH–ETC AMB.** Its documentation calls it an experiment to move the original
ETC↔WETC TokenBridge to the AMB protocol and gives the AMB contracts as
`0xA126c73d1bDf3a3D5F719A8D38a4692186e7503F` on ETC and
`0x5a91B345244d3A285b30287b4c63c154eCBD2b7e` on Ethereum (primary source: `tokenbridge/docs`;
**not verified on-chain by this survey**). ETC finalisation: 8 blocks. No validator list, threshold,
date or status is given. *Verdict:* unverifiable, and an 8-block depth is unacceptable on ETC.

**G. NerveNetwork / NerveBridge.** Announced ETC support on 2023-09-03 under an ETC grant and later
a BTC→ETC route. The model: assets are locked in a multi-signature contract on the source chain
managed by a "virtual bank" drawn from Nerve consensus nodes (by default the 15 with the largest
deposits), which acts on 66% of signatures; wrapped assets are issued on Nerve and on the
destination. DefiLlama snapshots disagree on its TVL ($1,958 on 2026-11-28 in one, about $3.94M in
another with about $16,245 on ETC). The ETC contract address was not found in a primary source; the
`NerveNetwork/nerve` README describes the protocol only in general terms.
*Trust:* the virtual-bank nodes. *Incomplete transfer:* not documented in anything read.
*Time and ETC depth:* not found. *Backend:* the route runs through the Nerve chain, which is a third
network with its own nodes and API. *Verdict:* fails FR-017 and FR-002; FR-011.2 and the custody set
could not be verified. Not admissible; do not list.

**H. Callisto / SOY bridge.** Callisto's bridge supported ETC from 2021. A Callisto DAO
announcement (undated in what was read) says three founder addresses governed the bridge contract,
the signing threshold was reduced to one vote, and the bridge contracts on the BSC, ETC and
Ethereum sides were emptied; it says all tokens bridged to Callisto are unbacked. A separate account
from the other party disputes who is responsible. *Verdict:* must not be offered.

**I. Custodial wrappers.** A BSC token at `0x3d6545b08693dae087e957cb1180ee38b9e3c25e` is listed by
a BSC data aggregator as ETC (not a primary source; **not verified on-chain by this survey**); it is
widely described as the exchange-pegged ETC. Such tokens are redeemable only through the exchange.
No wrapper under the name "Emerald" was found; the only "Emerald" known to this survey is a wallet,
from memory and unverified. *Verdict:* exchange custody; fails FR-010 and FR-017.

**J. Chainge.** Describes support for 50 to 60+ chains; no source confirming chain 61 was found.
*Verdict:* unverifiable; treat as not working.

**K. Aggregators.** Read in their repositories on 2027-01-01:

| Project | Finding | Evidence |
| :-- | :-- | :-- |
| Symbiosis | No chain 61 or 63 in the SDK `ChainId` enum | `symbiosis-finance/js-sdk` `src/constants.ts` |
| LI.FI (routes Stargate, Across, cBridge, Hop, Squid, Symbiosis and others) | No ETC among 86 chains | `lifinance/types` `src/chains/base.ts` |
| Rubic | `ETHEREUM_CLASSIC` is an EVM chain name in the SDK | `Cryptorubic/rubic-sdk` `blockchain-name.ts`. Which provider, if any, still routes to it was not established; instant-exchange partners are the likely route, which is company custody |
| XY Finance, Orbiter, Router, deBridge, Celer cBridge, Squid, Stargate, Hop, Synapse, Connext | No listing for ETC found by search | Their own chain lists were not opened |

**L. Messaging layers.**

| Project | Finding | Evidence |
| :-- | :-- | :-- |
| Wormhole | No Ethereum Classic among 68 chains | `wormhole-foundation/wormhole-sdk-ts` `chains.ts` |
| Hyperlane | No `ethereumclassic` folder (HTTP 404); none of the first 100 folders names ETC or Mordor; the listing was truncated after "electroneum" | `hyperlane-xyz/hyperlane-registry` `chains/` |
| Axelar | Not in the visible part of `mainnet.json`; the page was truncated after six chains | `axelarnetwork/axelar-contract-deployments` |
| LayerZero, Chainlink CCIP, Across, IBC | No listing found. `research.md` R10 records the same for Across, LayerZero, Axelar and Wormhole | Search only |

*Hyperlane as a deployment candidate.* Hyperlane can be deployed without permission: a Mailbox, an
interchain security module (ISM) naming validators per origin chain, a gas paymaster and hooks, plus
off-chain validators that sign checkpoints of the origin Mailbox and a relayer that submits messages
on the destination. Three facts decide it for ETC:

1. **Compiler target.** The current `solidity/foundry.toml` sets `solc_version = '0.8.33'` and
   `evm_version = 'cancun'`. The published bytecode therefore cannot be assumed to run on 61. A
   `shanghai` or `paris` build, or an older release, would be needed, and whether the source uses
   transient storage directly was not checked.
2. **Validator set for ETC as origin.** Nobody runs one. Messages from ETC are only as good as the
   validators named in the ISM on the destination. For ETC→X the deployer chooses N operators and a
   threshold m. For X→ETC the ISM on ETC can name the validators that already attest chain X.
3. **Reorg period.** Validators sign a checkpoint after a configured depth. Anything shallower than
   an attacker can reorg lets a deposit be delivered and then erased, which leaves the wrapped asset
   under-collateralised. On ETC that depth has to be thousands of blocks (section 1.3), so a
   transfer out takes on the order of 10 hours or more.

**M. Atomic swaps.**

- *Komodo (AtomicDEX / Komodo Wallet).* The Komodo coin registry has an ETC entry whose swap
  contract is `0x6d9ce4BD298DE38bAfEFD15f5C6f5c95313B1d94`, used for both the primary and the
  fallback (primary source: `KomodoPlatform/coins` `ethereum/ETC`; **not verified on-chain by this
  survey**). It is a hash-time-locked contract: nobody holds the funds, and an unfinished swap
  refunds after its time lock. Orders are matched on Komodo's own peer-to-peer network, and the
  counter-leg needs a node or server for the other chain. Current trading of ETC pairs, the
  confirmation depth it requires for ETC and a Mordor deployment were not found. *Verdict:* the
  contract model is the right one; the order network is a non-RPC dependency (FR-017) and the
  counter-leg is outside the bound (FR-002).
- *THORChain and similar.* No source lists ETC among THORChain's chains. These are vault networks
  with bonded nodes, not HTLCs.
- *Bespoke HTLC.* No maintained, audited HTLC pair deployed for ETC other than Komodo's was found.

**N. Centralised exchanges and instant exchangers.** This is how value reaches and leaves ETC in
practice: deposit on an exchange, wait for its confirmation depth (section 1.3), trade, withdraw on
the other network. Instant exchangers (for example the ETC pages of ChangeNOW and Changelly seen in
search results) are the same thing without an order book. *Verdict:* company custody, an account or
a third-party application; fails FR-010, FR-011.4 and FR-017.

## 3. Verdicts against FR-011 and FR-012

Legend: ✓ meets, ✗ fails, ? could not be established, — not applicable because the candidate is
not working.

| Candidate | .1 runs on 61/63 as they are | .2 reproducible deployment | .3 no absent oracle, keeper or governance | .4 member only signer, no custody | .5 fee via FeeRouter | .6 Mordor first | FR-012 disclosure possible and bridge working | FR-002 / FR-017 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| A USC issuer path | ✓ (token exists) | ? | ✗ issuer is the operator | ✗ issuer acts, KYB account | ✗ | ✗ | Working; disclosure is simple | ✗ API |
| B Multichain | — | — | — | — | — | — | ✗ not working | — |
| E ETC Labs bridges | ? | ? | ✗ relayers | ✗ | ✗ | ? | ✗ unverifiable | ✗ |
| F ETH–ETC AMB | ? | ? | ✗ validators | ✗ | ✗ | ? | ✗ unverifiable | ✗ |
| G NerveBridge | ✓ presumably (deployed) | ? | ✗ virtual bank, Nerve chain | ✗ | ✗ | ? | ? claims to work; incomplete-transfer rule and time unknown | ✗ |
| H SOY bridge | — | — | — | — | — | — | ✗ emptied | — |
| I, N custody by exchange | — | — | ✗ | ✗ | ✗ | ✗ | Working; not in-app | ✗ |
| K Rubic route | ? | ? | ✗ | ✗ | ✗ | ✗ | ? | ✗ API |
| L Hyperlane, if deployed | ✗ as published (`cancun`); ? after a `shanghai` build | ? addresses are per-deployment | ✗ validators and a relayer that do not exist; ISM owner is a governance body unless made immutable | ✓ member signs one transaction; escrow contract holds collateral, validators can release it | Possible: a wrapper charging through FeeRouter | Required, not done | Possible: validator names, threshold, depth, no refund path | Outbound ✓; inbound ✗ |
| M Komodo | ✓ presumably (deployed) | ? | ✗ needs its order network | ✓ | ✗ | ? | Possible | ✗ |
| M bespoke HTLC + on-chain offers, if built | ✓ by construction | ✓ by construction (CREATE2) | ✓ no oracle or keeper; needs a counterparty | ✓ | ✓ | Required | ✓ "nobody; refund after T; T stated" | ✗ FR-002 unless amended for one counterpart network |

## 4. Mechanism-design view of the two designs worth building

### 4.1 Hash-time-locked swap with an on-chain offer board

How it works. A maker posts an offer in a contract on 61: the pair, the amounts, the counterpart
chain, the time locks. To move ETC out, the member locks ETC on 61 under a hash and a time lock;
the maker locks the counter-asset on the other chain under the same hash with a shorter time lock;
the holder of the secret claims one side, which publishes the secret, and the other side is claimed
with it. Whoever does not claim gets a refund when their lock expires.

| Question | Answer |
| :-- | :-- |
| Who can steal | Nobody, through the contract. A counterparty with a majority of ETC hashpower can: it completes the other leg, then reorgs chain 61 so that the member's claim (or its own lock) never happened and its refund did |
| What that costs | A private chain from before the ETC-side event until after the time lock, about the reward over that span (section 1.4): roughly $2,300 an hour gross at $5, less the rewards it keeps. The loss is bounded by the size of the one swap |
| Who can freeze | Nobody for native ETC. For a token leg, the token's issuer (USC and USDC both have deny lists) |
| Griefing | The secret holder has a free option for the length of the time lock: it can wait and complete only if the price moved its way. Long locks make the option valuable, and ETC needs long locks. Makers will price this as spread, or the contract can require a non-refundable premium from the party holding the option |
| Liveness | A party who goes offline loses nothing if it has not revealed the secret. A party who has revealed the secret must get its own claim mined before its counterparty's lock expires |
| What the member can check on-chain before signing | The contract code hash against the published build; the hash; amounts; that the recipient is their own address; both time locks and their order; and, on the counterpart chain, that the maker's lock exists with enough confirmations. The last check is the read FR-002 forbids today |
| Incomplete transfer (FR-012) | Refund to the member after the stated time lock, by the member's own transaction; nothing else is needed |
| Time (FR-012) | Set by the maker's required depth on the ETC lock. At exchange-like depth, 10 hours or more for outbound. Inbound is as fast as the counterpart chain plus the member's own claim |
| Fees | Network fees on both chains, the maker's spread, and any FeeRouter service on the ETC leg |

Parameters that follow from section 1: the ETC-side time lock should be at least 24 to 48 hours; the
member should claim as soon as the counter-lock is visible, because the cost of reorging grows with
the time left on the lock; and a swap should be small against the reward over the lock period.

What has to exist that does not: a maker with inventory on both sides. With USC supply on ETC in
the tens of thousands of dollars, a maker is the missing piece, not the contract.

### 4.2 Validator bridge (Hyperlane-type) with a disclosed set

| Question | Answer |
| :-- | :-- |
| Who can steal | Any m of the N validators named in the ISM, by signing a message that was never sent, which releases or mints against the whole escrow. Whoever owns the ISM or the route, if they can change the validator set. An attacker who reorgs chain 61 deeper than the validators' depth |
| What that costs | For validators: nothing but their keys, unless they are bonded somewhere enforceable. For the reorg: section 1.4, and the prize is everything released against the window, so the route needs a rate limit below that cost |
| Who can freeze | The validators, by not signing: a transfer then stays undelivered. A plain token route has no refund path for an undelivered message |
| Liveness | A relayer must submit the message on the destination. Anyone can, using the signatures the validators publish, but that is a transaction on the other chain and a read from the validators' storage, neither of which the edition can do |
| What the member can check on-chain before signing | On 61: the route and Mailbox addresses, whether they are immutable, and the fee quote. Everything that decides safety (the ISM, its validators and threshold, the escrow balance against the wrapped supply) lives on the other chain |
| Incomplete transfer (FR-012) | "It waits until the validators sign and someone relays it. There is no refund." That is what would have to be said |
| Time (FR-012) | The validators' depth on ETC: thousands of blocks, so about 10 hours or more outbound |
| Fees | The interchain gas payment quoted on-chain, plus any FeeRouter service in a wrapper |

This is the same trust shape as every bridge in section 2 that failed. What would distinguish it is
that the set is named, the contracts are immutable and reproducible, the depth and the rate limit
are stated, and there is a test network deployment first.

## 5. Ranked recommendation

**Admit as-is: none.** The edition should keep shipping without a bridge, and the surface should
stay hidden (`unavailableSurfaces: "hide"`).

**Could be admitted if something specific is built:**

1. **HTLC swap with an on-chain offer board.** Build: one immutable contract (offers, lock, claim,
   refund; native ETC and ERC-20; `paris` or `shanghai` bytecode; no owner), deployed through the
   Arachnid CREATE2 proxy on 63 and then 61, and the same bytecode on one counterpart test network
   and then one counterpart mainnet. Decide in the bridge spec: (a) amend FR-002 to allow one named
   counterpart network on the bridge surface with a deployment- or member-supplied RPC; (b) the time
   locks and the minimum depth shown to the member; (c) a FeeRouter service on the ETC leg, rate 0
   at launch; (d) who makes markets. Without (d) the surface would be offered with no offers, which
   FR-012 forbids ("a bridge that is not working must not be offered"), so the surface should appear
   only while the offer board has live offers.
2. **Hyperlane route with a named validator set, outbound only.** Build and deploy: Mailbox, an
   immutable multisig ISM, gas paymaster and a collateral token route on 63 then 61, compiled for
   `shanghai`; a validator set of N independent operators with threshold m (at least 3 of 5, each
   named in the disclosure) signing at a depth of at least 3,000 blocks; a relayer; a rate limit
   sized from section 1.4. It passes FR-002 for outbound transfers only. It fails FR-011.3 as
   written unless the spec accepts a named operator set as "existing on the network", and that is
   an owner decision, not a research finding.
3. **USC through the issuer, as a deployment option.** Not in the RPC-only core. A deployment that
   configures a gateway and holds an issuer account could offer it as that deployment's service,
   under FR-017's gateway exception, with the issuer named as custodian. It needs the issuer's
   agreement and is out of scope for the static bundle.

**Must not be offered:** Multichain routes and any token on 61 issued through Multichain; the
SOY/Callisto bridge; the ETC Labs and POA bridges (unverifiable); NerveBridge (unverified custody
set, third network, API); Chainge; aggregator or instant-exchange routes; exchange-pegged tokens
presented as ETC.

## Not verified

- Anything on-chain. No address on 61 or 63 was read; none of the contracts named here was checked
  for code, source verification or balances. Blockscout for ETC and Mordor was not reachable.
- Whether the Arachnid proxy `0x4e59…956C` has code on 61 and 63. The only evidence is the
  repository's own records: HashPerp's CREATE2 deployment on Mordor with a transaction hash, and an
  account factory on 61 deployed by a script that routes through the proxy and stops if it has no
  code.
- Current WETC/USC pool depth; current ETC hashrate; how much Etchash hashpower can be rented; the
  ETC price on the research date.
- Current confirmation counts at Coinbase, Kraken, Binance and OKX. The Coinbase and Kraken figures
  are from July 2025 and February 2024, read through search summaries; Binance and OKX were not
  found. The exact number behind Coinbase's two-week hold in August 2020 was not found.
- The date MESS actually switched off (2024-02-04 is reported; the ECIP gives only the block).
- Whether any Olympia, ECIP-1121 or Bastion activation block was agreed outside the ECIPs
  repository after 2026-12-29. Core-developer call notes were not opened.
- USC: the issuer's confirmation depth for chain 61, fees, the second chain (Polygon is taken from
  `research.md`), and whether the token is pausable or upgradeable.
- Multichain: how much of its issued supply remains on 61 and in which pools.
- ETC Labs WETC/DAI bridges and the POA AMB: whether any relayer or validator still runs; the
  Ethereum-side WETC contract; balances.
- NerveBridge: the ETC contract address, the live signer set and threshold for it, its ETC
  confirmation depth, fees, incomplete-transfer handling, and whether it is operating.
- SOY bridge: the date of the incident and which account of it is correct.
- Chainge, XY Finance, Orbiter, Router, deBridge, cBridge, Squid, Stargate, Hop, Synapse, Connext,
  LayerZero, CCIP, Across, IBC: their own chain lists were not opened. Axelar's list was read only
  in part. The Hyperlane registry listing was truncated; absence rests on the 404 for
  `chains/ethereumclassic` and the first 100 folders.
- Rubic: which provider serves its `ETHEREUM_CLASSIC` entry and whether it works.
- Komodo: whether ETC pairs trade today, the ETC depth it requires, whether a Mordor contract
  exists, and whether the swap contract is verified.
- Whether Hyperlane's contracts use transient storage in source, and which release last built for a
  pre-`cancun` target.
- Opcode numbers and the Prague/Fusaka feature list in section 1.2 are from the EIPs as remembered;
  the ECIPs were read, the EIPs were not re-read.
- "Emerald" as a wrapper: nothing found; the statement that it is a wallet is from memory,
  unverified.

## Sources

All read on 2027-01-01. "Opened" means the page was read; "search summary" means only the search
result's summary was read because the host could not be opened.

Repository files (opened):
- `/home/user/fairwins-classic/specs/128-etc-network-edition/spec.md` (FR-002, FR-010, FR-011, FR-012, FR-017)
- `/home/user/fairwins-classic/specs/128-etc-network-edition/research.md` (R7, R10)
- `/home/user/fairwins-classic/frontend/src/config/networks.js`, `contracts.js` (USC, WETC, ETCswap V3 addresses on 61)
- `/home/user/fairwins-classic/deployments/hashperp-create2.json`, `deployments/etc-chain61-v2.json`
- `/home/user/fairwins-classic/scripts/deploy/deploy-account-stack.js`, `scripts/ops/verify-passkey-support.js`

ECIPs (opened, GitHub):
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1100.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1104.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1109.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1110.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1111.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1121.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1130.md
- https://github.com/ethereumclassic/ECIPs/commits/master/

Protocol repositories (opened, GitHub):
- https://github.com/etcswap
- https://github.com/hyperlane-xyz/hyperlane-registry/tree/main/chains (and `/chains/ethereumclassic`, 404)
- https://github.com/hyperlane-xyz/hyperlane-monorepo/blob/main/solidity/foundry.toml
- https://github.com/wormhole-foundation/wormhole-sdk-ts/blob/main/core/base/src/constants/chains.ts
- https://github.com/axelarnetwork/axelar-contract-deployments/blob/main/axelar-chains-config/info/mainnet.json (truncated)
- https://github.com/symbiosis-finance/js-sdk/blob/main/src/constants.ts
- https://github.com/lifinance/types/blob/main/src/chains/base.ts
- https://github.com/Cryptorubic/rubic-sdk/blob/master/src/core/blockchain/models/blockchain-name.ts
- https://github.com/KomodoPlatform/coins/blob/master/ethereum/ETC
- https://github.com/tokenbridge/docs/blob/master/eth-etc-amb-bridge/about-the-eth-etc-amb.md
- https://github.com/NerveNetwork/nerve

Search summaries (pages not opened):
- https://ecips.ethereumclassic.org/ECIPs/ecip-1066 (MESS and Spiral dates)
- https://ethereumclassic.org/blog/2023-12-09-spiral-fork-announcement
- https://ethereumclassic.org/blog/2025-07-04-olympia-upgrade-draft-review
- https://coinmarketcap.com/community/post/375062789 and https://coinmarketcap.com/community/post/376231217 (Olympia checkpoints, April and May 2026)
- https://cc.ethereumclassic.org/calls/48, /calls/50, /calls/57 (core-developer call summaries; fifth reward reduction at block 25,000,001 on 2026-07-22)
- https://crypto.news/ethereum-classic-miners-reverse-core-geth-v1-13-0-migration-after-warning/
- https://www.theblock.co/news/ecosystems/2020-08-31-ethereum-classic-etc-third-51-attack-76431
- https://www.theblock.co/post/75117/crypto-exchanges-ethereum-classic-attacks
- https://forklog.com/en/coinbase-raises-ethereum-classic-deposit-confirmation-time-to-two-weeks/
- https://ethereumclassic.org/blog/2024-02-13-buying-and-trading-etc-through-kraken
- https://thedefiant.io/etc-soars-50-in-a-month-as-community-presses-coinbase-to-reduce-transaction-wait-times
- https://help.coinbase.com/en/coinbase/getting-started/crypto-education/glossary/confirmations
- https://intercom.help/pionex/en/articles/14700793-what-is-block-confirmation
- https://brale.xyz/stablecoins/usc ; https://brale.xyz/blog/introducing-classic-usd ; https://docs.brale.xyz/key-concepts/transfers ; https://docs.brale.xyz/docs/supported-blockchains
- https://defillama.com/stablecoin/classic-usd ; https://defillama.com/chain/EthereumClassic ; https://defillama.com/protocol/etcswap-v3 ; https://defillama.com/protocol/etcswap-v2 ; https://defillama.com/protocol/hebeswap ; https://defillama.com/protocol/nervebridge
- https://ethereumclassic.org/blog/2022-06-10-multichain-interoperability-to-ethereum-classic
- https://cointelegraph.com/news/multichain-stops-operations-over-lack-of-funds ; https://www.theblock.co/post/238299/multichain-warning-outflow
- https://ethereumclassic.org/blog/2023-06-20-etc-ecosystem-spotlight-hebeswap-part-I
- https://www.coindesk.com/business/2020/11/18/ethereum-classic-gets-defi-treatment-with-wrapped-etc/ ; https://decrypt.co/46466/etc-builds-bridge-back-ethereum-defi
- https://ethereumclassic.org/blog/2024-01-02-etc-ecosystem-spotlight-nervenetwork ; https://nervenetwork.gitbook.io/nerve/core-module-description/cross-chain-module ; https://nervenetwork.gitbook.io/nerve/cross-chain-token-deployment-guide
- https://tgstat.com/uz/channel/@CallistoNetNews/2015 (SOY bridge incident announcement) ; https://soy-finance.gitbook.io/soy-products/soy-bridge
- https://dexrabbit.bitquery.io/bsc/token/0x3d6545b08693dae087e957cb1180ee38b9e3c25e
- https://chainge-finance.gitbook.io/chainge-finance/core-features/bridge-to-everywhere
- https://docs.hyperlane.xyz/docs/guides/chains/deploy-hyperlane
- https://thorchain.org/blog/base-swaps-are-live-on-thorchain ; https://dev.thorchain.org/chain-clients/
- https://changenow.io/from-ethereum-classic ; https://changelly.com/exchange/bnbbsc/etc
