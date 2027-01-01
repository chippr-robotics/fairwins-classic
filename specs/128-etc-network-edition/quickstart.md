# Quickstart: validating the ETC network edition

Run from the repository root. Scope every frontend test run; the full suite is for CI.

## 1. Manifest and bound

```bash
npm run tenants:validate
node --test "scripts/tenants/__tests__/*.test.js"
cd frontend && npx vitest run src/test/edition/
```

Expected: the validator accepts `fairwins`, `example` and `classic`, and refuses each fixture in
[contracts/network-bound.md](contracts/network-bound.md). The edition tests pass.

## 2. The default tenant is unchanged

```bash
cd frontend && npx vitest run src/test/tenantConfig.test.js src/test/networks.miniapps.test.js \
  src/test/PortalNav.test.jsx src/test/nav/
```

Expected: pass with no edit to an existing expectation (SC-004).

## 3. Build both editions

```bash
cd frontend
VITE_TENANT_ID=classic VITE_NETWORK_ID=63 npx vite build --outDir dist-classic-mordor
VITE_TENANT_ID=classic VITE_NETWORK_ID=61 npx vite build --outDir dist-classic-etc
```

Expected: both build. `VITE_NETWORK_ID=137` with `VITE_TENANT_ID=classic` fails with a message
naming the tenant's networks. Until the manifest is `live` (S4), use `npm run dev` with the same
variables in place of a production build.

## 4. Only two networks, and nothing leaves them (SC-001, SC-002)

Serve the Mordor build with no gateway variable set. With a wallet on Mordor, open: the network
panel, the portfolio, an asset picker, the address book, vault creation, and an address field.

Expected: Mordor is the only network in each. In the browser's network log, every JSON-RPC request
goes to the Mordor endpoint. No request goes to a gateway, a price API or another chain.

Switch the wallet to another chain and reload. Expected: an unsupported-network notice naming
Mordor, with a switch control, and no request to that chain.

## 5. Only what exists there (SC-005)

On the Ethereum Classic build, expected in the menu: Trade (swap, wrap), Protect, Recovery. Expected
absent: wagers, pools, membership purchase, apps, token mint. Open `/pools/0x…`, `/apps/token-mint`
and `/wallet?tab=earn` directly. Expected: the home screen and a notice that the feature is not part
of this edition.

Add a `wagerRegistry` address to a copy of the chain-61 contract map and rebuild. Expected: the
wager surfaces appear, with no other change.

## 6. Membership on the edition home (SC-006)

On the local chain with the edition's test seam, buy a membership. Expected: the transaction and
the tier read are on the edition home, and creating a wager afterwards is accepted by the registry.

## 7. Everything in the app (SC-003)

Run the no-chain Cypress tier under the edition with outbound navigation blocked:

```bash
cd frontend && VITE_TENANT_ID=classic CYPRESS_VIEWPORT_PROFILE=desktop npx cypress run \
  --spec "cypress/e2e/fast/6*-classic-edition*.cy.js"
```

Expected: every offered action completes; the only external links are block-explorer references and
the legal and support links.
