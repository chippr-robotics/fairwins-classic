/**
 * What the node says about itself (spec 129): health, chain, peers, pool of transactions, logs,
 * and what its listener serves.
 *
 * One question per function, one reading per answer. Text the node wrote for a person
 * (`mcp_node_info`, `mcp_recent_logs`, `mcp_peer_list`, `mcp_chain_activity`) is passed on as
 * text: it is shown in a fixed-width block and never searched for numbers.
 */
import { nodeCall, nodeGet, nodeResource, nodeTool } from './nodeClient'
import { mapReading } from './reading'
import {
  hexQuantity,
  need,
  needArray,
  needBoolean,
  needCount,
  needObject,
  needQuantity,
  needString,
  needStrings,
  optionalString,
  safeCount,
} from './quantity'

const textOf = (reading) => mapReading(reading, ({ text }) => text)

export const readClientVersion = (chainId) =>
  nodeCall(chainId, 'web3_clientVersion').then((r) => mapReading(r, (v) => needString(v, 'web3_clientVersion')))

export const readPeerCount = (chainId) =>
  nodeCall(chainId, 'net_peerCount').then((r) => mapReading(r, (v) => needCount(v, 'net_peerCount')))

export const readListening = (chainId) =>
  nodeCall(chainId, 'net_listening').then((r) => mapReading(r, (v) => needBoolean(v, 'net_listening')))

export const readGasPrice = (chainId) =>
  nodeCall(chainId, 'eth_gasPrice').then((r) => mapReading(r, (v) => needQuantity(v, 'eth_gasPrice')))

/** `eth_syncing`: `{ syncing: false }` when the node says it is not, else the three heights. */
export function shapeSyncing(value) {
  if (value === false) return { syncing: false, startingBlock: null, currentBlock: null, highestBlock: null }
  const sync = needObject(value, 'eth_syncing')
  return {
    syncing: true,
    startingBlock: hexQuantity(sync.startingBlock),
    currentBlock: hexQuantity(sync.currentBlock),
    highestBlock: hexQuantity(sync.highestBlock),
  }
}

export const readSyncing = (chainId) => nodeCall(chainId, 'eth_syncing').then((r) => mapReading(r, shapeSyncing))

export function shapeBlock(value) {
  const block = needObject(value, 'block')
  return {
    number: needQuantity(block.number, 'block.number'),
    hash: needString(block.hash, 'block.hash'),
    timestamp: needCount(block.timestamp, 'block.timestamp'),
    miner: optionalString(block.miner, 'block.miner'),
    difficulty: hexQuantity(block.difficulty),
    gasUsed: hexQuantity(block.gasUsed),
    gasLimit: hexQuantity(block.gasLimit),
    transactions: Array.isArray(block.transactions) ? block.transactions.length : null,
    uncles: Array.isArray(block.uncles) ? block.uncles.length : null,
  }
}

/** The node's head block (header fields and counts). */
export const readHead = (chainId) =>
  nodeCall(chainId, 'eth_getBlockByNumber', ['latest', false]).then((r) => mapReading(r, shapeBlock))

export const RECENT_BLOCKS = 8

/**
 * The head and the blocks before it, newest first. Single requests, one per block (the host
 * contract takes no batch). A block the node does not return ends the list there.
 */
export async function readRecentBlocks(chainId, count = RECENT_BLOCKS) {
  const head = await readHead(chainId)
  if (head.state !== 'read') return head
  const numbers = []
  for (let n = head.value.number - 1n; n >= 0n && numbers.length < count - 1; n -= 1n) numbers.push(n)
  const older = await Promise.all(
    numbers.map((n) => nodeCall(chainId, 'eth_getBlockByNumber', [`0x${n.toString(16)}`, false])),
  )
  const blocks = [head.value]
  let missing = 0
  for (const reading of older) {
    const shaped = mapReading(reading, shapeBlock)
    if (shaped.state === 'read') blocks.push(shaped.value)
    else missing += 1
  }
  // `missing` rides on the list so the view can say the list is short, and by how many.
  return { ...head, value: Object.assign(blocks, { missing }) }
}

export const VERDICTS = Object.freeze(['ok', 'needs_attention'])

export function shapeNodeStatus({ text, structured }) {
  const s = needObject(structured, 'mcp_node_status')
  return {
    text,
    verdict: needString(s.verdict, 'mcp_node_status.verdict'),
    // Required: an absent list would read as "the node names no problem".
    problems: needStrings(s.problems, 'mcp_node_status.problems'),
    network: optionalString(s.network, 'mcp_node_status.network'),
    connectedPeers: safeCount(s.connectedPeers),
    pendingPeers: safeCount(s.pendingPeers),
    peersUnavailable: optionalString(s.peersUnavailable, 'mcp_node_status.peersUnavailable'),
    notes: Array.isArray(s.notes) ? s.notes.filter((n) => typeof n === 'string') : [],
  }
}

/** The node's own verdict on itself, and the problems it names. */
export const readNodeStatus = (chainId) =>
  nodeTool(chainId, 'mcp_node_status').then((r) => mapReading(r, shapeNodeStatus))

export function shapeSyncStatus({ text, structured }) {
  const s = needObject(structured, 'mcp_sync_status')
  const speed = s.speed && typeof s.speed === 'object' ? s.speed : null
  return {
    text,
    state: needString(s.state, 'mcp_sync_status.state'),
    currentBlock: safeCount(s.currentBlock),
    targetBlock: safeCount(s.targetBlock),
    remainingBlocks: safeCount(s.remainingBlocks),
    // The node's own figure, as it wrote it. Never recomputed here.
    progress: typeof s.progress === 'string' ? s.progress : typeof s.progress === 'number' ? String(s.progress) : null,
    blocksPerMinute: speed ? optionalString(speed.blocksPerMinute, 'mcp_sync_status.speed.blocksPerMinute') : null,
    reason: optionalString(s.reason, 'mcp_sync_status.reason'),
    notes: Array.isArray(s.notes) ? s.notes.filter((n) => typeof n === 'string') : [],
  }
}

export const readSyncStatus = (chainId) =>
  nodeTool(chainId, 'mcp_sync_status').then((r) => mapReading(r, shapeSyncStatus))

export const readNodeInfoText = (chainId) => nodeTool(chainId, 'mcp_node_info').then(textOf)
export const readRecentLogs = (chainId) => nodeTool(chainId, 'mcp_recent_logs').then(textOf)
export const readPeerSummaryText = (chainId) => nodeTool(chainId, 'mcp_peer_list').then(textOf)
export const readChainActivityText = (chainId) => nodeTool(chainId, 'mcp_chain_activity').then(textOf)
export const readForkSchedule = (chainId) => nodeTool(chainId, 'get_fork_schedule').then(textOf)
export const readEmission = (chainId) => nodeTool(chainId, 'get_etc_emission').then(textOf)

export function shapeAdminNodeInfo(value) {
  const info = needObject(value, 'admin_nodeInfo')
  const eth = info.protocols && typeof info.protocols === 'object' ? info.protocols.eth : null
  return {
    id: optionalString(info.id, 'admin_nodeInfo.id'),
    enode: optionalString(info.enode, 'admin_nodeInfo.enode'),
    name: optionalString(info.name, 'admin_nodeInfo.name'),
    ip: optionalString(info.ip, 'admin_nodeInfo.ip'),
    listenAddr: optionalString(info.listenAddr, 'admin_nodeInfo.listenAddr'),
    activeFork: optionalString(info.activeFork, 'admin_nodeInfo.activeFork'),
    genesis: eth && typeof eth === 'object' ? optionalString(eth.genesis, 'admin_nodeInfo.protocols.eth.genesis') : null,
    networkId: eth && typeof eth === 'object' ? safeCount(eth.network) : null,
  }
}

export const readAdminNodeInfo = (chainId) =>
  nodeCall(chainId, 'admin_nodeInfo').then((r) => mapReading(r, shapeAdminNodeInfo))

/** The node prints socket addresses with a leading slash (`/1.2.3.4:30303`). */
const bareAddress = (value) => (typeof value === 'string' ? value.replace(/^\//, '') : null)

export function shapePeer(value) {
  const peer = needObject(value, 'net_listPeers[]')
  return {
    id: needString(peer.id, 'net_listPeers[].id'),
    address: bareAddress(peer.remoteAddress),
    nodeId: optionalString(peer.nodeId, 'net_listPeers[].nodeId'),
    inbound: typeof peer.incomingConnection === 'boolean' ? peer.incomingConnection : null,
    // The node's word for where the connection stands ("Connecting", "Handshaked", ...).
    status: optionalString(peer.status, 'net_listPeers[].status'),
  }
}

/** Every connection the node holds or is opening, with the node's own status word for each. */
export const readPeers = (chainId) =>
  nodeCall(chainId, 'net_listPeers').then((r) => mapReading(r, (v) => needArray(v, 'net_listPeers').map(shapePeer)))

export function shapePeerLimits(value) {
  const body = needObject(value, 'fukuii://peers/connected')
  const limits = body.limits && typeof body.limits === 'object' ? body.limits : {}
  return {
    connected: safeCount(body.connectedCount),
    pending: safeCount(body.pendingCount),
    minOutgoing: safeCount(limits.minOutgoing),
    maxOutgoing: safeCount(limits.maxOutgoing),
    maxIncoming: safeCount(limits.maxIncoming),
    maxPending: safeCount(limits.maxPending),
  }
}

export const readPeerLimits = (chainId) =>
  nodeResource(chainId, 'fukuii://peers/connected').then((r) => mapReading(r, shapePeerLimits))

const stringList = (what) => (value) => needStrings(value, what)

export const readBlockedIps = (chainId) =>
  nodeCall(chainId, 'admin_listBlockedIPs').then((r) => mapReading(r, stringList('admin_listBlockedIPs')))

export function shapeTxpoolStatus(value) {
  const status = needObject(value, 'txpool_status')
  return { pending: needCount(status.pending, 'txpool_status.pending'), queued: needCount(status.queued, 'txpool_status.queued') }
}

export const readTxpoolStatus = (chainId) =>
  nodeCall(chainId, 'txpool_status').then((r) => mapReading(r, shapeTxpoolStatus))

export function shapeTxpoolStatistics(value) {
  const stats = needObject(value, 'txpool_besuStatistics')
  return { maxSize: safeCount(stats.maxSize), localCount: safeCount(stats.localCount), remoteCount: safeCount(stats.remoteCount) }
}

export const readTxpoolStatistics = (chainId) =>
  nodeCall(chainId, 'txpool_besuStatistics').then((r) => mapReading(r, shapeTxpoolStatistics))

export const TXPOOL_ROWS = 100

/** `txpool_content` as rows, pending first then queued, each sender's by nonce. Capped, and it says so. */
export function shapeTxpoolContent(value) {
  const content = needObject(value, 'txpool_content')
  const rows = []
  let total = 0
  for (const lane of ['pending', 'queued']) {
    // Both lanes are required: `{}` would read as "the pool holds no transaction".
    const senders = needObject(content[lane], `txpool_content.${lane}`)
    for (const [sender, byNonce] of Object.entries(senders)) {
      if (byNonce === null || typeof byNonce !== 'object') continue
      for (const [nonce, tx] of Object.entries(byNonce)) {
        total += 1
        if (rows.length >= TXPOOL_ROWS || tx === null || typeof tx !== 'object') continue
        rows.push({
          lane,
          sender,
          nonce: safeCount(nonce),
          hash: optionalString(tx.hash, 'txpool_content.tx.hash'),
          to: optionalString(tx.to, 'txpool_content.tx.to'),
          value: hexQuantity(tx.value),
          gasPrice: hexQuantity(tx.gasPrice),
          gas: hexQuantity(tx.gas),
        })
      }
    }
  }
  return { rows, total, shown: rows.length }
}

export const readTxpoolContent = (chainId) =>
  nodeCall(chainId, 'txpool_content').then((r) => mapReading(r, shapeTxpoolContent))

/** What the listener serves: namespace -> version, as `rpc_modules` answered. */
export function shapeModules(value) {
  const modules = needObject(value, 'rpc_modules')
  const served = Object.keys(modules).filter((name) => typeof modules[name] === 'string')
  need(served.length > 0, 'rpc_modules')
  return served.sort()
}

export const readModules = (chainId) => nodeCall(chainId, 'rpc_modules').then((r) => mapReading(r, shapeModules))

export const readDatadir = (chainId) =>
  nodeCall(chainId, 'admin_datadir').then((r) => mapReading(r, (v) => needString(v, 'admin_datadir')))

export const CHECK_STATUSES = Object.freeze(['OK', 'ERROR'])

export function shapeHealth({ status, body }) {
  const checks = needArray(needObject(body, 'healthcheck').checks, 'healthcheck.checks').map((entry) => {
    const check = needObject(entry, 'healthcheck.checks[]')
    return {
      name: needString(check.name, 'healthcheck.checks[].name'),
      status: needString(check.status, 'healthcheck.checks[].status'),
      info: optionalString(check.info, 'healthcheck.checks[].info'),
    }
  })
  return { httpStatus: status, checks }
}

/** The node's own health checks. A failing check is an answer (the node says 500 and lists them). */
export const readHealth = (chainId) => nodeGet(chainId, '/healthcheck').then((r) => mapReading(r, shapeHealth))

export function shapeBuildInfo({ body }) {
  const info = needObject(body, 'buildinfo')
  return {
    name: optionalString(info.name, 'buildinfo.name'),
    version: needString(info.version, 'buildinfo.version'),
    commit: optionalString(info.gitHeadCommit, 'buildinfo.gitHeadCommit'),
    scalaVersion: optionalString(info.scalaVersion, 'buildinfo.scalaVersion'),
  }
}

export const readBuildInfo = (chainId) => nodeGet(chainId, '/buildinfo').then((r) => mapReading(r, shapeBuildInfo))
