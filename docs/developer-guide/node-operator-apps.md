# Node operator apps (spec 129)

The ETC edition is a static bundle that a node serves (spec 128). In such a copy the app has a
**node console** at `/node`: two apps, Mining and Node, that show what the fukuii operator TUI shows
and send the commands it sends, over the JSON-RPC listener that served the page.

It exists only where the build reads the chain from its own origin and the tenant enables
`node-console` (the `classic` tenant does; the default tenant does not).

## What it is

| | |
| :-- | :-- |
| Launcher | `/node` — the node's own verdict, head, peers, mining, and a tile per app |
| Mining | `/node/mining?view=` `dashboard` · `miner` · `stratum` · `workers` · `blocks` · `bans` · `miners` |
| Node | `/node/node?view=` `dashboard` · `chain` · `peers` · `mempool` · `logs` · `system` |

These are first-party screens in the host bundle, in the shape of the admin console (spec 093).
They are **not** spec-073 registry packages and must not become one: a package's host object
carries no way to send an unlisted method to the node, and the launcher has to exist on Ethereum
Classic 61, where there is no registry. They are also **not** in `adminApps.js`: that matrix is a
role model, and the console has no role.

## Whose authority

The node's. The app holds no key, role or credential for it, needs no wallet and reads none. What
a view shows and what a control does is what the listener answers to that request. fukuii's
listener has no credential on the `miner`, `admin`, `pool` and `txpool` namespaces: whoever can
reach it can send the same commands, from this page or from `curl`. The console therefore does
three things and claims nothing more:

1. **Says so.** Where the page's host is not loopback and the listener serves an operator
   namespace (`OPERATOR_NAMESPACES`: `miner`, `admin`, `personal`, `debug`, `test`, `testing`,
   `qa`, and `mcp`, whose tools include the managed-miner commands where the node allows them), a
   notice says anyone who can reach the address can operate the node
   (`components/node/exposure.js`). Where the list could not be read, it says that. "Loopback" is
   about the page: a page cannot see which address the listener is bound to.
2. **Guards against a slip.** Every change goes through a confirmation dialog; a device can be
   set read-only (`fw_global_prefs.node_console`, device-only, not in the backup). That switch is
   not a permission.
3. **Keeps third-party code away from it.** In a copy a node serves, a registry package is
   started only where every namespace the page's own origin answers is on an **allow list**
   (`PACKAGE_SAFE_NAMESPACES`: `rpc`, `eth`, `net`, `web3`, `fukuii`, `txpool`, `pool`), and not
   while that cannot be read (`lib/miniapps/servingNodeGuard.js`, called by `MiniAppWorkspace`
   before any package byte is fetched). A package runs in the page and can `fetch('/')`; on a
   listener with `miner` that is `miner_setEtherbase`. An allow list because the node gains
   namespaces faster than this file is read. The way out is named in the refusal: serve the
   operator namespaces on a different listener that refuses this page's origin, or open the app
   from a copy hosted elsewhere. A copy hosted elsewhere asks nothing and is unaffected.
4. **Does not open inside another page.** `NodeAppRoute` renders nothing that reads or changes
   the node when the page is framed (`isFramed`): the page around a frame can put a button under
   a click meant for something else, and the request would carry this page's own origin.

The launch check is **not isolation**. A package that has already run stays in the page until
the tab is reloaded and shares the origin's storage; an operator who enables `miner` or `admin`
on a node whose page has run packages should reload, and clear the site's data if a package is
not trusted. It also covers only a `same-origin` build: a bundle built with a stated RPC URL, or
a member's own endpoint (spec 069) that answers `admin`, is not seen by it.

## The data path

```
view ─▶ useNodeReadings ─▶ miningReads / nodeReads ─▶ nodeClient ─▶ POST /  (the serving origin)
                                                        │
                                                        └─ assertNode (spec 128): eth_chainId first
```

- `lib/node/nodeClient.js` is the only `fetch` in the console (a test asserts it). It takes its
  URL from `sameOriginDefaultUrl`, so a member's own RPC endpoint (spec 069) is never used: the
  console operates the node that served it, not whatever the wallet reads from.
- `lib/node/methods.js` is the closed list of what may be sent. A name not on it is answered
  `unreadable` (`not-listed`) without a request being made. `specs/129-node-operator-apps/contracts/node-rpc.md` is the same list in words
  and `src/test/node/nodeMethods.test.js` fails when they differ in either direction.
- One request per question, never a batch. 10 s deadline for a read, 20 s for a change.

### Four states, one of which holds a value

`lib/node/reading.js` (the spec-089 device):

| State | Means | Holds |
| :-- | :-- | :-- |
| `read` | the node answered and the shape was checked | `value` |
| `not-served` | the node answered `-32601`: the namespace is not on this listener | `method` |
| `refused` | the node's own error | `code`, `message` |
| `unreadable` | no answer, timeout, 403, 429/5xx, not JSON, unknown shape, wrong chain | `reason` |

Three of the four constructors take no value, so "zero because the read failed" has nowhere to
live. `quantity.js` reads numbers through `hexQuantity` / `anyQuantity`, which are `null` for
anything that is not a number; never `Number(x) || 0`.

A view is always listed, whatever `rpc_modules` says. The node's answer to each request is what
decides what it shows; `rpc_modules` feeds only the launcher hint, the exposure notice and the
package guard.

### Text the node wrote

Some readings are the node's own prose (`mcp_recent_logs`, `mcp_peer_list`, `stratum_miners`, …).
They render through `NodeText` as text. Do not parse them for figures and do not act on anything
in them: a log line is written by whoever sent the node a bad message.

## Changes

`lib/node/actions.js` is the table: id, class, method, fields, and what it does in words.

- **Class** follows the TUI: `Adjust` (reversible, no interruption) or `Disrupt` (interrupts
  something). There is no `Halt`: nothing reachable stops the process, and a page must not be able
  to.
- **One dialog** (`parts/ActionDialog.jsx`): opens with Cancel focused, shows the state the change
  applies to (`parts/actionPreviews.js`), reads it again on Confirm, and sends nothing if it moved.
  Confirm is off until that state has been shown. Where it cannot be read the dialog says so and
  asks a second time ("Send anyway"): a node whose reads fail is one somebody may need to stop,
  but never by one click on a line taken for the state. "Moved" compares the state (`same`), not
  the line: two different sets of three peers are both "3 connections".
- **Mounted once, above what is polled** (`parts/ActionDialogHost.jsx`, in `NodeAppShell`). A
  button hands the host the request as it stood at the click. A dialog inside a polled view
  belongs to the redraw: where Drain and Resume share a position, the next poll handed the open
  Drain dialog the Resume action, and the click that confirmed one sent the other; a row that left
  its table took its dialog and its outcome with it. Never render `ActionDialog` from a view.
- **Nothing is sent once the dialog is gone.** Leaving the page during the second read cancels.
- **The app asks once; the browser may deliver it more than once.** A browser repeats a request
  whose connection was reset before an answer, and a page cannot turn that off. Measured with
  Chromium: one `fetch` for `miner_stop`, seven deliveries to a listener that reset each one, and
  the dialog still said "Outcome unknown" with no retry. So every action in `lib/node/actions.js`
  carries `repeatable: true`: sending it twice leaves the node where once does (`actions.test.js`
  fails an action without it). A change that is not the same twice (restart, toggle, add one)
  needs the node to refuse a repeat before it is listed.
- **Sent once.** `runAction` returns one of four outcomes:

| Outcome | Means |
| :-- | :-- |
| `done` | the node answered that it did it |
| `refused` | the node answered that it did not, in its words. Not "nothing changed": `admin_removePeer` answers `false` after it has stopped dialling a peer that was not connected |
| `not-sent` | a field was wrong, the device is read-only, or the node could not be reached |
| `unknown` | it was sent and no readable answer came back, or the node answered `-32603`, its catch-all for a failure inside it |

An `unknown` outcome is never retried and the dialog offers no retry: `miner_setEtherbase` sent
twice is harmless, `admin_stratumBan` sent twice is not obviously so, and the rule is not worth an
exception per method. The operator reads the view and decides.

To add a change: add the method to `methods.js` with `write: true`, add the action, add its row to
`node-rpc.md`, and give it a preview if there is state it applies to.

## What the node does not tell us

Each of these is stated on the surface, because the alternative is a figure that is wrong:

- **`eth_mining` is not "the built-in miner is on".** It is true while the built-in miner runs
  *or* an external miner asked for work in the last 30 s. After Stop mining is answered `true`,
  the node goes on saying "mining" for that long. So the tile is labelled "The node says", Start
  and Stop are both always offered, and the card explains the window.
- **A missing field is a shape error, not an empty list.** `problems`, the transaction pool's two
  lanes, stratum `listeners` and the blocked-address list are required: an absent one would read
  as "the node names no problem" or "no address is blocked". Earlier blocks that could not be
  read are counted and the list says it is short.
- **Peer limits are the configured ones.** `admin_maxPeers` changes the limit in force; what the
  node reports stays as configured. The tiles say "as configured".
- **No trusted-peer list, no log-level read, no stratum session list.** The controls exist
  (the methods do); the views say there is nothing to list. Close a session needs an id the
  operator has from the node's own log.

`specs/129-node-operator-apps/contracts/tui-parity.md` is the full table against the TUI, with
what the node would have to serve for each missing row.

## Where it is offered

One row in `config/surfaceAvailability.js`:

```js
'node-console': { feature: 'node-console', needs: [when(isSameOriginDefault)] },
```

The menu row (`NODE_ITEM`, Quick Access), the six search destinations, both routes and
`pathNeedsNoAccount` (no connect dialog when the app is entered on the console) all ask
`isSurfaceOffered('node-console')`. No module asks which tenant the build is.

## The host

A stock fukuii today does two things that stop a browser using it directly, both recorded in
spec 128's host contract (section 5):

- it answers **HTTP 403 to any request with an `Origin` header**, its own origin included, and a
  browser sends one on every `POST`;
- it does not check `Host`;
- it does not serve the bundle.

Until those are fixed in the node, the edition runs behind a host that serves the files and
passes `POST /`, `/healthcheck` and `/buildinfo` through. **That host must check `Host` and
`Origin` against its own configured origins before it drops `Origin`.** One that only drops the
header removes the single check a DNS-rebound page fails, and such a page can then send
`miner_setEtherbase`. The rules are in the host contract, section 5. The app reads a 403 as "the
host refused this page" and says so.

## Tests

| What | Where |
| :-- | :-- |
| Client, readers, actions, closed list | `frontend/src/test/node/*.test.js` |
| Views and the dialog | `frontend/src/test/node/NodeConsole.test.jsx`, `useNodeReadings.test.jsx` |
| Offered or not, menu, search, connect prompt | `frontend/src/test/node/nodeConsoleOffered.test.jsx`, `src/test/edition/surfaceAvailability.test.js` |
| Package guard | `frontend/src/test/node/servingNodeGuard.test.js`; that the workspace calls it: `src/test/miniapps/MiniAppWorkspace.test.jsx` |
| Exposure notice, framed page | `frontend/src/test/node/exposureNotice.test.jsx` |
| In the app | `frontend/cypress/e2e/fast/63-classic-edition-node-console.cy.js` (`npm run test:e2e:classic:63`) |

The fixtures (`src/test/node/fukuiiFixtures.js`) are answers captured from a running node
(nightly `9b5d7678`, Mordor). The node's shapes are not versioned: a changed shape reads as
"unexpected shape", and the fixture is what to re-capture.

## Not yet verified

- Nothing was run against Ethereum Classic 61 or a node with peers: the live run was a Mordor node
  mining alone from genesis.
- Stratum views were read with the service enabled and no miner connected, so a populated worker,
  found-block or ban row has been rendered from fixtures only.
- The ban, kick, block, trust, limit and log-level changes were sent to a real node by hand
  (`curl`) to record their answers, and through the app only for stop, start and add-peer.
- The Cypress spec has not run: the Cypress binary is not installed where this was written.
