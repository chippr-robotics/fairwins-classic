# Implementation Plan: ETC network edition

**Branch**: `128-etc-network-edition` (long-lived; work arrives by pull request from
`claude/affectionate-meitner-trm9fy`) | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/128-etc-network-edition/spec.md`; code and deployment
survey recorded in [research.md](research.md). Tracking issue #1815, backlog B-077.

## Summary

FairWins Classic is a tenant (`classic`) whose build offers Ethereum Classic (61) on mainnet and
Mordor (63) on testnet, and nothing else. Three changes make that possible, in this order:

1. **The network bound.** The tenant manifest's `settings.chains` becomes the roster. `NETWORKS` is
   narrowed to it once, at module load, so every roster derived from `NETWORKS` is bounded without
   editing its consumers. Tables that do not derive from `NETWORKS` (wagmi's chain list, the
   contract maps, non-EVM networks) are intersected with it.
2. **The edition home.** A new optional manifest block, `settings.chains.home`, names one chain per
   cohort. It replaces the three literals (`PRIMARY_CHAIN_ID`, `MAINNET_CHAIN_ID`,
   `TESTNET_CHAIN_ID`) for a tenant that states it. The cohort resolver functions do not change.
3. **Surface availability.** One table says what each feature needs on a chain (a recorded contract,
   a network capability, a gateway). Menu, search, route and deep link all ask it. Five inert
   feature switches get consumers, and perps gets a switch.

The default tenant lists every chain it serves today and states no home, so it resolves exactly as
it does now. Nothing in `contracts/` changes. No dependency is added.

The work stays on its own branch. It is not promoted to `main`. Only the spec reservation merged
into `staging`.

## Technical Context

**Language/Version**: React 18 + Vite (frontend), Node 22 (validator, build scripts). Existing stack.

**Primary Dependencies**: none added. The root lockfile is not touched (spec 075).

**Storage**: none new. Member records for chains outside the bound stay in `userStorage` and in
backups, unread (FR-016).

**Testing**: Vitest for the pure bound and availability functions and for each re-pointed consumer;
`node --test` for the manifest validator; Cypress no-chain tier run once more with
`VITE_TENANT_ID=classic` for the three no-chain flows in the coverage matrix; the on-chain tier for
`etc-edition.membership-home`.

**Target Platform**: static web bundle (own origin, or shipped beside a node), PWA. Native shells
are out of scope for the first release: the manifest carries no `native` block, which the existing
rule reads as "no native channel".

**Project Type**: frontend feature plus tenant configuration. No gateway module, no contract.

**Performance Goals**: none new. The edition reads one chain, so estate reads get cheaper.

**Constraints**:
- RPC-only core (FR-017). With no gateway URL in the build, every offered action completes and every
  gateway-backed surface is absent.
- Default tenant unchanged (FR-004, SC-004). Existing tests pass without edits to expectations.
- Ethereum Classic has no `MCOPY`, transient storage, `BASEFEE` or fee-market transactions. It does
  run `PUSH0`.
- One build is one cohort, as today.

**Scale/Scope**: about 40 files in `frontend/src`, the manifest schema and validator, one new tenant
directory, the Dockerfile. Five slices, each its own pull request into the edition branch.

## Constitution Check

| Principle | Holds? | Note |
|---|---|---|
| I. Security-first contracts | Yes | No contract change. Protocols admitted later (bridge, lending) are separate specs with their own review. |
| II. Test-first | Yes | Each slice lands with its tests. The bound and the availability table are pure functions tested against injected manifests. |
| III. Honest state | Yes, and tightened | A 61 build stops naming itself Polygon and stops valuing ETC at the POL price. A surface with no recorded contract is absent. Reads never cross the bound. |
| IV. Fail loudly | Yes | An empty bound, a home outside the bound, or a home in the wrong cohort fails the validator and the build. |
| V. Accessible frontend | Yes | No new component beyond an "unsupported network" notice and a "not part of this edition" redirect notice, both on existing patterns. |
| Multi-agent workflow | Deviation, recorded | See Complexity Tracking: the work lands on a long-lived branch, not `staging`. |

Re-checked after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/128-etc-network-edition/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── network-bound.md
│   └── surface-availability.md
└── tasks.md
```

### Source Code (repository root)

```text
tenants/
├── manifest.schema.json            # + settings.chains.home
├── features.json                   # + perps, cross-chain-recovery
├── fairwins/manifest.json          # chains made complete (no behaviour change)
└── classic/manifest.json           # new tenant

scripts/tenants/validate-tenant-manifest.js   # home rules, empty-bound rule

frontend/src/config/
├── networkBound.js                 # new: pure bound + home resolution
├── surfaceAvailability.js          # new: feature → what it needs on a chain
├── networks.js                     # three constants derive from home; NETWORKS narrowed in place
├── contracts.js                    # NETWORK_INFO_BY_CHAIN from NETWORKS; no Polygon fallback
├── tenant.js                       # tenantHomeChainId()
└── appNav.js                       # nav reads surfaceAvailability

frontend/src/wagmi.js               # chain list intersected with the bound
frontend/src/App.jsx                # routes ask surfaceAvailability
frontend/src/pages/WalletPage.jsx   # tabs ask surfaceAvailability
frontend/src/hooks/usePriceConversion.js   # native price by chain, not POL
frontend/src/test/edition/          # new tests

Dockerfile                          # ETC and Mordor build arguments
```

**Structure Decision**: two new pure modules under `frontend/src/config/`, consumed by the existing
seams. No new package, no new service.

## Slices

Each slice is one pull request into `128-etc-network-edition`, merged when CI is green.

| Slice | Delivers | Spec coverage |
|---|---|---|
| S1 | Network bound, edition home, `classic` manifest (draft), validator rules, wagmi and contract-map intersection, no Polygon fallback | FR-001 to FR-006, US1, US3 |
| S2 | Surface availability table; route and deep-link gates; consumers for `pools`, `staking`, `bridge`, `callsigns`, `bitcoin`; new `perps` and `cross-chain-recovery` switches | FR-007 to FR-009, US2 |
| S3 | Edition-true copy and values: ETC price source, wallet auto-switch target, landing page, settings cards, error text | FR-014, US1.5 |
| S4 | RPC-only audit of every gateway consumer; link-out audit; Dockerfile arguments; Mordor exchange addresses; outbound policy for the edition; manifest to `live` | FR-010, FR-015, FR-017, FR-018, US4 |
| S5 | Cypress: the no-chain tier under `VITE_TENANT_ID=classic`; on-chain membership purchase on the edition home | matrix rows, SC-001 to SC-006 |

Separate specs under #1815, not part of this plan: the bridge survey, the lending integration, and
the operator deployment of the remaining estate to chain 61.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| Feature pull requests target `128-etc-network-edition`, not `staging` | The owner's instruction: the edition stays on its own branch until it is forked into its own project | Landing in `staging` would put the edition on the release train for a product it is leaving |
| Three cohort constants in `networks.js` become derived | The edition's membership and catalog home must be its own chain (FR-005) | A second resolver beside the constants would leave every existing reader on Polygon |
| `check-promotion-config` will report those three constants on any future promotion | That gate exists to make a cohort change a reviewed decision. It is not edited here | Editing the gate to accept the change would remove the review it forces |
| `close-linked-issues.yml` does not run for this branch | It acts on merges into `staging` only | Issues closed by edition work are closed by hand and read back |
