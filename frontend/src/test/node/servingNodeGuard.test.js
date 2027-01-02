// Spec 129 (FR-019) — a registry package is not started in a page whose own origin answers
// operator methods.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SERVING_NODE_REFUSAL, servingNodeRefusal } from '../../lib/miniapps/servingNodeGuard'
import { getCurrentChainId } from '../../config/networks'
import { fakeNode, notServedByNode, servedByNode } from './fukuiiFixtures'

const CHAIN = getCurrentChainId()
const chainId = `0x${CHAIN.toString(16)}`

afterEach(() => vi.unstubAllGlobals())

describe('a copy of the app hosted somewhere that is not a node', () => {
  it('may start a package, and asks nothing', async () => {
    notServedByNode()
    const node = fakeNode({ chainId })
    expect(await servingNodeRefusal()).toBeNull()
    expect(node.fetchMock).not.toHaveBeenCalled()
  })
})

describe('a copy that a node serves', () => {
  it('may start a package where the listener serves nothing that changes the node', async () => {
    servedByNode(CHAIN)
    fakeNode({ chainId, namespaces: ['rpc', 'eth', 'net', 'web3', 'fukuii', 'pool', 'txpool'] })
    expect(await servingNodeRefusal()).toBeNull()
  })

  it.each([
    [['eth', 'net', 'web3', 'miner'], ['miner']],
    [['eth', 'net', 'web3', 'admin', 'miner'], ['miner', 'admin']],
    [['eth', 'personal'], ['personal']],
    [['eth', 'debug'], ['debug']],
    // Its tools include the managed-miner commands where the node allows them.
    [['eth', 'mcp'], ['mcp']],
    [['eth', 'testing'], ['testing']],
    // An allow list: a namespace nobody here has heard of keeps packages off.
    [['eth', 'net', 'somethingnew'], ['somethingnew']],
  ])('does not start one where the listener serves %j', async (namespaces, named) => {
    servedByNode(CHAIN)
    fakeNode({ chainId, namespaces })
    const refusal = await servingNodeRefusal()
    expect(refusal).toMatchObject({ code: SERVING_NODE_REFUSAL.OPERATOR, retryable: false })
    for (const name of named) expect(refusal.message).toContain(`"${name}"`)
    expect(refusal.message).toMatch(/Nothing from the package was run/)
  })

  it.each([
    ['the node does not answer', { rpc_modules: new TypeError('Failed to fetch') }, undefined],
    ['the node answers in a form the app does not know', { rpc_modules: ['eth'] }, undefined],
    ['the node is on another network', {}, '0x1'],
  ])('does not start one when %s: unread is not "none"', async (_, overrides, otherChain) => {
    servedByNode(CHAIN)
    fakeNode({ chainId: otherChain ?? chainId, overrides })
    expect(await servingNodeRefusal()).toMatchObject({ code: SERVING_NODE_REFUSAL.UNREAD, retryable: true })
  })
})
