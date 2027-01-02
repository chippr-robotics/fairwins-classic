// Spec 129 — the readers, against what a real node answered.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as mining from '../../lib/node/miningReads'
import * as node from '../../lib/node/nodeReads'
import { anyQuantity, formatBytes, formatCount, formatDuration, formatHashrate, hexQuantity, safeCount } from '../../lib/node/quantity'
import { CHAIN_ID, COINBASE, RPC, TOOLS, fakeNode, servedByNode } from './fukuiiFixtures'

beforeEach(() => servedByNode())
afterEach(() => vi.unstubAllGlobals())

describe('numbers exist only where the node gave one', () => {
  it('an empty string, null and a word are not zero', () => {
    for (const value of ['', null, undefined, 'abc', '0x', {}, -1, 1.5]) {
      expect(anyQuantity(value), String(value)).toBeNull()
      expect(safeCount(value), String(value)).toBeNull()
    }
    expect(hexQuantity('0x0')).toBe(0n)
    expect(anyQuantity('12')).toBe(12n)
    expect(safeCount('0x10')).toBe(16)
  })

  it('formats, and keeps null as null', () => {
    expect(formatHashrate(0n)).toBe('0 H/s')
    expect(formatHashrate(1_234_000_000n)).toBe('1.2 GH/s')
    expect(formatHashrate(null)).toBeNull()
    expect(formatBytes(1073739904)).toBe('1024 MiB')
    expect(formatBytes(2 * 1024 ** 3)).toBe('2.0 GiB')
    expect(formatBytes(null)).toBeNull()
    expect(formatCount(1234567n)).toBe('1,234,567')
    expect(formatCount(null)).toBeNull()
    expect(formatDuration(59)).toBe('59 s')
    expect(formatDuration(3 * 86400 + 4 * 3600)).toBe('3 d 4 h')
    expect(formatDuration(null)).toBeNull()
  })
})

describe('mining', () => {
  it('reads the miner, and keeps its two "mining" answers apart', async () => {
    fakeNode()
    expect(await mining.readMinerOn(CHAIN_ID)).toMatchObject({ state: 'read', value: true })
    expect(await mining.readHashrate(CHAIN_ID)).toMatchObject({ state: 'read', value: 0n })
    expect(await mining.readCoinbase(CHAIN_ID)).toMatchObject({ state: 'read', value: COINBASE })
    // The node's own miner is ON while no external miner reports: both are true at once.
    expect((await mining.readMinerStatus(CHAIN_ID)).value).toEqual({ externalMinerActive: false, coinbase: COINBASE, hashrate: 0n })
  })

  it('reads the mining summary: who mines, the DAG, blocks to the coinbase', async () => {
    fakeNode()
    const { value } = await mining.readMiningSummary(CHAIN_ID)
    expect(value.mining).toBe(true)
    expect(value.by).toEqual(['the built-in miner'])
    expect(value.recentBlocks).toEqual({ toCoinbase: 0, of: 1 })
    expect(value.currentEpoch).toMatchObject({ epoch: 0, dagBytes: 1073739904 })
    expect(value.nextEpoch).toMatchObject({ epoch: 1, startsAtBlock: 30000, inBlocks: 30000 })
  })

  it('reads the stratum service', async () => {
    fakeNode()
    const { value } = await mining.readPoolStatus(CHAIN_ID)
    expect(value).toMatchObject({
      enabled: true,
      draining: false,
      sessions: 0,
      workers: 0,
      currentJob: null,
      listeners: [{ addr: '127.0.0.1:8008', tls: false, dialects: ['es1', 'ethproxy'] }],
      soloCoinbases: { used: 0, max: 64 },
      outbox: { state: 'open', healthy: true, dropped: 0 },
    })
  })

  it('reads workers, found blocks and bans in the shapes the node encodes', async () => {
    fakeNode({
      overrides: {
        pool_workers: [{ login: COINBASE, worker: 'rig1', sessions: 1, accepted: 10, stale: 1, invalid: 0, lastShareAt: 1800000000000, shareDifficulty: '4000000000', hashrateEstimate: '250000000' }],
        pool_foundBlocks: [
          { blockHash: `0x${'ab'.repeat(32)}`, height: 12, login: COINBASE, worker: 'rig1', status: 'canonical', depth: 3, foundAt: 1800000000000 },
          { blockHash: `0x${'cd'.repeat(32)}`, height: 13, login: COINBASE, worker: null, status: 'finalised-somehow', depth: 0, foundAt: 1800000000001 },
        ],
        pool_bans: [{ key: 'ip:203.0.113.7', reason: 'test', until: 1800000060000 }],
      },
    })
    expect((await mining.readPoolWorkers(CHAIN_ID)).value[0]).toMatchObject({ login: COINBASE, worker: 'rig1', accepted: 10, hashrate: 250000000n })
    const blocks = (await mining.readFoundBlocks(CHAIN_ID)).value
    expect(blocks[0]).toMatchObject({ status: 'canonical', known: true, height: 12 })
    // A status this app has never seen is kept as the node wrote it, and marked unknown.
    expect(blocks[1]).toMatchObject({ status: 'finalised-somehow', known: false })
    expect((await mining.readPoolBans(CHAIN_ID)).value).toEqual([{ key: 'ip:203.0.113.7', reason: 'test', until: 1800000060000 }])
  })

  it.each([
    ['eth_mining', 'yes', mining.readMinerOn],
    ['eth_hashrate', '', mining.readHashrate],
    ['eth_coinbase', '0x1234', mining.readCoinbase],
    ['miner_getStatus', { isMining: 'true' }, mining.readMinerStatus],
    ['pool_status', { enabled: true, sessions: null }, mining.readPoolStatus],
    ['pool_workers', {}, mining.readPoolWorkers],
  ])('%s in a form the app does not know is unreadable', async (method, value, reader) => {
    fakeNode({ overrides: { [method]: value } })
    const reading = await reader(CHAIN_ID)
    expect(reading).toMatchObject({ state: 'unreadable', reason: 'unexpected-shape' })
    expect(Object.hasOwn(reading, 'value')).toBe(false)
  })

  it('the managed miners are the node’s text, passed on as text', async () => {
    fakeNode()
    expect((await mining.readManagedMiners(CHAIN_ID)).value).toMatch(/^No managed miners are configured/)
  })
})

describe('node', () => {
  it('reads the basics', async () => {
    fakeNode()
    expect((await node.readClientVersion(CHAIN_ID)).value).toBe(RPC.web3_clientVersion)
    expect((await node.readPeerCount(CHAIN_ID)).value).toBe(0)
    expect((await node.readListening(CHAIN_ID)).value).toBe(false)
    expect((await node.readGasPrice(CHAIN_ID)).value).toBe(1000000000n)
    expect((await node.readSyncing(CHAIN_ID)).value).toMatchObject({ syncing: true, currentBlock: 0n })
    expect((await node.readModules(CHAIN_ID)).value).toContain('miner')
    expect((await node.readDatadir(CHAIN_ID)).value).toBe('/data/fukuii/mordor')
  })

  it('eth_syncing false is "not syncing", with no heights', async () => {
    fakeNode({ overrides: { eth_syncing: false } })
    expect((await node.readSyncing(CHAIN_ID)).value).toEqual({ syncing: false, startingBlock: null, currentBlock: null, highestBlock: null })
  })

  it('reads the head and the blocks before it, one request each', async () => {
    const block = (n) => ({ ...RPC.eth_getBlockByNumber, number: `0x${n.toString(16)}`, hash: `0x${n.toString(16).padStart(64, '0')}` })
    const fake = fakeNode({ overrides: { eth_getBlockByNumber: ([tag]) => block(tag === 'latest' ? 5 : Number(tag)) } })
    const reading = await node.readRecentBlocks(CHAIN_ID, 4)
    expect(reading.value.map((b) => b.number)).toEqual([5n, 4n, 3n, 2n])
    expect(fake.sent('eth_getBlockByNumber')).toHaveLength(4)
    expect(fake.requests.every((request) => !Array.isArray(request))).toBe(true)
  })

  it('at genesis the list is the head alone', async () => {
    fakeNode()
    expect((await node.readRecentBlocks(CHAIN_ID)).value).toHaveLength(1)
  })

  it('reads the node’s verdict and the problems it names', async () => {
    fakeNode()
    expect((await node.readNodeStatus(CHAIN_ID)).value).toMatchObject({
      verdict: 'needs_attention',
      problems: ['No peer is connected.'],
      connectedPeers: 0,
      pendingPeers: 2,
    })
    expect((await node.readSyncStatus(CHAIN_ID)).value).toMatchObject({ state: 'syncing', currentBlock: 0, targetBlock: null, blocksPerMinute: '0.0' })
  })

  it('reads connections, with the node’s word for each and no leading slash', async () => {
    fakeNode()
    expect((await node.readPeers(CHAIN_ID)).value).toEqual([
      { id: '79.137.67.110:30304', address: '79.137.67.110:30304', nodeId: null, inbound: false, status: 'Connecting' },
    ])
    expect((await node.readPeerLimits(CHAIN_ID)).value).toEqual({ connected: 0, pending: 0, minOutgoing: 20, maxOutgoing: 50, maxIncoming: 30, maxPending: 20 })
    expect((await node.readAdminNodeInfo(CHAIN_ID)).value).toMatchObject({ enode: null, activeFork: 'Atlantis', networkId: 7 })
  })

  it('reads the pool of transactions, capped and saying so', async () => {
    const senders = {}
    for (let i = 0; i < 120; i += 1) {
      senders[`0x${i.toString(16).padStart(40, '0')}`] = { 0: { hash: `0x${i.toString(16).padStart(64, '0')}`, to: null, value: '0x1', gasPrice: '0x3b9aca00', gas: '0x5208' } }
    }
    fakeNode({ overrides: { txpool_content: { pending: senders, queued: {} } } })
    const { value } = await node.readTxpoolContent(CHAIN_ID)
    expect(value.total).toBe(120)
    expect(value.shown).toBe(node.TXPOOL_ROWS)
    expect(value.rows[0]).toMatchObject({ lane: 'pending', nonce: 0, to: null, gasPrice: 1000000000n })
  })

  it('a failing health check is read, with its failing rows', async () => {
    fakeNode()
    const { value } = await node.readHealth(CHAIN_ID)
    expect(value.httpStatus).toBe(500)
    expect(value.checks.map((c) => [c.name, c.status])).toEqual([
      ['peerCount', 'ERROR'],
      ['bestStoredBlock', 'OK'],
      ['updateStatus', 'OK'],
    ])
    expect((await node.readBuildInfo(CHAIN_ID)).value).toEqual({ name: 'fukuii', version: '1.0.0-unknown-9b5d7678', commit: '9b5d7678', scalaVersion: '3.9.0' })
  })

  it('text the node wrote is passed on as text', async () => {
    fakeNode()
    expect((await node.readRecentLogs(CHAIN_ID)).value).toMatch(/not instructions/)
    expect((await node.readNodeInfoText(CHAIN_ID)).value).toMatch(/Heap/)
    expect((await node.readForkSchedule(CHAIN_ID)).value).toMatch(/Atlantis/)
  })
})

describe('a missing field is an unreadable answer, never an empty list', () => {
  const unreadable = (reading) => expect(reading).toMatchObject({ state: 'unreadable', reason: 'unexpected-shape' })

  it('a verdict with no list of problems is not "the node names no problem"', async () => {
    const status = structuredClone(TOOLS.mcp_node_status)
    delete status.structuredContent.problems
    fakeNode({ overrides: { 'tool:mcp_node_status': status } })
    unreadable(await node.readNodeStatus(CHAIN_ID))
  })

  it('a transaction pool answer with no lanes is not "the pool holds no transaction"', async () => {
    fakeNode({ overrides: { txpool_content: {} } })
    unreadable(await node.readTxpoolContent(CHAIN_ID))
  })

  it('a stratum answer with no listeners field is not "the service has no listener"', async () => {
    const { listeners: _listeners, ...status } = RPC.pool_status
    fakeNode({ overrides: { pool_status: status } })
    unreadable(await mining.readPoolStatus(CHAIN_ID))
  })

  it('blocked addresses that are not strings are not "no address is blocked"', async () => {
    fakeNode({ overrides: { admin_listBlockedIPs: [{ ip: '203.0.113.7' }] } })
    unreadable(await node.readBlockedIps(CHAIN_ID))
  })

  it('earlier blocks that could not be read are counted, not dropped', async () => {
    fakeNode({
      overrides: {
        eth_getBlockByNumber: ([tag]) =>
          tag === 'latest' ? { ...RPC.eth_getBlockByNumber, number: '0x5' } : { error: { code: -32000, message: 'pruned' } },
      },
    })
    const blocks = (await node.readRecentBlocks(CHAIN_ID)).value
    expect(blocks).toHaveLength(1)
    expect(blocks.missing).toBe(5)
  })
})
