# Feature Specification: Node operator apps (Mining, Node)

**Feature Branch**: `129-node-operator-apps`

**Created**: 2027-01-02

**Status**: In review. **The number is provisional**: it was free on the platform's `staging` on
2027-01-02 but the reservation pull request has not been merged there (see "Open items").

**Input**: "We are creating a single network, locally hosted version of the FairWins platform for
Ethereum Classic and Mordor network. We need to create mini apps to replicate the functionality and
data views that are capable on the TUI. Mining and node management are priority." Backlog item:
B-093.

## Problem statement

The ETC edition (spec 128) is a static bundle that a node serves. The node it is served by,
fukuii, has an operator console, but only as a terminal UI on the machine that runs it. An operator
who opens the app in a browser sees their wallet and the chain and nothing about the node in front
of them: whether it is mining, to which address, who is connected to its stratum service, whether
it has peers, what it last logged. To change any of it they go back to a terminal.

Everything those terminal views show comes from the node, and most of it the node already answers
over the JSON-RPC listener that serves the app. So the app can show it and, where the node accepts
the command, change it, with nothing between the browser and the node.

## What this is, and is not

- **First-party screens in the host bundle**, in the shape of the admin console (spec 093): a
  launcher and one app per area, each with a rail of views. They are not spec-073 registry
  packages: a package cannot be given an unlisted JSON-RPC method, and the launcher must exist
  where no registry does (Ethereum Classic 61).
- **The node's authority, not the app's.** The app holds no role, key or credential for the node.
  What a view shows and what a control does is whatever the listener answers. A wallet is not
  needed and is not read.
- **Mining and Node first.** Storage detail, the full log, the RPC view and the managed-miner
  commands of the TUI are not in this release (see `contracts/tui-parity.md`).

## User scenarios

### US1 — See what the node is doing (P1)

An operator opens the app their node serves and chooses Node in the menu. Without connecting a
wallet they see the node's own verdict and the problems it names, its head, its peers, whether it
is mining and at what rate, and its stratum sessions.

1. **Given** a copy of the app served by a node, **when** the operator opens `/node`, **then** the
   launcher shows the node's readings and a tile for each app, and no connect dialog opens.
2. **Given** the listener does not serve a namespace, **when** a view needs it, **then** the view
   says which namespace is not enabled, in place, and shows no figure for it.
3. **Given** a request fails (no answer, a timeout, HTTP 403/429/5xx, an unknown shape), **then**
   the reading is "could not be read" with the reason, and the other readings stay on screen.

### US2 — Mining (P1)

The operator sees whether the node mines and who is mining (its built-in miner, external miners,
stratum workers), the coinbase, the DAG epochs, the stratum service's listeners, sessions, current
job, workers, found blocks and bans. They start or stop the built-in miner, change the coinbase,
drain or resume stratum, ban or unban a miner, close a session.

1. **Given** the `miner` namespace is served, **when** the operator chooses Stop mining and
   confirms, **then** `miner_stop` is sent once and the dialog shows what the node answered.
2. **Given** the dialog is open, **when** the state it showed changes before Confirm, **then**
   nothing is sent until the operator confirms again against the new state.
3. **Given** a request was sent and no answer came, **then** the outcome is "unknown", it is not
   sent again, and no control in the dialog offers to send it again.

### US3 — Node management (P1)

The operator sees health checks, sync, recent blocks, fork schedule, connections and limits, the
transaction pool, recent log lines, the namespaces served, the build and the data directory. They
add, remove, trust, untrust or disconnect a peer, change the outgoing limit, block or unblock an
address, and change the log level.

### US4 — Nothing the operator did not mean (P1)

1. Every change is confirmed in a dialog that opens with Cancel focused, names what it does and
   shows the state it will change.
2. A device can be set read-only: nothing that changes the node is sent from it.
3. Where the page is not on loopback and the listener serves an operator namespace, the console
   says that anyone who can reach the address can send the same commands.

## Requirements

### Where it exists

- **FR-001** The console exists only in a build whose default endpoint is the origin that served
  it, and only for a tenant that enables `node-console`. Menu, search, routes and the connect
  prompt ask one question, `isSurfaceOffered('node-console')`.
- **FR-002** The default tenant does not enable the feature. Its menu, search index and routes are
  unchanged.
- **FR-003** Entering the app on the console opens no connect dialog. Entering anywhere else does,
  as before.

### Reading

- **FR-004** Every request goes to the serving origin, after the node has answered `eth_chainId`
  with the build's network (spec 128's check). A node on another network is asked nothing else.
- **FR-005** The requests are a closed list (`contracts/node-rpc.md`). No method outside it is
  sent. `personal`, `debug`, `test`, `qa` and `trace` have no row.
- **FR-006a** A field whose absence would read as a fact ("no problems", "no transactions", "no
  listener", "nothing blocked") is required: without it the reading is `unreadable`.
- **FR-006** A reading is one of four: `read` (holds a value), `not-served` (the listener answered
  `-32601`), `refused` (the node's own error, in its words), `unreadable` (with a reason). Only
  `read` holds a value; a missing number is never shown as zero.
- **FR-007** One request per question, never a batch; every request has a deadline (10 s for a
  read, 20 s for a change).
- **FR-008** Views ask again every 5 s while the page is in view and not while it is hidden.
  Rounds do not overlap, and a refresh asked for during a round runs after it.
- **FR-009** Text the node wrote (log lines, summaries) is shown as text. It is never parsed for
  figures and never interpreted.
- **FR-010** A view is always listed. The node's own answer to each request decides what it shows;
  `rpc_modules` is a hint for the launcher and the exposure notice only.

### Changing

- **FR-011** Every change is one of the actions in `lib/node/actions.js`: a class (Adjust or
  Disrupt, as the TUI classes them), the method, the fields, and what it does in words.
- **FR-012** A change is sent only from the confirmation dialog, once. The dialog opens with Cancel
  focused, closes on Escape, and holds focus. A dialog is the action and values it was opened
  with until it is closed: a refresh of the view behind it changes neither, and does not close
  it. Nothing is sent after the dialog or the page is gone.
- **FR-012a** Every change the console offers is the same sent twice as sent once. The app makes
  one request; a browser repeats a request whose connection was reset before an answer (one
  request, seven deliveries, measured), and the app cannot prevent that.
- **FR-013** The dialog shows the state the change applies to, read when it opens and again on
  Confirm. Confirm is off until it has been shown. If the state differs (the state, not the line
  that describes it), nothing is sent and the operator is asked to confirm again. If it cannot be
  read, the dialog says so and asks a second time before sending.
- **FR-014** An outcome is one of four: done, refused (the node's answer), not sent (and why),
  unknown (sent, and no readable answer or the node's catch-all internal error). An unknown
  outcome is never retried and offers no retry. A refusal is reported as what the node said; the
  console does not add "nothing changed" to an answer of `false`.
- **FR-015** Field values are checked before anything is sent; a wrong field sends nothing.
- **FR-016** Changes sent from the page are listed for the session, in memory only.
- **FR-017** A device setting makes the console read-only. It is not a permission, is stored on
  the device only, and is not in the backup.

### Exposure

- **FR-018** Where the page's host is not loopback and the listener serves `miner`, `admin`,
  `personal`, `debug`, `test`, `testing`, `qa` or `mcp`, the console says so. Where the list could
  not be read it says that: unread is never "safe". A page cannot see which address the listener
  is bound to, so a loopback page is no statement about the listener.
- **FR-019** In a copy a node serves, a registry package (spec 073) is started only where every
  namespace the serving listener answers is on an allow list (`rpc`, `eth`, `net`, `web3`,
  `fukuii`, `txpool`, `pool`), and not while the list cannot be read. The refusal names the
  namespaces and the ways out. A copy hosted elsewhere is unaffected and asks nothing. This is a
  check at launch, not isolation: a package that has run stays in the page until it is reloaded.
- **FR-019a** The console does not render inside another page's frame.

### Honest about the node

- **FR-020** `eth_mining` is shown as the node's answer, not as "the built-in miner": it is also
  true while an external miner asked for work recently. Start and Stop are both offered.
- **FR-021** The peer limits shown are the configured ones, and are labelled so: a limit changed
  at run time is in force but is not in what the node reports.
- **FR-022** Where the node serves no read for something it lets the operator change (trusted
  peers, log levels), the view says there is no list.

## Success criteria

- **SC-001** Against a real fukuii node with the operator namespaces on, every view renders with
  no page error and no horizontal overflow at 1280 and 390 CSS px.
- **SC-002** Against a node with only the public namespaces, every view renders, and no view shows
  a figure for a namespace that is not served.
- **SC-003** Stop mining, start mining and a refused peer, driven through the built bundle against
  a real node, each send exactly one request and report the node's answer.
- **SC-004** The default tenant's menu, search index and offered surfaces are byte-for-byte what
  they were.

## Out of scope

Managed-miner commands (point here, restore, restart, pool), a list of open stratum sessions, log
level read and reset, the full log, storage and compaction, `rpc stop/start`, `dbcheck`, `compact`,
`detect-ip`, `bundle`, and halting the node. Each needs something the node does not serve today;
`contracts/tui-parity.md` names what.

## Open items

1. **The spec number.** `specs/` is one namespace with the platform, and a number is claimed by a
   reservation merged into the platform's `staging`. That has not been done for 129.
2. **The node refuses its own origin.** A stock fukuii answers HTTP 403 to any request carrying an
   `Origin` header, its own included, does not check `Host`, and does not serve the bundle. Until
   it does, the edition runs behind a host that serves the files, checks `Host` and `Origin`
   against its own configured origins, and only then passes requests on. A host that merely drops
   `Origin` opens the node to a rebound page. Spec 128's host contract (section 5) has the rules;
   the fukuii backlog has the node's part.
3. **No credential on the listener.** Authority over the node is whoever can reach the listener.
   FR-018 and FR-019 are what the app can do about that; separating the operator listener from the
   one that serves the app is the node's part, and fukuii has one `apis` list for its HTTP
   listener today.
4. **Not covered by the launch check**: a bundle built with a stated RPC URL rather than
   `same-origin`, a member's own endpoint (spec 069) that answers `admin`, and accounts unlocked
   on the node by another route (`eth_sendTransaction` is in the default `eth` namespace).
