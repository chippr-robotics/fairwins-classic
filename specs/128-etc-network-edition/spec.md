# Feature Specification: ETC network edition

**Feature Branch**: `128-etc-network-edition`

**Created**: 2027-01-01

**Status**: Reserved. Plan and tasks follow in the feature pull request.

**Input**: "We need to make a version of FairWins that is for Ethereum Classic only. It should support
Mordor and ETC mainnet. Only areas with deployments on those networks should be considered as needed.
This version will be distributed as part of a network specific deployment. Bridges which are known to
work on ETC, stable coins, and exchanges should be included. Lending and other protocols which can be
deterministically deployed to the networks should be included. All services should be accessible
without needing to navigate to any 3rd party apps." Tracking issue: #1815. Backlog item: B-077.

## Problem statement

FairWins ships as one build that offers eleven EVM networks and Bitcoin. A distribution made for
Ethereum Classic needs a build that offers Ethereum Classic (chain 61) and Mordor (chain 63) and
nothing else. No such build can be made today:

- **A tenant's network list does nothing.** A tenant manifest may list its networks, and the list is
  validated, but no product code reads it. A tenant that lists only 61 and 63 still shows, scans and
  offers every network.
- **The edition's home is another chain.** Membership, the apps catalog, backup pointers and the
  default network are fixed to Polygon on a mainnet build and to Amoy on a testnet build. A build
  pinned to Ethereum Classic reads membership and the apps it runs from Polygon.
- **Ethereum Classic falls back to Polygon.** The active-network table has no row for 61, so a 61
  build names itself "Polygon" and uses Polygon's RPC and explorer in the places that read it. Native
  balances are valued at the POL price.
- **Features that cannot work there are still offered.** Predict, Collect, Earn, Stake, Bridge, perps
  and Bitcoin appear or deep-link in a build whose networks have none of them. Five feature switches
  (`pools`, `staking`, `bridge`, `callsigns`, `bitcoin`) are read by nothing.
- **The two networks are not equal.** Mordor records nearly the whole estate. Ethereum Classic records
  the custody contracts and the passkey account stack only.
- **Two things the edition must have do not exist.** There is no bridge and no lending integration
  for either network, and none is researched in this repository.

What already works in-app on Ethereum Classic: swaps on ETCswap V3, wrap and unwrap of ETC, Classic
USD (USC) as the stablecoin, vault custody, message signing, hardware wallets and legacy recovery.

## Scope

- A network edition: a tenant whose build is bounded to a stated list of networks, with Ethereum
  Classic as the first one.
- In the edition, every home that is a fixed chain today (membership, apps catalog, backup pointers,
  default network) is one of the edition's own networks.
- A surface is offered on a network only when what it needs is recorded as deployed on that network.
  The Ethereum Classic build gains surfaces as deployments are recorded, with no code change.
- Everything offered is completed in the app. Nothing requires opening another application.
- The rule by which a third-party or self-deployed protocol is admitted to the edition.

Out of scope for this spec, each as its own spec under #1815: the bridge integration, the lending
integration, and any other newly deployed protocol. This spec states what they must satisfy; it does
not choose them. Also out of scope: changing any contract, deploying to Ethereum Classic (deployments
are run by an operator from the existing runbooks), and any change to the default FairWins build.

## User Scenarios & Testing

### User Story 1 - Two networks and no others (Priority: P1)

A member of the edition sees Ethereum Classic on the mainnet build and Mordor on the testnet build.
No other network is named, selectable, scanned or read.

**Why this priority**: this is the edition. Without it the build is FairWins with a different logo.

**Independent Test**: build the edition for each cohort, open every surface that lists networks, and
record every network request. No request goes to another chain's RPC and no other network is named.

1. **Given** the mainnet build, **When** the member opens the network panel, the portfolio, an asset
   picker, the address book, vault creation and address screening, **Then** Ethereum Classic is the
   only network in each.
2. **Given** a wallet connected on another network, **When** the app loads, **Then** it says the
   edition runs on Ethereum Classic and offers the switch. It does not treat the other network as
   supported.
3. **Given** the edition, **When** a total or a screening verdict is shown, **Then** it covers the
   edition's networks only and is not labelled partial for a chain the edition does not have.
4. **Given** the edition, **Then** no Bitcoin, Solana or other non-EVM surface is offered.
5. **Given** a native ETC balance, **Then** its fiat value comes from an ETC price. Where none can be
   read, the value is shown as unavailable.

### User Story 2 - Only what exists there (Priority: P1)

A member sees only the features whose contracts or venue exist on the network they are on. A feature
that does not is absent from the menu, from search, from its route and from a deep link.

**Why this priority**: a present-but-broken surface in a build made for one network reads as the
network being broken.

**Independent Test**: for each feature, open its menu entry, its route and its deep link in each
build. Compare with the deployment record of that network.

1. **Given** the Ethereum Classic build today, **Then** swap, wrap, custody, verify, hardware wallets
   and recovery are offered, and wagers, pools, membership purchase, token mint and the apps catalog
   are not.
2. **Given** a contract is later recorded for Ethereum Classic, **When** the build is remade,
   **Then** its surface is offered, with no other change.
3. **Given** a feature that is absent, **When** a member follows an old link to it, **Then** they are
   told it is not part of this edition, and sent to the home screen.
4. **Given** the Mordor build, **Then** every surface Mordor records is offered, including swaps
   where the exchange is deployed there.
5. **Given** Predict, Collect, perps, staking, callsigns and Bitcoin, **Then** none appears in either
   build.

### User Story 3 - Membership and apps live on the edition's own network (Priority: P1)

A member buys and holds membership on the edition's network, and the apps the edition runs are the
ones curated on that network.

**Why this priority**: membership is a payment. Reading it from a chain the edition does not offer
sends a member's money where the edition will never look. The apps catalog decides which code runs.

**Independent Test**: on the Mordor build, buy a membership and confirm the purchase, the tier read
and the role checks all use Mordor. Confirm the catalog is Mordor's.

1. **Given** the Mordor build, **When** a member buys a membership, **Then** the payment and the
   record are on Mordor, and the contracts that gate wagers and pools there accept it.
2. **Given** the Ethereum Classic build before membership is recorded there, **Then** no purchase is
   offered and nothing reads another chain for it.
3. **Given** either build, **Then** the apps catalog and every package it launches come from that
   build's own network.
4. **Given** the default FairWins build, **Then** membership and the catalog resolve exactly as they
   do today.

### User Story 4 - Everything is done in the app (Priority: P2)

A member completes every offered action without leaving the app. Links to another application are
never the way to finish something.

**Why this priority**: the edition is distributed with the network. It cannot depend on a site the
distribution does not carry.

**Independent Test**: complete each offered action end to end with outbound navigation blocked.

1. **Given** a swap, a wrap, a stablecoin payment, a vault action or a membership purchase, **Then**
   the member signs and sees the result in the app.
2. **Given** any surface in the edition, **Then** a link that leaves the app is either a block
   explorer reference or a legal or support link. None is a step in a flow.
3. **Given** a service that an action depends on is not reachable, **Then** the action says so and
   names what is missing. It does not send the member elsewhere to do it.
4. **Given** a deployment with an RPC endpoint and no gateway, **Then** every offered action still
   completes, and the surfaces that need a gateway are absent.

### User Story 5 - Move value in and out (Priority: P2)

A member brings value to Ethereum Classic and takes it out, from inside the app, and is told who they
are trusting when they do. The integration is its own spec, and the edition ships without a bridge
until that spec admits one.

**Independent Test**: defined by the bridge spec. This spec requires the conditions in FR-012.

### User Story 6 - Lend, borrow and other protocols (Priority: P3)

A member uses lending and other protocols that were deployed to these networks reproducibly. Each
integration is its own spec.

**Independent Test**: defined by each protocol's spec. This spec requires the conditions in FR-011.

### Edge Cases

- A member holds a vault or a legacy account recorded on a network the edition does not offer. The
  record stays in storage and in backups; the edition does not list it and does not delete it.
- A backup made in the default build is restored in the edition, or the reverse.
- A passkey member on a network with no bundler: sign-in works, a send is refused with the reason
  before the tap, and a wallet that can sign is named as the way to act.
- The one public RPC for Ethereum Classic is unreachable. Reads are shown as unreadable, never as
  zero.
- A surface's contract is recorded on Mordor and not on Ethereum Classic. The two builds differ, and
  neither reads the other.
- Screening on a network with no list at all: the verdict says the network is not covered. It is
  never "clear".

## Requirements

### Functional Requirements

- **FR-001**: A tenant MUST be able to bound its build to a stated list of networks per cohort. Every
  network roster the product uses MUST respect that bound: the network panel, wallet configuration,
  portfolio, asset pickers, swap pairs, address book, vault creation and queue, screening, estate
  reads, the apps host and the landing page. A tenant MAY state that it ships one bundle per network;
  each such bundle is bound to one network, the one it is built for, and to no other the tenant lists.
- **FR-002**: A bounded build MUST NOT send a read or a write to a network outside its bound. A
  connected wallet on such a network is treated as an unsupported network. Nothing is signed for it,
  and a request that names it (a link, a scanned code, an address, a document) MUST be refused with a
  sentence naming that network and the one the bundle serves, never applied to the bundle's network.
- **FR-003**: The bound MUST come from the tenant manifest and nowhere else. An empty bound for the
  cohort being built MUST fail the build.
- **FR-004**: The default tenant MUST behave exactly as it does today.
- **FR-005**: In a bounded build, the membership home, the apps catalog home, the backup pointer home,
  the default network and the testnet and mainnet pair MUST each be a network inside the bound. They
  MUST be stated once per tenant and MUST NOT be repeated as literals.
- **FR-006**: Membership MUST be bought, recorded and read on the same network. A purchase MUST NOT
  be offered where the membership contract is not recorded.
- **FR-007**: A surface MUST be offered on a network only when the contracts or the venue it needs
  are recorded for that network. Absence MUST remove the menu entry, the search result, the route and
  the deep link together.
- **FR-008**: Every feature switch in the tenant feature catalog MUST be honoured by the surface it
  names, at the route as well as the menu. Perps MUST have a switch.
- **FR-009**: Non-EVM networks MUST be absent from the edition: no Bitcoin wallet, receive address,
  asset row or recovery scan.
- **FR-010**: Every action the edition offers MUST be completed in the app. A link to another
  application MUST NOT be a step in any flow.
  *Owner exception, 2027-01-01*: Trezor is hidden by default, and a member may turn it on for their
  own device. A Trezor turned on this way opens Trezor's hosted page (connect.trezor.io) to connect
  and to sign. That is the one accepted third-party step, and the setting says so before it is used.
- **FR-011**: A protocol is admitted to the edition only when all of the following hold. Each
  admission is its own spec.
  1. Its contracts run on the networks as they are today. It does not need an opcode, a transaction
     type or a precompile the networks lack.
  2. Its deployment can be reproduced: the bytecode is built from published source, and the address
     follows from the bytecode and stated inputs.
  3. It does not depend on a price oracle, a keeper or a governance body that does not exist on the
     network. A price taken from a pool MUST state that pool's depth as a limit of the design.
  4. The member is the only signer and the app takes no custody.
  5. Any platform fee is a FeeRouter service, disclosed before signature.
  6. It is deployed and exercised on Mordor before Ethereum Classic.
- **FR-012**: A bridge is admitted only when, in addition to FR-011, the member is told before
  signing who holds or validates the value in transit, what happens to a transfer that is not
  completed, and how long it takes. A bridge that is not working MUST NOT be offered.
- **FR-013**: The edition MUST state the screening coverage of its networks truthfully. A network
  with no list is reported as not covered.
- **FR-014**: The edition's identity (name, marks, links, legal texts) MUST come from its tenant
  manifest. Text that names other networks or venues the edition lacks MUST NOT appear.
- **FR-015**: The edition's security policy for outbound connections MUST allow only what the edition
  uses.
- **FR-016**: Records a member holds for networks outside the bound MUST be kept and not shown.

- **FR-017**: Every action the edition offers MUST work with nothing but an RPC endpoint for the
  edition's networks. The edition has no FairWins gateway and no build of it takes a gateway address;
  every surface that needs one (relayed actions, the assistant, token news, the member API) MUST be
  absent.
- **FR-018**: The RPC endpoint MUST be settable by the deployment and by the member, including a node
  on the same machine.

### Clarifications

Session 2027-01-01:

- **Identity**: tenant id `classic`, display name "FairWins Classic", domain `classic.fairwins.app`.
  The id cannot change once any deployment is recorded under it.
- **Distribution**: an RPC-only core. The edition may be shipped with a node or as static files, so
  nothing it offers may require FairWins-run infrastructure. Amended by the owner, 2027-01-01: "no
  relayer url" (FR-017), and "single network bundle should only sign for the single network"
  (FR-001, FR-002).
- **Bridge**: research first. No bridge could be confirmed as operating for Ethereum Classic, so the
  edition ships without one. A separate spec surveys candidates against FR-011 and FR-012 and
  proposes one.
- **Wager terms without IPFS** (owner decision, 2027-01-01): the edition stores a
  wager's terms on the network, still encrypted, as a message of at most 280 bytes. No pinning
  account is bundled, because it needs an API key. An upload endpoint stays optional configuration,
  set by the deployment or by the member, and serves data backups only: terms stay on the network
  where one is set, because the other party could not count on reading one party's own node. This is what lets
  creating a wager meet FR-017. Format and limits: `contracts/inline-terms.md`.

### Key Entities

- **Network bound**: the networks a tenant's build may use, per cohort. Read from the manifest.
- **Edition home**: the one network per cohort that holds membership, the apps catalog and backup
  pointers for a bounded tenant.
- **Surface availability**: for a surface and a network, whether what the surface needs is recorded
  there.

## Success Criteria

### Measurable Outcomes

- **SC-001**: In both builds of the edition, a recorded session across every surface contains no
  request to a network outside the bound.
- **SC-002**: No surface in either build names a network, venue or asset the edition does not have.
- **SC-003**: Every offered action is completed with outbound navigation blocked.
- **SC-004**: The default FairWins build is unchanged: its existing tests pass without edits to their
  expectations.
- **SC-005**: Recording a contract for Ethereum Classic and rebuilding is the only step needed for
  its surface to appear.
- **SC-006**: A membership bought in the Mordor build is accepted by Mordor's own wager and pool
  contracts.

## Assumptions

- One build serves one cohort, as today. The edition is two builds: Ethereum Classic for mainnet and
  Mordor for testnet.
- The edition uses the platform's existing contracts on Mordor and Ethereum Classic. It does not
  deploy a second set.
- Deploying the rest of the estate to Ethereum Classic is operator work, tracked separately. It needs
  a decision on the sanctions list for a chain where no public oracle is published.
- Ethereum Classic today runs bytecode that uses `PUSH0`. It has no `MCOPY`, no transient storage, no
  `BASEFEE` and no fee-market transactions. A network upgrade that changes this is not assumed.
- Spec 119 (draft) routes every RPC call through the FairWins API. The edition cannot adopt that as
  written, because it must run with no FairWins service. Whichever lands second states how the two
  fit.
- Classic USD has no transfer-by-authorization, so payments in it are sent by the member and are not
  relayed.
- Native DAO launch stays unavailable on these networks. Tracking and governing an existing DAO stays
  available.
