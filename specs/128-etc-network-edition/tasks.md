# Tasks: ETC network edition

**Input**: Design documents from `/specs/128-etc-network-edition/` (spec.md, plan.md, research.md,
data-model.md, contracts/network-bound.md, contracts/surface-availability.md, quickstart.md)

**Tests**: included. Constitution II applies: every behaviour task lands with the test that proves
it, and a coverage-matrix row moves from `absent` to `covered` only when its Cypress spec exists.

**Organization**: five slices, each one pull request into `128-etc-network-edition`. Slice 1 alone
gives a build that shows two networks and reads its own membership. Owners follow
`.claude/agents/README.md`; `witness` runs the gates after every slice.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [x] T001 Confirm the install is healthy (`node scripts/deps/check-dependency-hygiene.js`). If
      `node_modules` is absent run `npm run deps:reinstall`, never plain `npm install` (spec 075).
      This feature adds no dependency; the lockfile ends byte-identical.
- [ ] T002 Create the long-lived branch `128-etc-network-edition` from `origin/staging` once the
      reservation is merged, and open every slice as a pull request into it.

## Phase 2: Slice 1 — network bound and edition home (US1, US3; FR-001 to FR-006)

Owner: `satchel` (cohort and estate read layer), `mark` (manifest, validator, Dockerfile).

- [x] T003 [P] [US1] Add `settings.chains.home` (`mainnet`, `testnet`, both optional integers) to
      `tenants/manifest.schema.json`. Keep `additionalProperties: false`.
- [x] T004 [US1] Validator rules in `scripts/tenants/validate-tenant-manifest.js`: a home is in its
      own cohort list and in the right cohort; a tenant whose list lacks the default home (137,
      80002) states one; a tenant lists at least one network (one empty cohort is allowed: a
      testnet-only tenant); a tenant that offers the apps catalog on testnet lists Mordor, the
      catalog's fixed testnet network. Must-fail fixtures in
      `scripts/tenants/__tests__/network-bound.test.js`. NOT a gate: "a stated home does not
      change once members have used it". The validator sees one manifest at one moment; it is a
      review rule, stated in the schema and the tenant guide.
- [x] T004a [US1] `frontend/vite-plugins/tenant-branding.js#assertBuildChainInBound`: a build whose
      `VITE_NETWORK_ID` is outside its tenant's list fails when it is made. The refusal in
      `config/networks.js` happens at evaluation, which for a build is the member's browser.
- [x] T005 [P] [US1] Make the default manifest complete: `tenants/fairwins/manifest.json` testnet
      becomes `[80002, 63, 11155111, 560048, 1337]`. No other field changes.
- [x] T006 [P] [US1] Write `frontend/src/test/edition/networkBound.test.js` first: `boundChainIds`,
      `applyNetworkBound` (keeps listed, deletes unlisted, throws on empty, returns the same
      object), `homeChainId`. Use injected manifests; no `virtual:tenant`.
- [x] T007 [US1] Create `frontend/src/config/networkBound.js` (pure, imports nothing from
      `networks.js`) to make T006 pass.
- [x] T008 [US1] The home is read with `homeChainId(getActiveTenant(), cohort)`; no wrapper was
      added to `frontend/src/config/tenant.js`, because a second name for the same read is a
      second thing to keep in step.
- [x] T009 [US1] In `frontend/src/config/networks.js`: derive `PRIMARY_CHAIN_ID`, `MAINNET_CHAIN_ID`
      and `TESTNET_CHAIN_ID` from the tenant home with the current literals as the fallback; call
      `applyNetworkBound(NETWORKS, manifest)` straight after the literal. Do not rename the literal
      and do not change any function named in `COHORT_FUNCTIONS` of
      `scripts/release/check-promotion-config.js`.
- [x] T010 [US1] Test `frontend/src/test/edition/defaultTenantUnchanged.test.js`: under the default
      tenant the narrowed `NETWORKS` key set equals the declared set, and the three constants are
      137, 137, 80002.
- [x] T011 [US1] `frontend/src/wagmi.js`: filter `chains` through `isSupportedChainId`; the default
      chain is `getCurrentChainId()`; `getExpectedChain` falls back to the build's chain.
- [x] T012 [US1] `frontend/src/config/contracts.js`: build `NETWORK_CONFIG` from
      `NETWORKS[ACTIVE_CHAIN_ID]`; remove the fallbacks to chain 137, `POLYGON_CONTRACTS` and
      Polygon's network info; fail at module load when `VITE_NETWORK_ID` is outside the bound.
      `getDeployedNetworks()` and `DEPLOYED_CONTRACTS` intersect with the bound.
- [x] T013 [P] [US3] `frontend/src/lib/backup/backupRegistry.js`: the pointer's network is the
      build override, else Polygon for a tenant that states no home, else the tenant's home for
      the build's cohort. Keyed on a STATED home, never on whether the list contains 137, so
      editing a tenant's list cannot move where backups are looked for. The abis file is ABI
      only. Test `frontend/src/test/edition/backupHome.test.js`.
- [x] T014 [P] [US1] Independent chain tables. Only a table that is ENUMERATED needs the bound
      (`wagmi.js` chains, `contracts.js` `NETWORK_CONTRACTS`: done in T011 and T012). A table that
      is only looked up by a chain the caller already holds (`MULTICALL3_CHAIN_IDS`,
      `BLOCK_TIME_SEC`) needs none. `BLOCK_TIME_SEC` gains chain 61.
- [x] T015 [US1] `frontend/src/contexts/WalletContext.jsx` and `hooks/useNetworkMode.js`: the
      auto-switch and toggle targets come from `getCurrentChainId()` and `TESTNET_MAINNET_PAIR`;
      the notice names the build's network from `NETWORKS`, never a literal.
- [x] T016 [US3] The three purchase errors in `frontend/src/utils/blockchainService.js` name the
      membership network from configuration (`membershipNetworkName()`), not "Polygon".
      `classicResolution.test.js` holds `membershipChainId()` to the home on both builds and shows
      that Ethereum Classic has no membership contract. Not offering a purchase there is a
      surface-availability rule and is T024a in slice 2.
- [x] T017 [US1] Create `tenants/classic/manifest.json` per data-model.md, `lifecycle: draft`.
      `npm run tenants:validate` passes.
- [x] T018 [US1] Test `frontend/src/test/edition/classicResolution.test.js`: the invariants listed
      in contracts/network-bound.md, on chain 61 and on chain 63. It runs in the ordinary suite:
      `editionHarness.js` replaces the injected manifest with the real `classic` manifest and
      re-imports the configuration, which is what a `VITE_TENANT_ID=classic` build does. No
      separate invocation, so it cannot be left out of a run.
- [x] T018a [US1] Test `frontend/src/test/edition/unsupportedChainSwitch.test.jsx`: a wallet on a
      chain the build does not have is asked to switch to the build's network (it was the
      primary network, which in a testnet build is the other cohort), and the refusal text names
      that network.
- [x] T019 [US1] Gates for the slice: `tenants:validate`, `test:tenants`, `check:specs`,
      `check:finops`, scoped vitest (edition, tenant, networks, backup, screening, estate, nav,
      custody, admin, miniapps, wallet), frontend lint, and `witness`.
      `check-promotion-config.js --base origin/staging --head HEAD` FAILS on the three cohort
      constants, as the plan's Complexity Tracking says it will. That gate runs only on a pull
      request from `staging` into `main`. This work is on `128-etc-network-edition` and is not
      promoted, so nothing is blocked; promoting it would need that gate's own review.

**Checkpoint**: a dev build with `VITE_TENANT_ID=classic` shows one network per cohort and reads
membership and the catalog from it.

## Phase 3: Slice 2 — only what exists there (US2; FR-007 to FR-009)

Owner: `glass` (routes, nav), `satchel` (non-EVM gates).

- [x] T020 [P] [US2] Add `perps` and `cross-chain-recovery` to `tenants/features.json` with notes,
      and to `tenants/fairwins/manifest.json` (so the default tenant keeps both).
- [x] T021 [P] [US2] Write `frontend/src/test/edition/surfaceAvailability.test.js` first: one case
      per row of contracts/surface-availability.md on a recorded and an unrecorded chain; every id
      in `tenants/features.json` has a row.
- [x] T022 [US2] Create `frontend/src/config/surfaceAvailability.js` (`SURFACE_NEEDS`,
      `isSurfaceAvailable`, `whyAbsent`) to make T021 pass.
- [x] T023 [US2] `frontend/src/config/appNav.js`, `config/navSearchIndex.js` and
      `lib/nav/destinationAvailability.js` read the table. Remove the per-file feature checks they
      replace. `src/test/nav/navSearchIndex.test.jsx` and `PortalNav.test.jsx` pass unchanged.
- [x] T024 [US2] Route guard component `frontend/src/components/routing/SurfaceRoute.jsx`: absent
      surface ⇒ redirect to the home screen with one notice from `whyAbsent`. Apply it in
      `frontend/src/App.jsx` and to the `tab` values in `frontend/src/pages/WalletPage.jsx` named in
      the contract. Test each guarded route.
- [x] T024a [US3] Membership purchase, the tier card and the upgrade prompts are offered only when
      `membershipManager` is recorded on the home (FR-006). Where it is not, the surface says
      membership is not available on this network. Test under `classic` on chain 61.
- [ ] T024b [US2] Account-key evidence with nothing to check: on a network with neither
      `keyRegistry` nor a backup registry, `findSeedEvidence` has no source and answers
      NOT_FOUND, and `PasskeyKeyQuestion.jsx` then says "We found no registered key and no
      backup". Add a "nothing could be checked here" case (owner: `latch`).
- [ ] T024c [US2] `hooks/useDataBackup.js`: name the pointer's network with a strict
      `NETWORKS[id]` lookup (`getNetwork()` falls back to another network's name); drop "yet"
      from "isn't available on this network yet" where no registry is planned; and refuse a
      passkey backup BEFORE the upload where the pointer's network has no bundler (today the
      upload happens and the write then fails). Owner: `latch`.
- [x] T025 [P] [US2] `pools`: gate the pool create entry, `/pools/:address`, `/fund/:ref` and My
      Pools. Funding pools ask their own row.
- [x] T026 [P] [US2] `staking` and `earn`: gate the Stake view and `?tab=earn`; the Earn panel
      lists vaults for chains in the bound only.
- [x] T027 [P] [US2] `bridge`: gate the Bridge tab in Trade and its in-progress list.
- [x] T028 [P] [US2] `callsigns`: gate `CallsignPanel` in the Membership tab and callsign
      resolution in address entry (falls through to address book and generated names).
- [x] T029 [P] [US2] `perps`: gate the Perps view and the in-app assistant's `get_perps_pairs`
      tool offer.
- [ ] T029a [US2] Still open from the wiring: the admin perps fee rail; the in-app assistant still
      offers `get_prediction_markets` where Predict is not offered; the FairWins assistant rail
      attaches its tools on the gateway, which this app-side filter does not reach (`relay`);
      `useBitcoinWallet` still mounts in Pay, Request and the asset pickers where Bitcoin is not
      offered (`satchel`); the apps catalog lists Token Mint and ClearPath for a tenant that
      switched them off (their routes redirect); on Mordor the Wager mode shows the Polymarket
      ticker and oracle path, and Settings has a Markets card, though Predict is not in the
      edition (T037 covers the card).
- [x] T030 [P] [US2] `bitcoin`: gate `NetworkPanel` Bitcoin rows, `usePortfolio`, `PayPanel`,
      `RequestPanel`, `AddressQRModal`, `useSelectableAssets` and `BitcoinStampsSection`.
- [x] T031 [P] [US2] `cross-chain-recovery`: gate `CrossChainRecoveryPanel` in
      `LegacyKeyRecoveryPanel.jsx`.
- [x] T032 [US2] Passkey sign-up entry points render only where `isPasskeySupported(home)` is true.
      Existing passkey sign-in is untouched.
- [x] T033 [US2] Correct `capabilities.friendMarkets` on chain 61 in `config/networks.js` to agree
      with the record, and add a test that no capability flag claims a contract the record lacks.
- [ ] T034 [US2] Gates: scoped vitest for nav, routes, the seven gated areas; frontend lint;
      `packageBoundary.test.js`.

**Checkpoint**: the Ethereum Classic build offers swap, wrap, custody, verify, hardware wallets and
recovery, and nothing else.

## Phase 4: Slice 3 — edition-true values and text (US1.5; FR-014)

Owner: `glass`, `teller` (price).

- [x] T035 [US1] `frontend/src/hooks/usePriceConversion.js`: native price by chain. 61 and 63 use
      the pool read in `config/priceFeeds.js`; no pool ⇒ value unavailable, never the POL price.
      Test: an ETC balance is never multiplied by a POL quote.
- [x] T036 [P] [US1] `components/LandingPage.jsx`: the network sentence and `MODULES` come from the
      bound and the availability table. `Footer.jsx`: the Polymarket link renders with `predict`.
- [x] T036a [US1] `components/ui/PremiumPurchaseModal.jsx` (`chainId || 80002`) and
      `hooks/usePredictTrade.js`, `hooks/usePredictPortfolio.js` (literal 137): replace the
      literal fallbacks with the home or the build's network.
- [x] T037 [P] [US1] `pages/WalletPage.jsx` Markets settings card renders with `predict`.
      `components/account/PortfolioPreferencesPanel.jsx`, `ui/StagingBanner.jsx`,
      `fairwins/FriendMarketsModal.jsx`: network names from `NETWORKS`.
- [x] T038 [P] [US1] `lib/assistant/tools/executor.js#PATH_PARAM_DEFAULTS` and
      `packages/assistant-contract/src/tools.js`: the default chain is the membership home; regenerate
      `services/mcp-server/src/toolDefs.snapshot.json`; `mcpToolParity.test.js` passes.
- [x] T039 [US1] A test that fails on a network or venue name in rendered edition text that the
      edition does not have (`frontend/src/test/edition/noForeignNames.test.jsx`), over the landing
      page, footer, network panel, settings and the purchase modal (SC-002).
- [ ] T039a [US1] Left by the text pass: `EncryptionPhrasePanel` and `PasskeyKeyQuestion` say
      "Bitcoin wallet" to passkey members (`latch`); the landing page claims sanctions-oracle
      screening, on-chain fee caps, sponsored fees and an API, which chain 61 and a build with no
      gateway do not have (`teller`); the POL quote keeps an invented 0.5 fallback when CoinGecko
      fails (`teller`, default tenant); `packages/assistant-contract` still states a default chain
      of 137 and the gateway attaches `get_prediction_markets` server-side (`relay`); the text
      test stubs Pay, Request, the membership banner and the wager modals.
- [ ] T040 [US1] Legal texts: list what the edition's terms, privacy and risk pages must not claim
      (other networks, venues, Bitcoin) and open a `legal` backlog item. No legal text is rewritten
      in this slice.

## Phase 5: Slice 4 — RPC-only distribution (US4; FR-010, FR-015, FR-017, FR-018)

Owner: `mark` (build, outbound policy), `relay` (gateway consumers), `glass` (links).

- [x] T041 [US4] Audit every reader of `VITE_RELAYER_URL`, `VITE_BITCOIN_GATEWAY_URL`,
      `VITE_BUNDLER_URLS_*` and the paymaster variables. For each: absent when unset, with a test.
      Record the list in `docs/developer-guide/etc-network-edition.md`.
- [x] T042 [US4] Relayed actions fall back to self-submit with no probe of a gateway that is not
      configured (issue B-062 is adjacent: `defaultRelayerProbe`).
- [x] T043 [US4] Link-out audit: every `href` leaving the app in an edition surface is an explorer
      reference, a legal link or a support link. Remove the ETCswap links in `TradePanel.jsx` for
      the edition. Test over rendered surfaces.
- [x] T044 [US4] `Dockerfile`: add `VITE_RPC_URL_ETC`, `VITE_RPC_URL_MORDOR`,
      `VITE_MORDOR_ETCSWAP_*`, `VITE_MORDOR_WETC`, `VITE_BUNDLER_URLS_ETC`,
      `VITE_BUNDLER_URLS_MORDOR`, `VITE_BACKUP_CANONICAL_CHAIN_ID` arguments.
- [ ] T045 [US4] Confirm each ETCswap V3 address on Mordor by an on-chain read (factory, router,
      quoter, position manager, WETC) and record the reads in research.md. Needs a Mordor RPC
      reachable from the session, or the operator's read. Until done, swap stays absent on Mordor.
- [x] T046 [US4] Outbound policy for the edition: derive a `connect-src` for the `classic` build
      that admits the member's RPC (https and loopback http) and nothing the edition does not use.
      Keep both nginx files for the default tenant byte-identical (`nginxCspConnectSrc.test.js`).
- [x] T047 [US4] A static-bundle target: `npm run build:edition -- classic 61|63` writes a
      self-contained directory with a relative base, so it can be served beside a node.
- [ ] T048 [US4] Set `tenants/classic/manifest.json` to `lifecycle: live` once T041 to T047 pass.
- [x] T049 [P] [US4] Docs: `docs/developer-guide/etc-network-edition.md` and a CLAUDE.md guardrail
      paragraph (the bound is applied once in `networks.js`; the availability table is the only
      matrix; the edition has no gateway).

## Phase 5b: One bundle, one network; no gateway (FR-001, FR-002, FR-016, FR-017)

Owner: `satchel`. Added 2027-01-01 on the owner's two decisions.

- [x] T067 `settings.bundle: "per-network"` (manifest, schema, validator, `build:edition` requires it);
      `applyNetworkBound` narrows to the build's network.
- [x] T068 Refuse every chain id that arrives from data, by name (the list is in the guide).
- [x] T069 Hide the other cohort: no testnet-token choice; saved records for the other network are
      kept and not shown.
- [x] T070 Remove the branches that served a second network in a same-origin bundle.
- [x] T071 No gateway: `VITE_RELAYER_URL` and `VITE_CHALLENGE_SITEKEY` are not edition settings;
      `EDITION.json` drops `gatewayConfigured` and states `networks`.
- [x] T072 Tests, host contract, guide.
- [x] T073 The address book shows, counts and edits only this network's rows; no write drops or
      relabels another network's.
- [x] T074 A scanned code naming another network is refused in every address field.
- [x] T075 Wager, open-challenge and pool links carry `chain=`; another network's link is refused.
- [x] T076 The membership purchase signs with the wallet context's signer, so a wallet that moves
      mid-purchase is refused.
- [x] T077 Tests for guards that had none (upload redirect, picker search, network toggle,
      portfolio, challenge origin).
- [x] T078 Unlock, device-connect and move-funds steps refuse a wallet on the other network on open.
- [x] T079 Screening words name only the lists the build's roster holds.
- [x] T080 Review by the custody and key specialists: "Remove from Protect" keeps the other
  network's reference, the vault queue asks the write rail of the bundle's own network, an unknown
  address prefix is refused, and the Safe address set is bounded where it is declared.
- [x] T081 Every signer checks what it signs: a recovered key, a challenge code key and a device
  refuse typed data or a transaction for another network, or one that names none.
- [x] T082 Second review: a recovered key and a device refuse a transaction that names another
  network by name; a save that leaves a hidden address-book row out keeps it; an API key or
  assistant session is neither offered nor signed (`unboundGrants.test.jsx`).
- [x] T083 Third review: a passkey account's typed-data signer asks the same question as the other
  three before the account is read or the member prompted; a transaction or batch whose chain id
  is not a number is refused by every signer (`namedNetworkRefusal`).

## Phase 6: Slice 5 — end-to-end (matrix rows; SC-001 to SC-006)

Owner: `glass`; `witness` for the gates.

- [ ] T050 [US1] Cypress no-chain spec `frontend/cypress/e2e/fast/60-classic-edition-bound.cy.js`:
      every network-listing surface shows one network; every intercepted JSON-RPC request targets
      the edition's endpoint. Flips `etc-edition.network-bound`.
- [ ] T051 [US2] `61-classic-edition-absent.cy.js`: menu, search, route and deep link for each
      absent feature. Flips `etc-edition.absent-features`.
- [ ] T052 [US4] `62-classic-edition-in-app.cy.js`: each offered action with outbound navigation
      blocked and no gateway. Flips `etc-edition.in-app-only`.
- [ ] T053 Add a `classic` leg to the no-chain tier in `.github/workflows/test.yml` and to
      `scripts/e2e/split-fast-tier.js`, with weights; `tierSharding.test.js` still proves every
      spec is in exactly one leg per profile.
- [ ] T054 [US3] On-chain spec: membership purchase on the edition home on the local chain, then a
      wager the registry accepts. Needs a dev-only seam that maps 63 to the local node, on the
      `E2E_AMOY_LOCAL` pattern, guarded the same way. Flips `etc-edition.membership-home`.
- [ ] T055 Update `frontend/cypress/coverage/matrix.json`, run `npm run e2e:matrix`, and run
      `check:e2e-matrix`, `check:e2e-trackers`, `check:ci-gating`.

## Phase 7: Follow-up specs and operator work (not implemented here)

- [ ] T056 Open sub-issues of #1815 and backlog items for: the bridge survey spec; the lending
      integration spec; the deployment of membership, wagers, pools, FeeRouter, SanctionsGuard,
      TokenFactory, the mini-app registry, backup pointers and HashPerp to chain 61, including the
      sanctions-list decision.
- [ ] T057 Note on spec 119 (#1765) that the edition cannot route RPC through the FairWins API.

## Phase 8: Member IPFS settings (FR-017; owner decision, 2027-01-01)

- [x] T058 [US4] Device-only store for a member's gateway and upload endpoint
      (`lib/network/ipfsSettingsStore.js`), absent from the backup.
- [x] T059 [US4] Precedence member, build, built-in in `config/externalServices.js`; live binding
      for `IPFS_GATEWAY`; a member gateway replaces the mini-app gateway.
- [x] T060 [US4] Probes before saving (`lib/network/ipfsProbe.js`).
- [x] T061 [US4] Upload to a pinning service or a node's `/api/v0/add`
      (`lib/network/ipfsMemberUpload.js`).
- [x] T062 [US4] IPFS section in Network settings (`components/account/IpfsSettings.jsx`), with the
      kubo CORS commands.
- [x] T063 [US4] Policy check: `connect-src` already admits a named service; no directive widened.
- [x] T064 [P] A refused network switch in `FriendMarketsModal` is said in place.
- [x] T065 [P] [US4] Docs: guide, host contract section 6, CLAUDE.md.
- [ ] T066 [US4] Exercise against a real kubo node and a real pinning service, including that the
      public gateway serves the probe CID.

## Dependencies

- T003, T004 before T017. T007 before T009. T009 before T010 to T018.
- Slice 2 needs slice 1 merged. Slices 3 and 4 need slice 2. Slice 5 needs slice 4.
- T045 blocks swap on Mordor only; nothing else waits on it.
- T048 blocks a production build of the edition.

## Parallel work

Within slice 1: T003, T005, T006, T013 and T014 touch different files. Within slice 2: T025 to T031
are independent once T022 exists.
