# The TUI and the console, view by view

What the fukuii operator TUI (`console/`, `docs/architecture/console-ui.md`) shows and does, and
where the node console has it. "Not served" means the node has no remote read or method for it
today; each such row is a fukuii backlog item, not something the app can work around.

## Views

| TUI view | Console | Notes |
| :-- | :-- | :-- |
| Overview | Launcher; Node ▸ Dashboard | Verdict and problems are the node's own (`mcp_node_status`). |
| Chain | Node ▸ Chain | Head, sync, recent blocks, fork schedule, emission, chain activity. Reorg history as a list: not served (the node's text summary is shown). |
| Peers | Node ▸ Peers | Connections, status, direction, configured limits, blocked addresses. Per-peer score, latency and age: not served. Trusted-peer list: not served. Limit in force after a run-time change: not served. |
| Mempool | Node ▸ Mempool | Counts, limits, up to 100 transactions. |
| Mining | Mining ▸ Dashboard, Miner | Who mines, coinbase, hashrate, recent blocks to the coinbase, DAG epochs. Built-in miner on/off apart from recent external work: not served (`eth_mining` is one answer for both). |
| Mining ▸ stratum | Mining ▸ Stratum, Workers, Found blocks, Bans | Listeners, sessions, current job, outbox, workers, found blocks, bans. A list of open sessions (the id Close a session needs): not served. |
| Mining ▸ managed miners | Mining ▸ Managed miners | The node's text, read only. A structured list: not served. |
| Logs | Node ▸ Logs | Recent WARN and ERROR lines as the node summarises them. Lines below WARN, follow mode, current levels: not served. |
| System | Node ▸ System | Namespaces served, build, data directory, the node's own resource summary. |
| Storage | — | Database size, column families, compaction state: not served. |
| RPC | Node ▸ System (namespaces) | Request rates and per-method counts: not served. |
| Ops | — | See the commands below. |

## Commands

| TUI command | Class | Console | |
| :-- | :-- | :-- | :-- |
| `mining start` | Disrupt | Start mining | |
| `mining stop` | Halt | Stop mining (Disrupt) | Start works remotely, so it can be put back. |
| `coinbase <addr>` | Disrupt | Change coinbase | |
| `stratum drain` / `resume` | Disrupt | Drain / Resume | |
| `stratum ban` / `unban` | Disrupt | Ban / Lift ban | |
| `stratum kick` | Disrupt | Close a session | The id must be typed: the node serves no session list. |
| `peer add` / `drop` | Disrupt | Add a peer / Stop dialling / Disconnect | |
| `peer block` / `unblock` | Disrupt | Block / Unblock an address | |
| `peer trust` / `untrust` | Adjust | Trust / Untrust a peer | |
| `maxpeers <n>` | Adjust | Change the outgoing limit | |
| `loglevel <level> [logger]` | Adjust | Change the log level | `loglevel reset`: not served. |
| `threshold` | Adjust | — | Not served. |
| managed miner: point here, restore, restart, pool | Disrupt | — | Served only as agent tools with text results; held back until the node has methods and a structured list (T022). |
| `rpc stop` / `start` | Disrupt | — | Would cut the console's own connection; not served remotely. |
| `dbcheck`, `compact` | Disrupt | — | Not served. |
| `detect-ip`, `bundle` | Disrupt | — | Not served. |
| `quit` | Halt | — | Not served, on purpose: a page must not be able to stop the node. |

## What the node would need to serve

1. The bundle itself, and requests whose `Origin` is its own (today: HTTP 403).
2. The built-in miner's state apart from recent external work.
3. The operator-set peer state: the limit in force, trusted node ids.
4. Per-peer score, latency and connection age.
5. Open stratum sessions, with their ids.
6. Managed miners as a structured list, and their commands as methods.
7. Current log levels, and a reset.
8. Database size and compaction state.
9. A credential or a separate listener for the operator namespaces.
