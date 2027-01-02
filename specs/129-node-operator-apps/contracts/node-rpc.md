# Contract: what the node console asks of the node

The console (spec 129) talks to one host: the origin that served the app. This is everything it
sends. `frontend/src/lib/node/methods.js` is the list in code, `nodeClient.js` sends nothing that
is not on it, and `frontend/src/test/node/nodeMethods.test.js` fails when this document and that
list differ in either direction.

## Transport

- `POST /` with `Content-Type: application/json`, one JSON-RPC 2.0 request per call. Never a batch.
- Before anything else the node must have answered `eth_chainId` with the build's network
  (`lib/network/nodeCheck.js`, spec 128). A node on another network is asked nothing further.
- Deadline: 10 s for a read, 20 s for a change. A request past its deadline is unreadable; a
  change past its deadline is "outcome unknown" and is not sent again.
- No credential is sent. The browser adds an `Origin` header equal to the page's own origin, so
  the host must accept its own origin, from a configured list and not from the request's `Host`
  (host contract, section 5, "Which requests the host answers").

## How an answer is read

| The node answers | The console reads |
| :-- | :-- |
| `result` | `read`, after the shape is checked. An unknown shape is `unreadable`. |
| error `-32601` | `not-served`: the namespace is not enabled on this listener. |
| error `-32603` on a change | outcome unknown: something broke inside the node, on an unstated side of the change. |
| any other JSON-RPC error | `refused`, with the node's code and message. |
| a tool result with `isError: true` | `refused`, with the tool's `structuredContent.code` and message. |
| HTTP 403 | `unreadable`: the host refused this page's origin. |
| HTTP 429, 5xx | `unreadable`: busy. |
| no response, a non-JSON body, a deadline | `unreadable`, with the reason. |

A host that serves only the public namespaces is a complete host: every operator view then says
"not served" in place. Nothing below is required of a host except `eth_chainId`, with one
consequence outside the console: `rpc_modules` is what the app reads before it starts a
third-party app package in a node-served copy (spec FR-019), so a host that does not answer it
starts none.

## Reads

| Namespace | Methods |
| :-- | :-- |
| `rpc` | `rpc_modules` |
| `web3` | `web3_clientVersion` |
| `net` | `net_peerCount`, `net_listening` |
| `eth` | `eth_syncing`, `eth_getBlockByNumber` (`latest` and the blocks before it, one request each, bodies not asked for), `eth_gasPrice`, `eth_mining`, `eth_hashrate`, `eth_coinbase` |
| `miner` | `miner_getStatus` |
| `pool` | `pool_status`, `pool_workers`, `pool_foundBlocks`, `pool_bans` |
| `txpool` | `txpool_status`, `txpool_besuStatistics`, `txpool_content` |
| `admin` | `admin_nodeInfo`, `admin_datadir`, `admin_listBlockedIPs`, `net_listPeers` |

`net_listPeers` and `net_disconnectPeer` are named `net_` and served with `admin`.

## Changes

Each is sent once, from the confirmation dialog only.

| Action | Class | Method | Params |
| :-- | :-- | :-- | :-- |
| Start mining | Disrupt | `miner_start` | `[]` |
| Stop mining | Disrupt | `miner_stop` | `[]` |
| Change coinbase | Disrupt | `miner_setEtherbase` | `[address]` |
| Drain stratum | Disrupt | `admin_stratumDrain` | `[]` |
| Resume stratum | Disrupt | `admin_stratumResume` | `[]` |
| Ban a miner | Disrupt | `admin_stratumBan` | `[key, seconds, reason?]`, key `ip:<address>` or `login:<0x address>`, 1 s to 30 days |
| Lift a ban | Disrupt | `admin_stratumUnban` | `[key]` |
| Close a session | Disrupt | `admin_stratumKick` | `[sessionId]`, 32 lower-case hex digits |
| Add a peer | Disrupt | `admin_addPeer` | `[enode]` |
| Stop dialling a peer | Disrupt | `admin_removePeer` | `[enode]` |
| Disconnect | Disrupt | `net_disconnectPeer` | `[id]`, the id `net_listPeers` gave |
| Trust a peer | Adjust | `admin_addTrustedPeer` | `[enode]` |
| Untrust a peer | Adjust | `admin_removeTrustedPeer` | `[enode]` |
| Change the outgoing limit | Adjust | `admin_maxPeers` | `[count]`, 0 or more |
| Block an address | Disrupt | `admin_blockIP` | `[ip]` |
| Unblock an address | Disrupt | `admin_unblockIP` | `[ip]` |
| Change the log level | Adjust | `admin_changeLogLevel` | `[level]` or `[level, [logger]]` |

`true` means done, except `admin_changeLogLevel`, which answers `null` when it has done its work.
`false` is reported as the node's answer and not as "nothing changed": `admin_removePeer` answers
`false` for a peer that was not connected after it has stopped dialling it, and the node turns
some of its own failures into `false`. An error `-32603` (the node's catch-all) on a change is
"outcome unknown".

## The node's own summaries

Asked with `tools/call` and `resources/read` on the same `POST /`, served with the `mcp`
namespace. All read only.

| Kind | Names |
| :-- | :-- |
| tool, structured | `mcp_node_status`, `mcp_sync_status`, `mcp_mining_status` |
| tool, text shown as text | `mcp_node_info`, `mcp_recent_logs`, `mcp_peer_list`, `mcp_chain_activity`, `stratum_miners`, `get_etc_emission`, `get_fork_schedule` |
| resource | `fukuii://peers/connected` |

Text a tool returns is shown as the node wrote it. It is not parsed for figures and nothing in it
is acted on.

## Paths

`GET` `/healthcheck` and `GET` `/buildinfo`. A failing health check answers a non-200 status with
a JSON body; the body is read whatever the status.

## A change may arrive more than once

The app makes one request for a change. A browser repeats a request whose connection was reset
before an answer, so a host may receive the same change several times in a row. Every method in
the table above sets a state and is the same applied twice. A method that is not (a restart, a
toggle, a counter) is not added until the host can refuse a repeat.

## What is never sent

- Any method in `personal`, `debug`, `test`, `qa` or `trace`. The console does not unlock, sign,
  trace or rewind.
- The managed-miner write tools (`stratum_miner_point_here`, `stratum_miner_restore`,
  `stratum_miner_restart`, `stratum_miner_enable_pool`, `stratum_miner_disable_pool`).
- A batch, a WebSocket, or a request to any other host.
- A second copy of a change whose answer did not arrive.
