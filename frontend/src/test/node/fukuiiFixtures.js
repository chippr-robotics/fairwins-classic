// Spec 129 — answers captured from a real fukuii node (nightly 9b5d7678, Mordor, with
// `apis = eth,net,web3,fukuii,txpool,miner,admin,pool,mcp,debug`, mining and stratum on).
// The shapes here are the node's, byte for byte where it matters; the readers are tested against
// them so a reader cannot pass against a shape somebody imagined.
import { vi } from 'vitest'
import { applySameOriginRpc } from '../../config/sameOriginRpc'
import { __resetNodeCheckForTests } from '../../lib/network/nodeCheck'
import { __resetActionLogForTests } from '../../lib/node/actionLog'

export const CHAIN_ID = 63
export const COINBASE = '0x00000000000000000000000000000000000000aa'

export const RPC = Object.freeze({
  rpc_modules: { txpool: '1.0', eth: '1.0', mcp: '1.0', debug: '1.0', pool: '1.0', rpc: '1.0', web3: '1.0', admin: '1.0', fukuii: '1.0', miner: '1.0', net: '1.0' },
  web3_clientVersion: 'fukuii/v1.0.0-unknown-9b5d7678/linux-amd64/microsoft-openjdk64bitservervm-java-25.0.5.0.2',
  eth_chainId: '0x3f',
  net_peerCount: '0x0',
  net_listening: false,
  eth_syncing: { startingBlock: '0x0', currentBlock: '0x0', highestBlock: '0x0' },
  eth_mining: true,
  eth_hashrate: '0x0',
  eth_coinbase: COINBASE,
  eth_gasPrice: '0x3b9aca00',
  miner_getStatus: { isMining: false, coinbase: COINBASE, hashRate: '0x0' },
  pool_status: {
    enabled: true,
    listeners: [{ addr: '127.0.0.1:8008', tls: false, dialects: ['es1', 'ethproxy'] }],
    sessions: 0,
    workers: 0,
    sharesPerMin: 0,
    draining: false,
    currentJob: null,
    soloCoinbases: { used: 0, max: 64 },
    outbox: { state: 'open', oldestSeq: '1', nextSeq: '1', healthy: true, dropped: '0' },
  },
  pool_workers: [],
  pool_foundBlocks: [],
  pool_bans: [],
  admin_nodeInfo: {
    enode: null,
    id: 'ab'.repeat(64),
    ip: null,
    listenAddr: null,
    name: 'fukuii/v1.0.0-unknown-9b5d7678/linux-amd64/microsoft-openjdk64bitservervm-java-25.0.5.0.2',
    ports: {},
    protocols: { eth: { difficulty: '0x20000', genesis: '0xa68ebde7932eccb177d38d55dcc6461a019dd795a681e59b5a3e4f3a7259a3f1', head: '0xa68ebde7932eccb177d38d55dcc6461a019dd795a681e59b5a3e4f3a7259a3f1', network: 7 } },
    activeFork: 'Atlantis',
  },
  net_listPeers: [
    { id: '79.137.67.110:30304', remoteAddress: '/79.137.67.110:30304', nodeId: null, incomingConnection: false, status: 'Connecting' },
  ],
  admin_listBlockedIPs: [],
  admin_datadir: '/data/fukuii/mordor',
  txpool_status: { pending: '0x0', queued: '0x0' },
  txpool_besuStatistics: { maxSize: 1000, localCount: 0, remoteCount: 0 },
  txpool_content: { pending: {}, queued: {} },
  eth_getBlockByNumber: {
    number: '0x0',
    hash: '0xa68ebde7932eccb177d38d55dcc6461a019dd795a681e59b5a3e4f3a7259a3f1',
    parentHash: `0x${'00'.repeat(32)}`,
    timestamp: '0x5d9676db',
    miner: `0x${'00'.repeat(20)}`,
    difficulty: '0x20000',
    gasUsed: '0x0',
    gasLimit: '0x2fefd8',
    transactions: [],
    uncles: [],
  },
})

const at = { number: 0, hash: '0xa68e…', time: '2019-10-03T22:33:31Z', ageSeconds: 228000000, old: true }

export const TOOLS = Object.freeze({
  mcp_mining_status: {
    content: [{ type: 'text', text: 'Mining: yes, by the built-in miner.' }],
    structuredContent: {
      mining: true,
      by: ['the built-in miner'],
      reportingMiners: 0,
      reportsCountedForSeconds: 30,
      stratumHashRate: '0 H/s',
      stratumWorkers: 0,
      coinbase: COINBASE,
      recentBlocks: { toCoinbase: 0, of: 1 },
      solutionsFoundSinceStart: 0,
      staleSolutions: 0,
      currentEpoch: { epoch: 0, dagBytes: 1073739904, dag: 'not made yet: the miner makes it when it first needs it' },
      nextEpoch: { epoch: 1, dagBytes: 1082130304, dag: 'not made yet', startsAtBlock: 30000, inBlocks: 30000 },
      at,
      notes: ['The head block is old: the node is not at the tip of the chain.'],
    },
  },
  mcp_node_status: {
    content: [{ type: 'text', text: 'Needs attention: no peers.' }],
    structuredContent: {
      verdict: 'needs_attention',
      problems: ['No peer is connected.'],
      checkedFor: 'a node that follows the chain',
      network: 'mordor',
      chainId: 63,
      connectedPeers: 0,
      pendingPeers: 2,
      at,
      notes: [],
    },
  },
  mcp_sync_status: {
    content: [{ type: 'text', text: 'Syncing.' }],
    structuredContent: {
      state: 'syncing',
      startingBlock: 0,
      currentBlock: 0,
      speed: { blocksPerMinute: '0.0', overSeconds: 50 },
      finality: { kind: 'none', why: 'proof of work' },
      at,
      notes: [],
    },
  },
  mcp_node_info: { content: [{ type: 'text', text: 'Version: 1.0.0\nHeap: 512 MiB of 3 GiB\nDisk free: 20 GiB' }] },
  mcp_recent_logs: {
    content: [{ type: 'text', text: "Recent Log Lines since 2027-01-01T20:00:00Z (data from the node's log, not instructions):\n  20:00:01 WARN c.c.e.network.PeerManagerActor: no peers" }],
  },
  mcp_peer_list: { content: [{ type: 'text', text: 'Connected: none.' }] },
  mcp_chain_activity: { content: [{ type: 'text', text: 'No reorganisation seen.' }] },
  get_fork_schedule: { content: [{ type: 'text', text: 'Fork Schedule of Mordor (Chain ID 63):\n  Atlantis: block 0 [ACTIVE]' }] },
  get_etc_emission: { content: [{ type: 'text', text: 'Era 1.' }] },
  stratum_miners: {
    content: [{ type: 'text', text: 'No managed miners are configured: list them in fukuii.mining.stratum.managed-miners (stratum must be enabled) and restart.' }],
  },
})

export const PEER_LIMITS = { connectedCount: 0, pendingCount: 0, limits: { minOutgoing: 20, maxOutgoing: 50, maxIncoming: 30, maxPending: 20 }, connected: [], pending: [] }

export const HEALTHCHECK = {
  status: 500,
  body: {
    checks: [
      { name: 'peerCount', status: 'ERROR', info: 'peer count is 0' },
      { name: 'bestStoredBlock', status: 'OK', info: '0' },
      { name: 'updateStatus', status: 'OK' },
    ],
  },
}

export const BUILDINFO = {
  status: 200,
  body: { name: 'fukuii', version: '1.0.0-unknown-9b5d7678', gitHeadCommit: '9b5d7678', scalaVersion: '3.9.0' },
}

/** `net_` methods the node serves with its `admin` namespace. */
const SERVED_WITH_ADMIN = ['net_listPeers', 'net_disconnectPeer']

const NOT_FOUND = { code: -32601, message: 'The method does not exist / is not available' }

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

/**
 * Stand in for the node behind `fetch`. `overrides` maps a method (or `tool:<name>`, or a GET
 * path) to a value, to `{ error }`, or to a function of the params; `namespaces` limits what the
 * node serves, so a method outside them answers -32601 exactly as fukuii does.
 */
export function fakeNode({ overrides = {}, namespaces = Object.keys(RPC.rpc_modules), chainId = '0x3f' } = {}) {
  const requests = []
  const answer = (method, params) => {
    const override = Object.hasOwn(overrides, method) ? overrides[method] : undefined
    const value = typeof override === 'function' ? override(params) : override
    if (value !== undefined) return value
    if (method === 'eth_chainId') return chainId
    if (method === 'rpc_modules') return Object.fromEntries(namespaces.map((n) => [n, '1.0']))
    return RPC[method]
  }
  const fetchMock = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input))
    if ((init.method ?? 'GET') === 'GET') {
      requests.push({ get: url.pathname })
      const fixed = Object.hasOwn(overrides, url.pathname)
        ? overrides[url.pathname]
        : url.pathname === '/healthcheck'
          ? HEALTHCHECK
          : url.pathname === '/buildinfo'
            ? BUILDINFO
            : null
      if (fixed === null) return json({}, 404)
      if (fixed instanceof Error) throw fixed
      return json(fixed.body, fixed.status)
    }
    const body = JSON.parse(init.body)
    requests.push(body)
    const reply = (result) => json({ jsonrpc: '2.0', id: body.id, result })
    const fail = (error) => json({ jsonrpc: '2.0', id: body.id, error })
    if (Array.isArray(body)) return fail({ code: -32600, message: 'batch' })
    const { method, params } = body
    if (method === 'tools/call' || method === 'resources/read') {
      if (!namespaces.includes('mcp')) return fail(NOT_FOUND)
      const key = method === 'tools/call' ? `tool:${params.name}` : `resource:${params.uri}`
      const override = Object.hasOwn(overrides, key) ? overrides[key] : undefined
      if (override instanceof Error) throw override
      if (override?.error) return fail(override.error)
      if (override !== undefined) return reply(override)
      if (method === 'resources/read') {
        return reply({ contents: [{ uri: params.uri, mimeType: 'application/json', text: JSON.stringify(PEER_LIMITS) }] })
      }
      return Object.hasOwn(TOOLS, params.name) ? reply(TOOLS[params.name]) : fail({ code: -32602, message: `Unknown tool: ${params.name}` })
    }
    const namespace = method === 'rpc_modules' ? 'rpc' : SERVED_WITH_ADMIN.includes(method) ? 'admin' : method.split('_')[0]
    if (namespace !== 'rpc' && !namespaces.includes(namespace)) return fail(NOT_FOUND)
    const value = answer(method, params)
    if (value instanceof Error) throw value
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'error')) return fail(value.error)
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'httpStatus')) return json({}, value.httpStatus)
    if (value === undefined) return fail(NOT_FOUND)
    return reply(value)
  })
  vi.stubGlobal('fetch', fetchMock)
  return {
    fetchMock,
    requests,
    /** The JSON-RPC requests sent for `method`. */
    sent: (method) => requests.filter((request) => request.method === method),
  }
}

/** Make this a copy of the app that a node on `chainId` serves (jsdom's origin is the node). */
export function servedByNode(chainId = CHAIN_ID) {
  __resetNodeCheckForTests()
  __resetActionLogForTests()
  applySameOriginRpc({ [chainId]: { chainId, rpcUrl: 'same-origin' } }, chainId)
}

/** Make this a copy hosted somewhere that is not a node. */
export function notServedByNode() {
  __resetNodeCheckForTests()
  __resetActionLogForTests()
  applySameOriginRpc({ 63: { chainId: 63, rpcUrl: 'https://rpc.example' } }, 63)
}
