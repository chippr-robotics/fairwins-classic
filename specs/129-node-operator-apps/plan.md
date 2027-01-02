# Implementation Plan: Node operator apps (Mining, Node)

**Branch**: `129-node-operator-apps` | **Spec**: [spec.md](./spec.md)

## Summary

A launcher at `/node` and two lazily loaded apps, `/node/mining` and `/node/node`, each with
`?view=` addressing. A small client (`lib/node`) is the only code that talks to the node for them.
No contract, gateway, subgraph or dependency changes.

## Technical context

- React 19 + Vite, Vitest, Cypress (the classic-edition leg). No new dependency.
- The node: fukuii, JSON-RPC over HTTP on the listener that serves the bundle. Shapes were captured
  from a running node (nightly `9b5d7678`, Mordor) and are the test fixtures.

## Constitution check

| Principle | How it is met |
| :-- | :-- |
| Honest state | Four-state readings; only `read` holds a value (`lib/node/reading.js`). |
| No custody, no secrets | No key, credential or signer. The read-only setting is device-only. |
| Default tenant unchanged | Feature off for `fairwins`; asserted in `offeredSurfaces` and `surfaceAvailability`. |
| One question for "offered" | A `node-console` row in `SURFACE_NEEDS`; nav, search, routes and the prompt read it. |
| Brand tokens | `NodeConsole.css` states no colour and no font face; brand guards pass. |
| Tests | Unit, component, and a no-chain Cypress spec; live run recorded in the pull request. |

## Structure

```
frontend/src/lib/node/
  reading.js        four states, constructors, sentences
  quantity.js       numbers that are null when absent; formatters
  methods.js        the closed list of methods, tools, resources, paths
  nodeClient.js     the only fetch: gate, deadline, status and JSON-RPC mapping
  miningReads.js    shape readers for the Mining app
  nodeReads.js      shape readers for the Node app
  actions.js        every change: class, method, fields, prepare, run
  actionLog.js      the session list
  consolePrefs.js   the read-only setting
frontend/src/lib/miniapps/servingNodeGuard.js   FR-019
frontend/src/components/node/
  nodeApps.js  NodeAppRoute.jsx  NodeAppShell.jsx  NodeConsoleHome.jsx
  useNodeReadings.js  exposure.js  NodeConsole.css
  apps/MiningApp.jsx  apps/NodeApp.jsx
  parts/ReadingParts.jsx  ActionDialog.jsx  ActionButton.jsx  ConsoleChrome.jsx
        actionPreviews.js  readingWords.js  useConsolePrefs.js
```

Platform files edited (each a few lines): `config/surfaceAvailability.js` (one row),
`config/appNav.js` (`NODE_ITEM`, `pathNeedsNoAccount`), `config/navSearchIndex.js` (terms and six
destinations, gated), `components/nav/AppNavDrawer.jsx` (the row and its active state), `App.jsx`
(two routes), `components/wallet/AutoConnectPrompt.jsx` (FR-003),
`components/miniapps/MiniAppWorkspace.jsx` (FR-019), `tenants/features.json`,
`tenants/classic/manifest.json`.

## Decisions

1. **Own family, not `adminApps.js`.** That matrix is a role model; the console has no role.
2. **Gate on where the build reads the chain**, not on a tenant id: `when(isSameOriginDefault)`.
3. **The serving origin only.** A member's own RPC endpoint (spec 069) is not used by the console:
   it operates the node that served it.
4. **Two classes, not three.** Nothing reachable stops the process, so there is no Halt.
   `miner.stop` is Disrupt because `miner_start` works over RPC.
5. **Fail closed on FR-019.** An unread `rpc_modules` starts no package.
6. **No `fetch` outside `nodeClient.js`** in the console (tested).

## Risks

- The node's shapes are not versioned. A changed shape reads as "unexpected shape", never as a
  wrong figure; the fixtures are from one nightly.
- FR-019 turns registry apps off on Mordor for an operator who serves the app from a listener with
  `miner` or `admin`. That is the intended trade.
