# Lending on Ethereum Classic — oracle-free vs oracle-priced on a thin pool

Research date: 2027-01-01 (UTC). Scope: Ethereum Classic (chain 61) and Mordor (chain 63), judged
against `specs/128-etc-network-edition/spec.md` FR-011 (and FR-017 for the no-backend rule).
Companion document: `etc-bridges.md` (EVM level and finality are set out there in full).

## Summary

- **An oracle-priced lending market cannot be admitted on ETC today.** The only price available
  on-chain is the WETC/USC pool, last measured at about $2,360 of depth, with all of ETCswap V3 at
  $23,406 (2026-12-11). Whoever orders the blocks of a 30-minute window can move a time-weighted
  price for the cost of two swap fees, and the block rewards over 30 minutes are about $1,100.
- **Depth alone does not fix it.** Manipulation is expensive only while someone trades the price
  back every block. With arbitrage once per window instead of every block, a market is safe only if
  its lendable funds are below about a sixth of the pool. Against a party with a majority of
  hashpower no depth is enough.
- **What exists on ETC now is negligible.** DefiLlama lists one lending protocol, a Compound-style
  market with about $7 locked and $88 of loans (2026-12-11). Its price source could not be
  identified.
- **Ajna is the known oracle-free pool design, and it cannot be admitted yet.** It builds with
  Solidity 0.8.18, so its bytecode needs nothing ETC lacks, but an exploit of about $775,000 across
  seven Ethereum pools was reported on 2026-08-28/29 with no reconciled root cause found, its
  liquidations depend on outsiders who do not exist on ETC, and its licence restricts deployment.
- **Morpho Blue deploys (`Morpho.sol` is built for `paris`, GPL-2.0-or-later) and needs an oracle
  and liquidators,** which puts it back in the first bullet.
- **The design that fits is a fixed-term loan with over-collateral and default at expiry only.** No
  price is read, no liquidation exists, and the only party who must ever act after default is the
  lender, with no deadline. It works from a static app with the member as the only signer.
- **Recommendation:** specify a small immutable escrow contract for two-party term loans with an
  on-chain offer book, WETC against USC in both directions, deployed by CREATE2 on Mordor first.
  Do not admit Ajna, Morpho or any Compound or Aave fork on ETC until the conditions in section 6
  hold.

## 0. Method and limits

WebSearch was available. WebFetch could open `github.com` pages only; `ecips.ethereumclassic.org`,
`ethereumclassic.org` and `etc.blockscout.com` were outside the session's allowed network domains
and no further hosts were tried. No contract on 61 or 63 was read on-chain. Statements about
protocol mechanics that were not re-read in source are marked "from memory, unverified".

## 1. Inputs

### 1.1 EVM level (detail in `etc-bridges.md` section 1.2)

ETC runs Spiral (ECIP-1109, block 19,250,000): `PUSH0` is present; EIP-1559 and the `BASEFEE`
opcode are absent (omitted in Mystique, ECIP-1104); nothing from Cancun, Prague or Fusaka is
present (no `TLOAD`/`TSTORE`, `MCOPY`, blobs, EIP-7702, BLS or P-256 precompiles). Three upgrade
drafts exist (Olympia ECIP-1111 and others, ECIP-1121, Bastion ECIP-1130); none has an activation
block as of the ECIPs repository on 2027-01-01. Bytecode built for `paris` or `shanghai` runs;
`cancun` bytecode may not.

### 1.2 Deterministic deployment

FR-011.2 wants the address to follow from the bytecode and stated inputs. The repository does this
through the Arachnid proxy `0x4e59b44847b379578588920cA78FbF26c0B4956C`.

| Network | Evidence that the proxy exists | Kind |
| :-- | :-- | :-- |
| Mordor 63 | `deployments/hashperp-create2.json` records HashPerp deployed through it at block 17,654,482 with a transaction hash, and the address reproduced from the inputs | Repository record |
| ETC 61 | `deployments/etc-chain61-v2.json` records the account factory at block 25,032,007; `scripts/deploy/deploy-account-stack.js` sends to the proxy and stops if it has no code | Repository record, indirect |

No outside source for either was found, and **neither was verified on-chain by this survey**.

### 1.3 The price that exists, and its depth

| Measure | Figure | Date | Source |
| :-- | :-- | :-- | :-- |
| WETC/USC 1% pool on ETCswap V3 | about $2,360 | undated | `research.md` R10 (GeckoTerminal); not re-measured |
| ETCswap V3, all pools | $23,406, down 26.1% in 30 days | 2026-12-11 | DefiLlama, search summary |
| ETCswap V2 | $3,155 | 2026-12-10 | DefiLlama, search summary |
| HebeSwap | $25,725; $84.79 of 30-day volume | 2026-12-30 | DefiLlama, search summary |
| All ETC DeFi | $92,999 | 2026-11-16 | DefiLlama, search summary |
| USC in existence | $13,500 (2 chains; $13,499 on ETC); a chain page shows $47,102 of stablecoins on ETC | undated / 2026-11-16 | DefiLlama, search summary; the figures disagree |

The last row matters as much as the first. An arbitrageur can only push the WETC/USC price back
with USC they hold, and there is very little USC on the chain.

### 1.4 Other prices on ETC

- **HebeSwap Oracle.** A repository titled "Ethereum Classic Oracle" lists a mainnet price contract
  `0x148A40DDb8cb3edd76319E81Be3fE6C072853b2a`, a "multi-signature update record" contract
  `0x27159bb4400AC976B167Ed5E3835E5028Fbd97c7` and a Mordor price contract
  `0x52f5E2987f9d480a2A54722c8848a3BA036F7D53` (primary source: `HebePlatform/Oracle`; **not
  verified on-chain by this survey**). It is a reported feed (the files follow a standard-reference
  interface with access control). Who may update it, from what data and how often are not stated.
  DefiLlama attributes $1,849 of secured value to it, all in one stablecoin.
- **ECSD**, a crypto-backed stablecoin on ETC built on the Djed design, about $4,121 TVL. It needs
  an ETC/USD price; which feed it uses was not established.
- No Chainlink and no UMA deployment on 61 (`research.md`; not re-checked here).

A feed whose reporters are unknown is a governance body for the purpose of FR-011.3, and it cannot
be disclosed honestly.

### 1.5 Who would be a keeper

Nobody runs liquidation or arbitrage bots on ETC that this survey could find. The edition has no
backend (FR-017), so it cannot run one. The realistic actors are the lenders themselves, acting by
hand from the app when they happen to look, and whoever operates the node that serves the bundle,
which would be infrastructure outside the static app.

## 2. What lending exists on ETC today

| Protocol | Kind | Size | Status | Source verified? |
| :-- | :-- | :-- | :-- | :-- |
| Nyke Finance | Pooled money market, described as modelled on Compound | $7.14 TVL, $87.81 active loans (2026-12-11); $957.99 in a 2024 capture | Listed as live; effectively unused | Not checked; oracle not identified |
| HebeSwap | DEX; no lending product found | — | — | — |
| ECSD | Crypto-backed stablecoin (a minting system, not a lending market) | about $4,121 | Listed | Not checked |

DefiLlama lists 12 protocols on ETC in total. No Aave fork and no other Compound fork was found.

## 3. Designs

### 3.1 Ajna (pooled, no oracle)

Read in the repository:

| Item | Finding |
| :-- | :-- |
| Compiler | `pragma solidity 0.8.18` (`ERC20PoolFactory.sol`; README: "currently 0.8.18"). `foundry.toml` sets optimizer on with 0 runs and no EVM version, so the compiler default for 0.8.18 (`paris`) applies |
| Opcodes | Nothing beyond `paris` follows from that; no `PUSH0`, no `BASEFEE`. Not compiled or deployed by this survey |
| Factory | `constructor(address ajna_)` reverts on the zero address and stores the AJNA token; it deploys the pool implementation itself with `new ERC20Pool()` |
| Pools | Created as clones with immutable arguments (`implementation.clone(data)`); no CREATE2 salt in that file. A pool's address therefore follows from the factory's address and its nonce |
| Licence | BUSL-1.1. README: change date "April 1, 2026 or such other date as Licensor may specify on or before April 1, 2026"; change licence to be a GPL-2.0-compatible OSI licence chosen by the licensor. Deployment to other chains is permitted only if no other functional Ajna deployment exists there and the protocol is unmodified |
| Releases | None shown on the repository page; 1,181 commits; no archive notice |

How it replaces the oracle (from memory of the Ajna whitepaper, unverified). Lenders place deposits
in price buckets of their choosing. The lowest bucket that is being lent from sets the "lowest
utilised price". A loan whose debt per unit of collateral rises above that price can be sent to
liquidation by anyone who posts a bond (a "kick"). Collateral is then sold in a falling-price
auction lasting about three days; anyone may buy ("take"), including with the deposit already
sitting in a bucket. The kicker's bond is rewarded or lost depending on where the auction clears
relative to a reference price. Debt left after the auction is settled against reserves and then
against lenders. Interest moves by a fixed step every 12 hours according to utilisation. Pool
reserves are auctioned for AJNA, which is burned.

History:

- June 2023: first deployment.
- September 2023: users were told to repay. A whitehat had reported that a third party could create
  debt on a borrower's behalf, executable in one block with a flash loan. The team described it as a
  flaw in the design of the liquidation mechanism, not a coding error, and removed the kick
  penalty.
- January 2024: relaunch after re-audits, on Ethereum and then Arbitrum, Base, Optimism and
  Polygon; the team cites ten audits in total.
- 2026-08-28/29: news reports say about $775,000 left seven Ethereum pools of "Ajna v2" (about
  $173,700 from one), through the protocol's own liquidation accounting. The team told users to
  withdraw, repay and stop using the protocol; there is no pause. One report says independent
  researchers had two competing reconstructions and no official post-mortem reconciled them. A
  monitoring firm says it warned the project more than an hour before the first transaction. **No
  primary post-mortem was found by this survey.**

On ETC specifically:

- The factory needs an AJNA token address. None exists on 61, so a stand-in token would have to be
  deployed and the reserve auctions would burn it. That is a modification of the deployment's
  meaning even if not of the code, and the licence condition on unmodified deployment would have to
  be read against it.
- Kicks, takes and settlement are open to anyone and someone has to do them. On ETC that means the
  lenders. A lender who does not look for three days can find an auction finished at a price nobody
  bid.
- The lender is the oracle: the price at which a loan can be liquidated is wherever lenders put
  their money. With a handful of lenders that price is whatever the largest one says. A single
  lender can move deposits to lower the utilised price and push a borrower into liquidation; the
  design answers this with withdrawal rules and the bond, and how well that holds with three
  lenders instead of three hundred is untested.

### 3.2 Morpho Blue (isolated markets, oracle as a parameter)

Read in the repository:

| Item | Finding |
| :-- | :-- |
| Compiler | `pragma solidity 0.8.19`. `foundry.toml` default is `evm_version = "cancun"` with `via_ir`, but a `paris` profile is applied to `src/Morpho.sol` and the adaptive-curve interest model, with `bytecode_hash = "none"` |
| Licence | `Morpho.sol` GPL-2.0-or-later, other files MIT (previously BUSL-1.1) |
| Owner | `constructor(address newOwner)` rejects zero. The owner can enable interest models and loan-to-value limits, set a fee and its recipient, and `setOwner`, which checks only that the new owner differs, so ownership can be set to the zero address |
| Oracle | `IOracle(marketParams.oracle).price()` is read in `liquidate` and in the health check behind `borrow` and `withdrawCollateral` |
| Liquidation | Anyone may call `liquidate` on an unhealthy position; the caller receives collateral at an incentive of `min(max, 1/(1 − cursor·(1 − lltv)))`. When collateral reaches zero the remaining debt is subtracted from total supply, so lenders bear it |

It would deploy on ETC. Its address depends on the owner argument, so reproducibility needs the
owner and the salt stated. What it needs that ETC lacks:

- **An oracle.** Candidates: a wrapper over the ETCswap V3 time-weighted price (section 3.4 says
  what that is worth); the HebeSwap feed (reporters unknown); a fixed price for like-for-like pairs,
  which has no use here. Morpho's own oracle wrappers are built around Chainlink-style feeds (from
  memory, unverified), so a TWAP wrapper would be new code.
- **Liquidators.** Nobody runs them. Unlike Ajna there is no auction to wait for: an unliquidated
  position simply stays open while the collateral falls, and the loss goes to lenders.
- **An owner.** It can be renounced after one interest model and the loan-to-value set are enabled,
  which freezes the fee at whatever it was.

### 3.3 Liquity v1-style CDP

Not oracle-free. Minting, liquidation and redemption all read an ETH/USD feed (Chainlink with a
Tellor fallback; from memory, unverified). Its stability pool reduces the need for liquidators to
bring capital, but someone must still call liquidation, and redemption at face value against a wrong
price is itself an attack. It would also mean issuing a second dollar token on a chain that already
has USC and ECSD. Fails FR-011.3.

### 3.4 Markets priced from the ETCswap V3 time-weighted price (Euler v1 style)

**How the V3 oracle works** (Uniswap v3 design; from memory, unverified against source for this
survey). The pool accumulates the tick, which is the logarithm of price, weighted by time. A
time-weighted price over a window is the geometric mean of the prices in force over it. The value
recorded for a block is the price left at the end of the previous block, so a price must survive a
block boundary to count. A pool keeps only as many observations as someone has paid to allocate; a
new pool keeps one. On ETC a 30-minute window is about 138 blocks at 13 seconds, so the WETC/USC
pool would need well over a hundred observation slots. Its current allocation was not read.

**Standard formulas.** Let the window be W blocks, the true price P, and suppose the attacker holds
the price at m·P for k of the W blocks.

- Time-weighted price reported: P·m^(k/W). To move it by a factor F: m = F^(W/k).
- For a pool with liquidity equivalent to a full-range position worth V (half in each asset), the
  quote asset needed to move the price by a factor m is (V/2)·(√m − 1).
- If an arbitrageur trades the price back, the attacker's loss for that one push is
  (V/2)·(√m − 1)²/√m.
- If nobody trades it back, the attacker reverses the swap later and pays only the pool fee twice:
  about 2·f·(V/2)·(√m − 1), where f is the fee tier.
- Concentrated liquidity makes this cheaper, not dearer: once the price leaves the range where the
  liquidity sits there is nothing left to buy and the price can be set anywhere at no further cost.
  The full-range figures below are therefore upper bounds on the attacker's cost.

**Worked example: 30-minute window, W = 138, 1% fee tier, move the price by F.**

Case A: the attacker controls ordering for the whole window (a miner's private chain, or simply no
arbitrageur exists). k = W, so m = F.

| In-range liquidity V | F | Capital needed | Cost (two fees) |
| :-- | :-- | :-- | :-- |
| $5,000 | 1.25 | $295 | $6 |
| $5,000 | 2 | $1,036 | $21 |
| $50,000 | 1.25 | $2,951 | $59 |
| $50,000 | 2 | $10,355 | $207 |
| $500,000 | 1.25 | $29,508 | $590 |
| $500,000 | 2 | $103,553 | $2,071 |

Case B: an arbitrageur with unlimited inventory trades the price back in every block, and the
attacker pushes again every block for all 138.

| In-range liquidity V | F | Loss per block | Loss over 138 blocks |
| :-- | :-- | :-- | :-- |
| $5,000 | 1.25 | $31 | $4,299 |
| $5,000 | 2 | $303 | $41,856 |
| $50,000 | 1.25 | $312 | $42,991 |
| $50,000 | 2 | $3,033 | $418,555 |
| $500,000 | 1.25 | $3,115 | $429,911 |
| $500,000 | 2 | $30,330 | $4,185,552 |

Case C: the attacker holds the price for only k blocks and needs F = 2, full-range pool.

| k of 138 blocks | Spot multiple m needed | Capital at V = $5,000 | at $50,000 | at $500,000 |
| :-- | :-- | :-- | :-- | :-- |
| 69 | 4 | $2,500 | $25,000 | $250,000 |
| 35 | 15.4 | $7,300 | $73,000 | $730,000 |
| 10 | 14,300 | $296,000 | $2.96M | $29.6M |

In a concentrated pool the capital in Case C is capped near the value of one side of the pool,
because the range runs out.

**Why proof-of-work makes Case A the relevant one.** A miner orders its own blocks. A party with a
majority of hashpower can mine the whole window privately, with its own swap in the first block and
its borrow in the last, and publish. The honest network's reward over 138 blocks is about $1,130 at
$5 per ETC, and the attacker keeps the rewards on the chain it publishes. Whether that much
hashpower can be rented is not known (see `etc-bridges.md` section 1.4). Separately, Case A needs no
miner at all when no arbitrageur is present, which is the ordinary condition on ETC: USC on the
chain is in the tens of thousands of dollars in total.

**What the attacker gains.** With a loan-to-value limit λ and a collateral price inflated by F, a
borrower who posts collateral truly worth C borrows λ·F·C and keeps it. The gain is up to
B·(1 − 1/(λF)), where B is what the market has available to lend. At λ = 0.75 and F = 2 that is a
third of the market. The same manipulation downwards liquidates honest borrowers at a discount.

### 3.5 Fixed-term loans with default at expiry only

**Timeswap.** An oracle-free lending market with fixed maturities: borrowers lock collateral, and at
maturity either repay or forfeit it; there is no liquidation before maturity and nothing for a
keeper to do. Pricing comes from its own market-making formula with liquidity providers on the other
side. DefiLlama shows $291,579 in V2 and $43,867 in V1 (2026-12-04). A profile updated in September
2026 reports no major incident. Chains reported vary by source (Arbitrum, Mantle, Polygon, Base,
HyperEVM); none is ETC. Its compiler version, licence and deployment method were not read.

**Two-party term loan in escrow (to be written).** The smallest design that meets every FR-011
condition:

1. A lender posts an offer on-chain and funds it: principal P in one token, collateral required C in
   the other, repayment R, due time T, and an offer expiry.
2. A borrower accepts by depositing C and receives P in the same transaction.
3. Before T the borrower may repay R and take C back.
4. After T, if unrepaid, the lender may take C. There is no deadline on that claim.
5. Until accepted, the lender may withdraw the offer.

Nothing in it reads a price. Nothing has to happen at a particular moment except the borrower's own
repayment. The offer book is contract state and events, readable with an RPC from the contract's
deploy block.

### 3.6 Keepers needed, and who would run them on ETC

| Design | What must be done by someone other than the two parties | Who on ETC |
| :-- | :-- | :-- |
| Compound or Aave fork | Liquidate within minutes; update the oracle | Nobody |
| Morpho Blue | Liquidate; maintain the oracle | Nobody |
| V3-TWAP-priced market | Liquidate; arbitrage the pool every block; pay for observation slots | Nobody |
| Liquity-style CDP | Liquidate; redeem; maintain the oracle | Nobody |
| Ajna | Kick with a bond; take within about three days; settle | Lenders by hand |
| Timeswap | Nothing | — |
| Two-party term loan | Nothing | — |

## 4. FR-011 table, failure mode, disclosure

Legend: ✓ meets, ✗ fails, ? could not be established.

| Design | .1 runs on 61/63 | .2 reproducible | .3 no absent oracle, keeper, governance | .4 member only signer | .5 fee via FeeRouter | .6 Mordor first |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| Nyke (existing) | ✓ (deployed) | ? | ? oracle unknown | ? | ✗ | ? |
| Ajna | ✓ by compiler version; untested | Partly: factory by CREATE2, pools by factory nonce; needs a stand-in AJNA token | Oracle ✓, governance ✓, keepers ✗ unless lenders count | ✓ | Needs a wrapper | Not deployed |
| Morpho Blue + V3 TWAP | ✓ for `Morpho.sol` (`paris`); wrapper is new code | ✓ with owner and salt stated | ✗ pool price below any useful depth; no liquidators; owner until renounced | ✓ | Its own fee goes to a recipient the owner sets; would have to be the FeeRouter treasury and disclosed | Not deployed |
| Morpho Blue + HebeSwap feed | ✓ | ✓ | ✗ unknown reporters | ✓ | as above | Feed lists a Mordor contract |
| Liquity-style CDP | ? | ? | ✗ | ✓ | ✗ | Not deployed |
| Timeswap | ? | ? | ✓ | ✓ | Needs a wrapper | Not deployed |
| Two-party term loan | ✓ by construction | ✓ by construction | ✓ | ✓ | ✓ one service on principal at origination, rate 0 at launch | Required |

| Design | How a member loses funds | What must be said before signature |
| :-- | :-- | :-- |
| Any oracle-priced market | Lender: the price is pushed up, a borrower takes more than the collateral is worth and leaves. Borrower: the price is pushed down and the position is liquidated at a discount | The pool the price comes from, its depth in dollars at the time of signing, and that a party able to order blocks for the window can set the price |
| Ajna | Lender: a loan is not kicked or an auction gets no bid, and the shortfall is taken from deposits; or an accounting flaw of the kind reported in August 2026. Borrower: lenders move their deposits and the loan becomes liquidatable; collateral is sold in an auction few are watching | That lenders set the liquidation price; that liquidation needs someone to act within days; that the contracts cannot be paused; the incident history |
| Morpho Blue | As the first row; also no liquidator arrives and bad debt is written off against lenders | As the first row, plus that nobody is committed to liquidating |
| Timeswap | Lender: receives collateral worth less than what was lent. Borrower: forfeits collateral at maturity. Liquidity provider: holds the worse side of every default | The maturity, what is received in each outcome, that there is no early exit except by trading the position |
| Two-party term loan | Lender: the collateral is worth less than R at T and the borrower walks away; this is the design, not a failure. Borrower: misses T and loses all of C, however little was owed. Either: the stablecoin's issuer deny-lists the contract or a party, and a repayment or a claim cannot move. Either: a deep reorg near T undoes a repayment | P, C, R and T exactly; that the lender's only recourse is C; that repayment after T is not accepted; that USC can be frozen by its issuer; that nothing in the app will remind or act for them |

## 5. Mechanism design

**Liquidation with no keepers.** A price-triggered liquidation is a race that pays the first party
to act, and it protects lenders only if the race is run within minutes. Where nobody races, the
incentive does nothing and the design degrades to "lenders absorb whatever happens". A lender can
liquidate by hand, but then the lender is providing a monitoring service to the pool for a
liquidator's fee that is sized for bots on a liquid chain. The only liquidation rule that stays
incentive-compatible with no third party is one whose trigger does not move: time. At expiry the
borrower repays if the collateral is worth more than the repayment and defaults otherwise; the
lender claims when convenient. No one needs to be fast and no one can gain by being first.

What that costs: the lender has written the borrower a put option on the collateral, struck at R,
expiring at T. The interest has to pay for the option as well as for time. Lenders will therefore
ask for heavy over-collateral and short terms, and the market will be small. That is an honest
description of lending on this chain.

**Lender as oracle (Ajna).** Replacing a price feed with lenders' chosen prices is sound when there
are many lenders and deposits are competitive, because a lender who prices too high is lent from
first and bears the first loss, and one who prices too low earns nothing. With few lenders the
utilised price is set by one or two deposits. The largest lender can withdraw or re-bucket to move
it, which turns "no oracle" into "the largest lender is the oracle". The bond that a kicker posts is
meant to make a wrongful liquidation costly; its reference price is itself derived from pool state,
so on a thin pool the same party influences both. The August 2026 loss was in this internal
accounting, by every report read.

**Manipulation cost against extractable value.** A market priced from a pool is safe only if, for
every F, the cost of moving the time-weighted price by F exceeds B·(1 − 1/(λF)). Minimising over F
with the formulas in 3.4 gives the largest safe ratio of lendable funds B to pool liquidity V:

| Who the attacker is | Arbitrage | Largest safe B/V at λ = 0.5 | at 0.75 | at 0.8 |
| :-- | :-- | :-- | :-- | :-- |
| Not a miner | Every block, unlimited inventory | 65 | 24 | 18 |
| Not a miner | Every 10th block | 6.5 | 2.4 | 1.8 |
| Not a miner | Once in the window | 0.47 | 0.17 | 0.13 |
| Anyone | None | 0.02 | 0.012 | 0.011 |
| Majority of hashpower for the window | Irrelevant: it excludes the arbitrageur | Bounded by the cost of the hashpower (about $1,100 of rewards for 30 minutes at $5), not by V | | |

Model: full-range pool, 1% fee, W = 138. Each time the price is traded back the attacker pushes
again and loses (V/2)·(√F − 1)²/√F plus one fee; with no arbitrage the cost is two fees. The ratio
is the minimum over F of cost divided by (1 − 1/(λF)).

The first row is the result usually quoted for Ethereum, where competitive arbitrage in every block
is a fact. On ETC the rows that describe reality are the third and fourth.

## 6. Recommendation

**Design to take forward: two-party, fixed-term, over-collateralised loans with default at expiry
only, and an on-chain offer book.** It is the only design here that meets all six FR-011 conditions
without a judgement call, and it needs nothing but an RPC and the member's own signature.

Specification points the evidence supports:

- One immutable contract, no owner, no upgrade path, built for `paris` or `shanghai`, deployed
  through the CREATE2 proxy with the salt and init-code hash recorded, as HashPerp's are.
- WETC and USC as the only assets at first, in both directions. Native ETC is wrapped in the same
  transaction by the app, not held raw.
- Offers are funded when posted, so an offer shown is an offer that can be taken. The book is read
  from contract state and events from the recorded deploy block.
- T is a timestamp with a short grace period, so that a repayment mined a block late or reorged
  near the boundary is not a total loss. Terms of days, not minutes.
- No partial liquidation, no top-up requirement, no price read anywhere, including for display
  inside the contract. The app may show the pool price beside an offer as information, with the
  pool's depth stated.
- Fee: one FeeRouter service, `ConfigOnly`, charged on principal at origination, rate 0 at launch,
  capped like the other services, with the member's `maxFeeBps` as consent.
- The stablecoin's issuer can freeze. The contract should let each side withdraw what is theirs
  independently, so that a freeze on one party or one token does not trap the other asset.

**Minimum pool depth for an oracle-priced market.** Under the assumptions that (a) the price is a
30-minute time-weighted price from a single V3 pool, (b) the loan-to-value limit is 0.75, and (c)
arbitrage happens about once per window, which is generous for ETC, the pool's in-range liquidity
must be at least about **6 times the funds the market can lend** (B ≤ 0.17·V). For the $2,360
pool that is a market of about $400. A $50,000 market would need about $295,000 in the pool and the
arbitrage inventory to defend it, against $23,406 in all of ETCswap V3. And none of this holds
against a party with a majority of hashpower for the window: for that, the market's lendable funds
must stay below what the hashpower costs, which at 30 minutes is of the order of $1,000. Lengthening
the window raises that bound in proportion (about $2,300 of rewards per hour at $5) and makes the
price correspondingly stale. The conclusion is that no reachable depth makes a pool-priced market
safe on ETC at a size worth having.

**Conditions before Ajna is reconsidered:** a primary post-mortem of the August 2026 loss and a
fixed release; confirmation of the licence terms now in force and of whether a stand-in token
counts as an unmodified deployment; and a Mordor trial in which lenders, by hand from the app,
actually carry loans through kick, take and settlement.

**What to deploy on Mordor first:**

1. The term-loan contract through the CREATE2 proxy, with two test tokens standing in for WETC and
   USC. (USC is recorded on Mordor at the mainnet address but was never verified there, and no
   WETC is configured for Mordor.) One of the test tokens should have a deny list, to exercise the
   freeze cases.
2. The full life of a loan in both directions: post, withdraw, accept, repay, default and claim,
   the boundary at T and the grace period, a frozen borrower, a frozen lender, a frozen contract
   address.
3. A read-only measurement, with no funds: on chain 61, record the WETC/USC pool's observation
   allocation, its in-range liquidity and how often its price is traded back after a move. Those
   three numbers replace the assumptions in the table above with facts, and they are what a later
   spec for any priced market would need.

## Not verified

- Anything on-chain: the Arachnid proxy on 61 and 63 (repository records only), the HebeSwap Oracle
  contracts, Nyke's contracts and price source, USC's freeze, pause and upgrade functions.
- The current depth and observation allocation of the WETC/USC pool. The $2,360 figure is from
  `research.md` and is undated; GeckoTerminal and the ETCswap info site could not be reached.
- USC supply on ETC (two DefiLlama figures disagree).
- The Ajna incident of August 2026: only news reports were read; no post-mortem, no transaction,
  no statement from the project was opened. Which function was abused is unknown.
- Ajna's licence as it stands after 2026-04-01 (the README allows the licensor to have named
  another date), its full Additional Use Grant text (the LICENSE header did not load), and whether
  the project is still maintained.
- Ajna mechanics in section 3.1 beyond what the factory source shows, and the Uniswap V3 oracle
  mechanics in section 3.4: from memory, unverified.
- That Ajna and Morpho bytecode runs on 61: inferred from compiler version and EVM target. Nothing
  was compiled or deployed.
- Morpho's own oracle wrappers and how Morpho is deployed on other chains: from memory, unverified.
- Liquity v1's oracle arrangement and compiler version: from memory, unverified.
- Timeswap: compiler version, licence, deployment method, current version, and chain list.
- ECSD's price feed; whether the HebeSwap Oracle is what it reads; who may update that oracle.
- ETC price and hashrate on the research date; whether a majority of Etchash hashpower can be
  rented. The $5 price and the reward figures are assumptions stated where used.
- Activation of any ETC upgrade after 2026-12-29 (ECIPs repository only; call notes not opened).

## Sources

All read on 2027-01-01. "Opened" means the page was read; "search summary" means only the search
result's summary was read because the host could not be opened.

Repository files (opened):
- `/home/user/fairwins-classic/specs/128-etc-network-edition/spec.md` (FR-011, FR-017)
- `/home/user/fairwins-classic/specs/128-etc-network-edition/research.md` (R7, R8, R10)
- `/home/user/fairwins-classic/deployments/hashperp-create2.json`, `deployments/etc-chain61-v2.json`
- `/home/user/fairwins-classic/scripts/deploy/deploy-account-stack.js`
- `/home/user/fairwins-classic/frontend/src/config/networks.js`

Opened on GitHub:
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1104.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1109.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1111.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1121.md
- https://github.com/ethereumclassic/ECIPs/blob/master/_specs/ecip-1130.md
- https://github.com/ethereumclassic/ECIPs/commits/master/
- https://github.com/ajna-finance/ajna-core (README)
- https://github.com/ajna-finance/ajna-core/blob/master/foundry.toml
- https://github.com/ajna-finance/ajna-core/blob/master/src/ERC20PoolFactory.sol
- https://github.com/ajna-finance/ajna-core/blob/master/LICENSE (body only; header fields did not load)
- https://github.com/morpho-org/morpho-blue (README)
- https://github.com/morpho-org/morpho-blue/blob/main/foundry.toml
- https://github.com/morpho-org/morpho-blue/blob/main/src/Morpho.sol
- https://github.com/HebePlatform/Oracle

Search summaries (pages not opened):
- https://defillama.com/chain/EthereumClassic ; https://defillama.com/protocol/etcswap-v3 ; https://defillama.com/protocol/etcswap-v2 ; https://defillama.com/protocol/hebeswap ; https://defillama.com/stablecoin/classic-usd
- https://defillama.com/protocol/nyke-finance ; https://alphagrowth.io/nyke-finance
- https://defillama.com/oracles/hebeswap/ethereumclassic ; https://defillama.com/protocol/ethereum-classic-stable-dollar
- https://medium.com/djed-alliance/ecsd-ethereum-classics-native-stablecoin-built-with-djed-stablecoin-protocol-c90d1dcfc160
- https://mirror.xyz/0xc1112dbbcA87aAE49CAfe4F3aE065E1B0dDd5bbB/x0L6K7NVnpCY83tRMZNSAkZfe6fQKP-9JfdEwEVirVc (Ajna vulnerability post-mortem, 2023)
- https://www.accessnewswire.com/newsroom/en/blockchain-and-cryptocurrency/ajna-protocol-completes-audits-and-relaunches-on-mainnet-and-l2s-824027
- https://www.globenewswire.com/news-release/2024/01/10/2807307/0/en/Ajna-Is-Back-On-Summer-fi-with-Token-Rewards.html
- https://github.com/ajna-finance/audits
- https://www.cryptotimes.io/2026/08/29/ajna-v2-loses-775k-on-ethereum-after-attacker-exploits-liquidation-math/
- https://threatcluster.io/cluster/ajna-protocol-exploit-775400-lost-in-defi-attack-162a29ec
- https://cryptoticker.io/en/ajna-defi-lending-exploit-immutable-contract/
- https://coinalertnews.com/news/2026/08/29/ajna-protocol-defi-exploit
- https://blog.uniswap.org/uniswap-v3-oracles (TWAP oracles under proof of stake)
- https://eprint.iacr.org/2022/445 (TWAP oracle attacks)
- https://chaoslabs.xyz/posts/chaos-labs-uniswap-v3-twap-market-risk
- https://medium.com/eulerfinance/uniswap-oracle-attack-simulator-42d18adf65af
- https://defillama.com/protocol/timeswap ; https://DeFiLlama.com/protocol/timeswap-v2 ; https://timeswap.gitbook.io/docs ; https://www.rootdata.com/projects/detail/timeswap?k=MzA5OA%3D%3D
- https://cc.ethereumclassic.org/calls/57 (block reward 1.6384 ETC from block 25,000,001, 2026-07-22)

Arithmetic in sections 3.4, 5 and 6 was computed for this survey from the formulas stated; the
scripts are `/tmp/claude-0/s/328343854309/scratchpad/twap.py` and
`/tmp/claude-0/s/328343854309/scratchpad/twap2.py`.
