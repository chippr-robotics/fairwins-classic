// Spec 129 — the one way the console talks to a node.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nodeCall, nodeGet, nodeResource, nodeTool, nodeWrite, hasServingNode } from '../../lib/node/nodeClient'
import { NODE_METHODS, NODE_TOOLS, OPERATOR_NAMESPACES } from '../../lib/node/methods'
import { describeReading, mapReading, read, ShapeError } from '../../lib/node/reading'
import { CHAIN_ID, COINBASE, fakeNode, notServedByNode, servedByNode } from './fukuiiFixtures'

beforeEach(() => servedByNode())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('which node', () => {
  it('asks the origin that served the page, with one request and never a batch', async () => {
    const node = fakeNode()
    const reading = await nodeCall(CHAIN_ID, 'eth_coinbase')
    expect(reading).toMatchObject({ state: 'read', value: COINBASE })
    const [url, init] = node.fetchMock.mock.calls.at(-1)
    expect(new URL(url).origin).toBe(window.location.origin)
    const body = JSON.parse(init.body)
    expect(Array.isArray(body)).toBe(false)
    expect(body).toMatchObject({ jsonrpc: '2.0', method: 'eth_coinbase', params: [] })
  })

  it('asks the chain first, and reads nothing from a node on another network', async () => {
    const node = fakeNode({ chainId: '0x3d' })
    const reading = await nodeCall(CHAIN_ID, 'eth_coinbase')
    expect(reading).toMatchObject({ state: 'unreadable', reason: 'wrong-chain' })
    expect(node.sent('eth_coinbase')).toHaveLength(0)
    expect(node.sent('eth_chainId')).toHaveLength(1)
  })

  it('sends nothing at all from a copy that no node serves', async () => {
    notServedByNode()
    const node = fakeNode()
    expect(hasServingNode(CHAIN_ID)).toBe(false)
    expect(await nodeCall(CHAIN_ID, 'eth_coinbase')).toMatchObject({ state: 'unreadable', reason: 'no-node' })
    expect(await nodeWrite(CHAIN_ID, 'miner_stop')).toMatchObject({ sent: false })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })
})

describe('the closed list', () => {
  it('sends no method that is not on it', async () => {
    const node = fakeNode()
    for (const method of ['personal_unlockAccount', 'debug_setHead', 'eth_sendTransaction', 'admin_exportChain']) {
      expect(await nodeCall(CHAIN_ID, method)).toMatchObject({ state: 'unreadable', reason: 'not-listed' })
      expect((await nodeWrite(CHAIN_ID, method)).sent).toBe(false)
    }
    expect(node.fetchMock).not.toHaveBeenCalled()
  })

  it('a write is not sent as a read, nor a read as a write', async () => {
    const node = fakeNode()
    expect(await nodeCall(CHAIN_ID, 'miner_stop')).toMatchObject({ reason: 'not-listed' })
    expect(await nodeWrite(CHAIN_ID, 'eth_mining')).toMatchObject({ sent: false })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })

  it('has no method that unlocks, signs, traces or rewinds', () => {
    for (const [method, row] of Object.entries(NODE_METHODS)) {
      expect(['personal', 'debug', 'test', 'qa', 'trace'], method).not.toContain(row.namespace)
      expect(method).not.toMatch(/^(personal|debug|test|qa|trace)_/)
    }
    expect(OPERATOR_NAMESPACES).toContain('miner')
    expect(NODE_TOOLS.filter((tool) => /point_here|restore|restart|_pool$/.test(tool))).toEqual([])
  })
})

describe('four outcomes, and only one holds a value', () => {
  it('a namespace the listener does not serve is not-served, not unreadable and not zero', async () => {
    fakeNode({ namespaces: ['eth', 'net', 'web3'] })
    const reading = await nodeCall(CHAIN_ID, 'pool_status')
    expect(reading).toEqual({ state: 'not-served', method: 'pool_status' })
    expect(Object.hasOwn(reading, 'value')).toBe(false)
    expect(describeReading(reading)).toMatch(/"pool" methods are not enabled/)
  })

  it("the node's own refusal keeps the node's words", async () => {
    fakeNode({ overrides: { pool_status: { error: { code: -32052, message: 'stratum is disabled', data: { reason: 'disabled' } } } } })
    const reading = await nodeCall(CHAIN_ID, 'pool_status')
    expect(reading).toMatchObject({ state: 'refused', code: -32052, message: 'stratum is disabled', data: { reason: 'disabled' } })
    expect(Object.hasOwn(reading, 'value')).toBe(false)
  })

  it.each([
    [403, 'origin-refused'],
    [429, 'busy'],
    [503, 'busy'],
    [404, 'not-rpc'],
  ])('HTTP %i is unreadable (%s)', async (httpStatus, reason) => {
    fakeNode({ overrides: { eth_mining: { httpStatus } } })
    const reading = await nodeCall(CHAIN_ID, 'eth_mining')
    expect(reading).toMatchObject({ state: 'unreadable', reason })
    expect(Object.hasOwn(reading, 'value')).toBe(false)
  })

  it('a request that fails to connect is unreadable', async () => {
    fakeNode({ overrides: { eth_mining: new TypeError('Failed to fetch') } })
    expect(await nodeCall(CHAIN_ID, 'eth_mining')).toMatchObject({ state: 'unreadable', reason: 'unreachable' })
  })

  it('a request with no answer expires to unreadable', async () => {
    const node = fakeNode()
    await nodeCall(CHAIN_ID, 'eth_mining') // the chain check, on real timers
    vi.useFakeTimers()
    node.fetchMock.mockImplementation(() => new Promise(() => {}))
    const pending = nodeCall(CHAIN_ID, 'eth_mining')
    await vi.advanceTimersByTimeAsync(10001)
    expect(await pending).toMatchObject({ state: 'unreadable', reason: 'timeout' })
  })

  it('a shape the app does not know is unreadable, never a half-filled value', () => {
    const shaped = mapReading(read({ nope: 1 }), () => {
      throw new ShapeError('x')
    })
    expect(shaped).toMatchObject({ state: 'unreadable', reason: 'unexpected-shape' })
  })
})

describe("the node's own summaries", () => {
  it('a tool answers its text and its structured content', async () => {
    fakeNode()
    const reading = await nodeTool(CHAIN_ID, 'mcp_mining_status')
    expect(reading.state).toBe('read')
    expect(reading.value.text).toMatch(/built-in miner/)
    expect(reading.value.structured.mining).toBe(true)
  })

  it('a tool with no structured content has none, and is still read', async () => {
    fakeNode()
    const reading = await nodeTool(CHAIN_ID, 'mcp_node_info')
    expect(reading.value.structured).toBeNull()
    expect(reading.value.text).toMatch(/Heap/)
  })

  it('a tool that answers isError is refused, with the node’s code', async () => {
    fakeNode({
      overrides: {
        'tool:stratum_miners': {
          content: [{ type: 'text', text: 'Error NOT_SERVED: no miners' }],
          structuredContent: { code: 'NOT_SERVED', message: 'No managed miners are configured.', retriable: false },
          isError: true,
        },
      },
    })
    expect(await nodeTool(CHAIN_ID, 'stratum_miners')).toMatchObject({
      state: 'refused',
      message: 'No managed miners are configured.',
      data: { code: 'NOT_SERVED' },
    })
  })

  it('is not-served where the listener has no mcp namespace', async () => {
    fakeNode({ namespaces: ['eth', 'net', 'web3', 'miner'] })
    expect((await nodeTool(CHAIN_ID, 'mcp_node_status')).state).toBe('not-served')
    expect((await nodeResource(CHAIN_ID, 'fukuii://peers/connected')).state).toBe('not-served')
  })

  it('sends no tool that is not on the list', async () => {
    const node = fakeNode()
    expect(await nodeTool(CHAIN_ID, 'stratum_miner_restart', { name: 'rig1' })).toMatchObject({ reason: 'not-listed' })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })
})

describe('the health paths', () => {
  it('a failing check is an answer: the body is read whatever the status', async () => {
    fakeNode()
    const reading = await nodeGet(CHAIN_ID, '/healthcheck')
    expect(reading).toMatchObject({ state: 'read', value: { status: 500 } })
    expect(reading.value.body.checks[0]).toMatchObject({ name: 'peerCount', status: 'ERROR' })
  })

  it('only the listed paths are asked', async () => {
    const node = fakeNode()
    expect(await nodeGet(CHAIN_ID, '/metrics')).toMatchObject({ reason: 'not-listed' })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })
})

describe('a write says whether it was sent', () => {
  it('sent, and answered', async () => {
    const node = fakeNode({ overrides: { miner_stop: true } })
    expect(await nodeWrite(CHAIN_ID, 'miner_stop')).toMatchObject({ sent: true, reading: { state: 'read', value: true } })
    expect(node.sent('miner_stop')).toHaveLength(1)
  })

  it('not sent to a node on another network', async () => {
    const node = fakeNode({ chainId: '0x1' })
    expect(await nodeWrite(CHAIN_ID, 'miner_stop')).toMatchObject({ sent: false, reading: { reason: 'wrong-chain' } })
    expect(node.sent('miner_stop')).toHaveLength(0)
  })
})
