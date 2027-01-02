/**
 * Every request the node console sends (spec 129, contracts/node-rpc.md).
 *
 * A CLOSED list. `nodeClient` sends nothing that is not written here, so what this app can ask
 * of a node is readable in one file, and the host contract's method table is checked against it
 * (`src/test/node/nodeMethods.test.js`). `personal`, `debug`, `test`, `qa` and `trace` have no
 * row: the console never unlocks, signs, traces or rewinds.
 *
 * `write: true` marks a request that changes the node. Those are sent once and never repeated
 * (`actions.js`); everything else is a read and may be polled.
 */
const r = (namespace) => Object.freeze({ namespace, write: false })
const w = (namespace) => Object.freeze({ namespace, write: true })

export const NODE_METHODS = Object.freeze({
  // What the listener serves. Always answered, whatever `apis` says.
  rpc_modules: r('rpc'),

  web3_clientVersion: r('web3'),
  net_peerCount: r('net'),
  net_listening: r('net'),
  eth_syncing: r('eth'),
  eth_getBlockByNumber: r('eth'),
  eth_gasPrice: r('eth'),
  eth_mining: r('eth'),
  eth_hashrate: r('eth'),
  eth_coinbase: r('eth'),

  miner_getStatus: r('miner'),
  miner_start: w('miner'),
  miner_stop: w('miner'),
  miner_setEtherbase: w('miner'),

  pool_status: r('pool'),
  pool_workers: r('pool'),
  pool_foundBlocks: r('pool'),
  pool_bans: r('pool'),

  txpool_status: r('txpool'),
  txpool_besuStatistics: r('txpool'),
  txpool_content: r('txpool'),

  admin_nodeInfo: r('admin'),
  admin_datadir: r('admin'),
  admin_listBlockedIPs: r('admin'),
  admin_addPeer: w('admin'),
  admin_removePeer: w('admin'),
  admin_addTrustedPeer: w('admin'),
  admin_removeTrustedPeer: w('admin'),
  admin_maxPeers: w('admin'),
  admin_blockIP: w('admin'),
  admin_unblockIP: w('admin'),
  admin_changeLogLevel: w('admin'),
  admin_stratumBan: w('admin'),
  admin_stratumUnban: w('admin'),
  admin_stratumKick: w('admin'),
  admin_stratumDrain: w('admin'),
  admin_stratumResume: w('admin'),

  // Served with `admin`, under the `net_` prefix.
  net_listPeers: r('admin'),
  net_disconnectPeer: w('admin'),
})

/**
 * The node's own summaries (its `mcp` namespace), called as `tools/call` on the same listener.
 * All reads. The managed-miner writes are not here: see the parity matrix.
 */
export const NODE_TOOLS = Object.freeze([
  'mcp_node_status',
  'mcp_sync_status',
  'mcp_mining_status',
  'mcp_node_info',
  'mcp_recent_logs',
  'mcp_peer_list',
  'mcp_chain_activity',
  'stratum_miners',
  'get_etc_emission',
  'get_fork_schedule',
])

export const NODE_RESOURCES = Object.freeze(['fukuii://peers/connected'])

/** Plain `GET` paths on the listener (host contract §4). */
export const NODE_PATHS = Object.freeze(['/healthcheck', '/buildinfo'])

/** The namespace that serves the `tools/call` and `resources/read` requests. */
export const TOOLS_NAMESPACE = 'mcp'

export function methodRow(method) {
  return Object.hasOwn(NODE_METHODS, method) ? NODE_METHODS[method] : null
}

/** Every namespace the console asks something of, in the order the System view lists them. */
export const CONSOLE_NAMESPACES = Object.freeze(['eth', 'net', 'web3', 'miner', 'pool', 'admin', 'txpool', 'mcp'])

/**
 * Namespaces that change the node or move what it mines. Named when the console warns.
 * `mcp` is here because its tools include the managed-miner commands when the node is configured
 * to allow them, and a page cannot tell whether it is; `testing` writes the chain.
 */
export const OPERATOR_NAMESPACES = Object.freeze(['miner', 'admin', 'personal', 'debug', 'test', 'testing', 'qa', 'mcp'])

/**
 * The namespaces beside which third-party code may run in a page the node serves (spec 129,
 * FR-019). An ALLOW list, so a namespace this file has never heard of keeps packages off: the
 * node gains namespaces faster than this list is read.
 */
export const PACKAGE_SAFE_NAMESPACES = Object.freeze(['rpc', 'eth', 'net', 'web3', 'fukuii', 'txpool', 'pool'])
