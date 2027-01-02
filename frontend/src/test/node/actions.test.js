// Spec 129 — every change the console can ask of a node: what is sent, once, and what it came to.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTION_CLASS, NODE_ACTIONS, OUTCOME, parseBanDuration, runAction } from '../../lib/node/actions'
import { actionLog } from '../../lib/node/actionLog'
import { NODE_CONSOLE_PREF_KEY, isConsoleReadOnly, setConsoleReadOnly } from '../../lib/node/consolePrefs'
import { NODE_METHODS } from '../../lib/node/methods'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CHAIN_ID, fakeNode, servedByNode } from './fukuiiFixtures'

const ENODE = `enode://${'ab'.repeat(64)}@10.0.0.5:30303`
const ADDRESS = '0x00000000000000000000000000000000000000bb'

beforeEach(() => {
  servedByNode()
  setConsoleReadOnly(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  setConsoleReadOnly(false)
})

describe('the action table', () => {
  it('every action names a write method on the closed list, and a class', () => {
    for (const [id, action] of Object.entries(NODE_ACTIONS)) {
      expect(NODE_METHODS[action.method]?.write, id).toBe(true)
      expect(Object.values(ACTION_CLASS), id).toContain(action.cls)
      expect(action.effect.length, id).toBeGreaterThan(20)
    }
  })

  it('every write method on the list belongs to an action', () => {
    const used = new Set(Object.values(NODE_ACTIONS).map((action) => action.method))
    const writes = Object.entries(NODE_METHODS).filter(([, row]) => row.write).map(([method]) => method)
    expect(writes.filter((method) => !used.has(method))).toEqual([])
  })

  it('what interrupts mining or moves the reward is disruptive, as the TUI classes it', () => {
    for (const id of ['miner.start', 'miner.stop', 'miner.coinbase', 'stratum.drain', 'stratum.ban', 'stratum.kick', 'peer.add', 'peer.remove', 'ip.block']) {
      expect(NODE_ACTIONS[id].cls, id).toBe(ACTION_CLASS.DISRUPT)
    }
    for (const id of ['peer.trust', 'peer.untrust', 'peer.limit', 'log.level']) {
      expect(NODE_ACTIONS[id].cls, id).toBe(ACTION_CLASS.ADJUST)
    }
  })
})

describe('what is sent', () => {
  it.each([
    ['miner.start', {}, []],
    ['miner.stop', {}, []],
    ['miner.coinbase', { address: ADDRESS }, [ADDRESS]],
    ['stratum.drain', {}, []],
    ['stratum.resume', {}, []],
    ['stratum.ban', { kind: 'ip', subject: '203.0.113.7', duration: '30m', reason: '' }, ['ip:203.0.113.7', 1800]],
    ['stratum.ban', { kind: 'login', subject: ADDRESS.toUpperCase().replace('0X', '0x'), duration: '7d', reason: 'flood' }, [`login:${ADDRESS}`, 604800, 'flood']],
    ['stratum.unban', { key: 'ip:203.0.113.7' }, ['ip:203.0.113.7']],
    ['stratum.kick', { sessionId: 'AB'.repeat(16) }, ['ab'.repeat(16)]],
    ['peer.add', { enode: ENODE }, [ENODE]],
    ['peer.remove', { enode: ENODE }, [ENODE]],
    ['peer.trust', { enode: ENODE }, [ENODE]],
    ['peer.untrust', { enode: ENODE }, [ENODE]],
    ['peer.disconnect', { id: '79.137.67.110:30304' }, ['79.137.67.110:30304']],
    ['peer.limit', { limit: '40' }, [40]],
    ['ip.block', { ip: '203.0.113.9' }, ['203.0.113.9']],
    ['ip.unblock', { ip: '2001:db8::1' }, ['2001:db8::1']],
    ['log.level', { level: 'DEBUG', logger: '' }, ['DEBUG']],
    ['log.level', { level: 'DEBUG', logger: 'com.chipprbots.ethereum.network' }, ['DEBUG', ['com.chipprbots.ethereum.network']]],
  ])('%s %j sends %j', (id, values, params) => {
    expect(NODE_ACTIONS[id].prepare(values)).toMatchObject({ params, errors: null })
  })

  it.each([
    ['miner.coinbase', { address: '0x1234' }, 'address'],
    ['miner.coinbase', { address: '' }, 'address'],
    ['stratum.ban', { kind: 'ip', subject: ADDRESS, duration: '30m' }, 'subject'],
    ['stratum.ban', { kind: 'login', subject: '203.0.113.7', duration: '30m' }, 'subject'],
    ['stratum.ban', { kind: 'ip', subject: '203.0.113.7', duration: '31d' }, 'duration'],
    ['stratum.ban', { kind: 'ip', subject: '203.0.113.7', duration: '0s' }, 'duration'],
    ['stratum.unban', { key: '203.0.113.7' }, 'key'],
    ['stratum.kick', { sessionId: 'abc' }, 'sessionId'],
    ['peer.add', { enode: 'enode://zz@1.2.3.4:30303' }, 'enode'],
    ['peer.limit', { limit: '-1' }, 'limit'],
    ['peer.limit', { limit: '1.5' }, 'limit'],
    ['ip.block', { ip: '999.1.1.1' }, 'ip'],
    ['ip.block', { ip: 'example.com' }, 'ip'],
    ['log.level', { level: 'LOUD', logger: '' }, 'level'],
    ['log.level', { level: 'INFO', logger: 'not a logger' }, 'logger'],
  ])('%s %j is refused here, on %s', (id, values, field) => {
    const prepared = NODE_ACTIONS[id].prepare(values)
    expect(prepared.params).toBeNull()
    expect(prepared.errors[field]).toEqual(expect.any(String))
  })

  it('a ban length is 1 s to 30 days, in s, m, h or d', () => {
    expect(parseBanDuration('90s')).toBe(90)
    expect(parseBanDuration('12h')).toBe(43200)
    expect(parseBanDuration('30d')).toBe(2592000)
    for (const bad of ['', '30', '1w', '31d', '0m', '-5m', '1.5h']) expect(parseBanDuration(bad), bad).toBeNull()
  })
})

describe('four outcomes, and never a second request', () => {
  it('done: the node answered true', async () => {
    const node = fakeNode({ overrides: { miner_stop: true } })
    expect(await runAction(CHAIN_ID, 'miner.stop')).toMatchObject({ status: OUTCOME.DONE })
    expect(node.sent('miner_stop')).toHaveLength(1)
  })

  it('done: a method that answers null when it has done its work', async () => {
    fakeNode({ overrides: { admin_changeLogLevel: null } })
    expect(await runAction(CHAIN_ID, 'log.level', { level: 'DEBUG', logger: '' })).toMatchObject({ status: OUTCOME.DONE })
  })

  it('refused: the node answered false (as it does for a peer it will not take)', async () => {
    const node = fakeNode({ overrides: { admin_addPeer: false } })
    const result = await runAction(CHAIN_ID, 'peer.add', { enode: ENODE })
    expect(result.status).toBe(OUTCOME.REFUSED)
    expect(result.message).toMatch(/answered false/)
    expect(result.message).not.toMatch(/Nothing changed/)
    expect(node.sent('admin_addPeer')).toHaveLength(1)
  })

  it('refused: the node’s own error, in its words', async () => {
    fakeNode({ overrides: { admin_stratumDrain: { error: { code: -32052, message: 'stratum is disabled', data: { reason: 'disabled' } } } } })
    const result = await runAction(CHAIN_ID, 'stratum.drain')
    expect(result).toMatchObject({ status: OUTCOME.REFUSED, code: -32052 })
    expect(result.message).toMatch(/stratum is disabled/)
  })

  it('refused: "false" from stop-dialling says what the node had already done', async () => {
    fakeNode({ overrides: { admin_removePeer: false } })
    const result = await runAction(CHAIN_ID, 'peer.remove', { enode: ENODE })
    expect(result.status).toBe(OUTCOME.REFUSED)
    expect(result.message).toMatch(/stops dialling the peer either way/)
    expect(result.message).not.toMatch(/Nothing changed/)
  })

  it('unknown: the node’s catch-all internal error does not say whether the change was made', async () => {
    const node = fakeNode({ overrides: { admin_maxPeers: { error: { code: -32603, message: 'Internal JSON-RPC error' } } } })
    const result = await runAction(CHAIN_ID, 'peer.limit', { limit: '40' })
    expect(result).toMatchObject({ status: OUTCOME.UNKNOWN, code: -32603 })
    expect(result.message).toMatch(/may or may not have been made/)
    expect(node.sent('admin_maxPeers')).toHaveLength(1)
  })

  it('refused: the listener does not serve the namespace', async () => {
    fakeNode({ namespaces: ['eth', 'net', 'web3'] })
    const result = await runAction(CHAIN_ID, 'miner.stop')
    expect(result.status).toBe(OUTCOME.REFUSED)
    expect(result.message).toMatch(/"miner" methods are not enabled/)
  })

  it('not sent: a field is wrong, and nothing leaves the page', async () => {
    const node = fakeNode()
    const result = await runAction(CHAIN_ID, 'miner.coinbase', { address: '0xnope' })
    expect(result).toMatchObject({ status: OUTCOME.NOT_SENT, errors: { address: expect.any(String) } })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })

  it('not sent: the node is on another network', async () => {
    const node = fakeNode({ chainId: '0x3d' })
    const result = await runAction(CHAIN_ID, 'miner.stop')
    expect(result.status).toBe(OUTCOME.NOT_SENT)
    expect(result.message).toMatch(/another network.*Nothing was sent/)
    expect(node.sent('miner_stop')).toHaveLength(0)
  })

  it('not sent: the console is read-only on this device', async () => {
    const node = fakeNode()
    setConsoleReadOnly(true)
    expect(isConsoleReadOnly()).toBe(true)
    expect(await runAction(CHAIN_ID, 'miner.stop')).toMatchObject({ status: OUTCOME.NOT_SENT })
    expect(node.fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['the connection dropped', new TypeError('Failed to fetch')],
    ['the node answered a server error', { httpStatus: 503 }],
  ])('unknown: it was sent and %s — and it is not sent again', async (_, failure) => {
    const node = fakeNode({ overrides: { miner_setEtherbase: failure } })
    const result = await runAction(CHAIN_ID, 'miner.coinbase', { address: ADDRESS })
    expect(result.status).toBe(OUTCOME.UNKNOWN)
    expect(result.message).toMatch(/may have taken effect/)
    expect(result.message).toMatch(/do not repeat/i)
    expect(node.sent('miner_setEtherbase')).toHaveLength(1)
  })

  it('unknown: it was sent and no answer came before the deadline', async () => {
    const node = fakeNode({ overrides: { eth_mining: true } })
    const { nodeCall } = await import('../../lib/node/nodeClient')
    await nodeCall(CHAIN_ID, 'eth_mining') // the chain check, on real timers
    vi.useFakeTimers()
    node.fetchMock.mockImplementation(() => new Promise(() => {}))
    const pending = runAction(CHAIN_ID, 'miner.stop')
    await vi.advanceTimersByTimeAsync(20001)
    expect(await pending).toMatchObject({ status: OUTCOME.UNKNOWN })
    expect(node.fetchMock.mock.calls.filter(([, init]) => init?.body?.includes('miner_stop'))).toHaveLength(1)
  })
})

describe('the session list', () => {
  it('records what was sent and what it came to, newest first, and nothing for a typing error', async () => {
    fakeNode({ overrides: { miner_stop: true, admin_addPeer: false } })
    await runAction(CHAIN_ID, 'miner.stop')
    await runAction(CHAIN_ID, 'peer.add', { enode: 'nope' })
    await runAction(CHAIN_ID, 'peer.add', { enode: ENODE })
    expect(actionLog().map((entry) => [entry.id, entry.status])).toEqual([
      ['peer.add', OUTCOME.REFUSED],
      ['miner.stop', OUTCOME.DONE],
    ])
    expect(actionLog()[0].summary).toContain(ENODE)
  })
})

describe('the read-only setting', () => {
  it('is a device setting and is not in the backup', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/lib/backup/syncedObjects.js'), 'utf8')
    expect(source.length).toBeGreaterThan(1000)
    expect(source).not.toContain(NODE_CONSOLE_PREF_KEY)
  })
})

describe('a browser may deliver one request more than once', () => {
  it('every change is one that is the same sent twice', async () => {
    const { NODE_ACTIONS } = await import('../../lib/node/actions')
    const notRepeatable = Object.entries(NODE_ACTIONS).filter(([, action]) => action.repeatable !== true).map(([id]) => id)
    expect(notRepeatable).toEqual([])
  })
})
