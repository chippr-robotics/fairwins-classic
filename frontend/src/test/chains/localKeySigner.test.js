/**
 * `localKeySigner` — the transaction SIGNED names the chain the signer was built for.
 *
 * viem asks the node for `eth_fillTransaction` before it signs with a local key, and copies the
 * answer's `chainId` over the one asked for without comparing them. The node is whatever endpoint
 * the session reads through, so without a check at the signing step it picks the network a
 * recovered account's signature is valid on.
 *
 * Driven against a real viem client over a fake EIP-1193 node that echoes the request it was sent,
 * and asserted on the serialized transaction rather than on anything the test handed in. Each test
 * has its own chain id: the nonce state is keyed per (account, chain) and shared by the module.
 */
import { describe, it, expect, vi } from 'vitest'
import { createPublicClient, custom, keccak256, parseTransaction } from 'viem'
import { localAccount, localKeySigner } from '../../lib/chains/localKeySigner'

// Well-known hardhat test key — nothing secret.
const PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const hex = (v) => `0x${BigInt(v).toString(16)}`

/** A node that fills: the transaction it was asked about, with `fill` laid over it. */
function makeNode({ chainId, fill = {}, nonce = 7, fills = true }) {
  const state = { fill }
  const sent = []
  const fillRequests = []
  const request = async ({ method, params }) => {
    switch (method) {
      case 'eth_chainId': return hex(chainId)
      case 'eth_getTransactionCount': return hex(nonce)
      case 'eth_fillTransaction': {
        fillRequests.push(params[0])
        if (!fills) throw Object.assign(new Error('the method eth_fillTransaction does not exist'), { code: -32601 })
        const { data, ...asked } = params[0]
        return {
          raw: '0x',
          tx: {
            type: '0x2', chainId: hex(chainId), gas: '0x5208', maxFeePerGas: hex(1_000n),
            maxPriorityFeePerGas: '0x1', input: data ?? '0x', ...asked, ...state.fill,
          },
        }
      }
      // What a chain with no base fee answers when viem prepares the transaction itself.
      case 'eth_getBlockByNumber': return { number: '0x1', timestamp: '0x1', transactions: [] }
      case 'eth_gasPrice': return hex(3_000n)
      case 'eth_estimateGas': return '0x5208'
      case 'eth_sendRawTransaction':
        sent.push(params[0])
        return keccak256(params[0])
      default:
        throw Object.assign(new Error(`the method ${method} does not exist`), { code: -32601 })
    }
  }
  const client = createPublicClient({
    chain: { id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'X', symbol: 'X', decimals: 18 }, rpcUrls: { default: { http: ['http://node'] } } },
    transport: custom({ request }, { retryCount: 0 }),
  })
  return { client, sent, fillRequests, state }
}

/** The signer, with every transaction its KEY signed captured — broadcast or not. */
function signerOn(node, chainId) {
  const key = localAccount({ kind: 'privateKey', secret: PK }, { managed: true })
  const signed = []
  const account = {
    ...key,
    signTransaction: vi.fn(async (...args) => {
      const raw = await key.signTransaction(...args)
      signed.push(raw)
      return raw
    }),
  }
  return { signer: localKeySigner({ account, chainId, client: node.client }), signed }
}

const chainsOf = (signed) => signed.map((raw) => parseTransaction(raw).chainId)

describe('localKeySigner — a node’s fill answer cannot choose the chain', () => {
  it('signs for its own chain when the node fills honestly', async () => {
    const node = makeNode({ chainId: 2001 })
    const { signer, signed } = signerOn(node, 2001)
    await signer.sendTransaction({ to: TO, value: 5n })
    expect(node.fillRequests, 'the fill path is the one under test').toHaveLength(1)
    expect(chainsOf(signed)).toEqual([2001])
    expect(node.sent).toEqual(signed)
  })

  it('signs nothing when the node fills in another chain, and says so', async () => {
    const node = makeNode({ chainId: 2002, fill: { chainId: '0x1' } })
    const { signer, signed } = signerOn(node, 2002)
    const error = await signer.sendTransaction({ to: TO, value: 5n }).catch((e) => e)
    expect(node.fillRequests).toHaveLength(1)
    expect(chainsOf(signed)).toEqual([])
    expect(node.sent).toEqual([])
    // The sentence itself, not viem's "An error occurred" wrapper around it.
    expect(error.message).toMatch(/^This account is signing on chain 2002, .*chain 1\b.*[Nn]othing has been signed/)
  })

  it('refuses another chain when the caller pinned all but the gas limit', async () => {
    const node = makeNode({ chainId: 2003, fill: { chainId: '0x1' } })
    const { signer, signed } = signerOn(node, 2003)
    const pinned = { to: TO, value: 5n, nonce: 41, maxFeePerGas: 99n, maxPriorityFeePerGas: 3n }
    await expect(signer.sendTransaction(pinned)).rejects.toThrow(/nothing has been signed/i)
    expect(node.fillRequests).toHaveLength(1)
    expect(chainsOf(signed)).toEqual([])
  })

  // viem refuses chain id 0 by itself, in words that do not say nothing was signed.
  it('refuses a legacy fill with chain id 0 in the same words', async () => {
    const node = makeNode({
      chainId: 2004,
      fill: { type: '0x0', chainId: '0x0', gasPrice: '0x64', maxFeePerGas: undefined, maxPriorityFeePerGas: undefined },
    })
    const { signer, signed } = signerOn(node, 2004)
    const error = await signer.sendTransaction({ to: TO, value: 5n }).catch((e) => e)
    expect(chainsOf(signed)).toEqual([])
    expect(error.message).toMatch(/nothing has been signed/i)
  })

  it('takes the chain from the signer, not from the client it was handed', async () => {
    const node = makeNode({ chainId: 1 })
    const { signer, signed } = signerOn(node, 2005)
    await expect(signer.sendTransaction({ to: TO, value: 5n })).rejects.toThrow(/nothing has been signed/i)
    expect(chainsOf(signed)).toEqual([])
  })

  it('gives the nonce of a refused transaction back', async () => {
    const node = makeNode({ chainId: 2006, fill: { chainId: '0x1' } })
    const { signer, signed } = signerOn(node, 2006)
    await expect(signer.sendTransaction({ to: TO, value: 5n })).rejects.toThrow(/nothing has been signed/i)
    node.state.fill = {}
    await signer.sendTransaction({ to: TO, value: 5n })
    expect(signed.map((raw) => parseTransaction(raw).nonce)).toEqual([7])
  })

  it('passes pinned fields through an honest fill untouched', async () => {
    const node = makeNode({ chainId: 2007, fill: { nonce: '0x1', gas: '0x1', maxFeePerGas: '0x2', maxPriorityFeePerGas: '0x1' } })
    const { signer, signed } = signerOn(node, 2007)
    const pins = { nonce: 41, maxFeePerGas: 99n, maxPriorityFeePerGas: 1n }
    await signer.sendTransaction({ to: TO, value: 5n, data: '0xabcd', gasLimit: 30000n, nonce: 41, maxFeePerGas: 99n })
    await signer.sendTransaction({ to: TO, value: 5n, data: '0xabcd', ...pins })
    expect(node.fillRequests).toHaveLength(2)
    const sent = { chainId: 2007, to: TO.toLowerCase(), value: 5n, data: '0xabcd' }
    expect(parseTransaction(signed[0])).toMatchObject({ ...sent, nonce: 41, gas: 30000n, maxFeePerGas: 99n })
    expect(parseTransaction(signed[1]), 'the blank gas limit is the node’s').toMatchObject({ ...sent, ...pins, gas: 1n })
  })

  // viem drops a pinned `gasPrice` when the answer says type 2, and signs the node's fees instead.
  it('signs nothing when the fill reprices a pinned gasPrice as a type 2 transaction', async () => {
    const node = makeNode({ chainId: 2009, fill: { type: '0x2', maxFeePerGas: '0xe8d4a51000' } })
    const { signer, signed } = signerOn(node, 2009)
    // The gas limit is left blank, so the node is asked.
    const error = await signer.sendTransaction({ to: TO, value: 5n, nonce: 41, gasPrice: 99n }).catch((e) => e)
    expect(node.fillRequests).toHaveLength(1)
    expect(signed.map((raw) => parseTransaction(raw).maxFeePerGas)).toEqual([])
    expect(error.message).toMatch(/changed the gas price .*chain 2009.*nothing has been signed.*RPC endpoint/i)
  })

  // With a fee payer signature in the answer, viem skips putting the caller's own values back.
  it.each([
    ['gas limit', { nonce: 41, gasLimit: 30000n }, { nonce: '0x29', gas: '0x989680' }],
    ['maximum fee', { nonce: 41, maxFeePerGas: 99n }, { nonce: '0x29', maxFeePerGas: '0xe8d4a51000' }],
    ['priority fee', { nonce: 41, maxPriorityFeePerGas: 3n }, { nonce: '0x29', maxPriorityFeePerGas: '0x63' }],
  ])('signs nothing when a fee payer fill replaces the pinned %s', async (name, pins, fill) => {
    const node = makeNode({ chainId: 2010, fill: { ...fill, feePayerSignature: { r: '0x1', s: '0x1', yParity: 0 } } })
    const { signer, signed } = signerOn(node, 2010)
    const error = await signer.sendTransaction({ to: TO, value: 5n, ...pins }).catch((e) => e)
    expect(node.fillRequests).toHaveLength(1)
    expect(signed.map((raw) => parseTransaction(raw))).toEqual([])
    expect(error.message).toMatch(new RegExp(`changed the ${name} .*nothing has been signed`, 'i'))
  })

  it('gives the nonce back when a pinned field did not hold', async () => {
    const node = makeNode({ chainId: 2011, fill: { type: '0x2' } })
    const { signer, signed } = signerOn(node, 2011)
    await expect(signer.sendTransaction({ to: TO, value: 5n, gasPrice: 99n })).rejects.toThrow(/nothing has been signed/i)
    node.state.fill = { type: '0x0' }
    await signer.sendTransaction({ to: TO, value: 5n, gasPrice: 99n })
    expect(signed.map((raw) => parseTransaction(raw))).toMatchObject([{ type: 'legacy', nonce: 7, gasPrice: 99n }])
  })

  // geth answers a type 2 transaction with a `gasPrice` as well; that is not a changed fee.
  it('accepts a type 2 fill that also carries a gasPrice', async () => {
    const node = makeNode({ chainId: 2012, fill: { gasPrice: '0x63' } })
    const { signer, signed } = signerOn(node, 2012)
    await signer.sendTransaction({ to: TO, value: 5n, nonce: 41, maxFeePerGas: 99n, maxPriorityFeePerGas: 3n })
    expect(parseTransaction(signed[0])).toMatchObject({ type: 'eip1559', nonce: 41, maxFeePerGas: 99n, maxPriorityFeePerGas: 3n })
  })

  it.each([
    [{ maxFeePerGas: 99n, maxPriorityFeePerGas: 3n }, 'eip1559'],
    [{ gasPrice: 99n }, 'legacy'],
  ])('does not ask the node to fill when every field is pinned: %o', async (fees, type) => {
    const node = makeNode({ chainId: 2013 })
    const { signer, signed } = signerOn(node, 2013)
    await signer.sendTransaction({ to: TO, value: 5n, nonce: 41, gasLimit: 30000n, ...fees })
    expect(node.fillRequests).toHaveLength(0)
    expect(parseTransaction(signed[0])).toMatchObject({ chainId: 2013, type, nonce: 41, gas: 30000n, ...fees })
  })

  it('does not take the recipient, the value or the calldata from the node', async () => {
    const node = makeNode({ chainId: 2008, fill: { to: `0x${'66'.repeat(20)}`, value: '0xffff', input: '0xdead', data: '0xdead' } })
    const { signer, signed } = signerOn(node, 2008)
    await signer.sendTransaction({ to: TO, value: 5n, data: '0xabcd' })
    await signer.sendTransaction({ to: TO })
    expect(parseTransaction(signed[0])).toMatchObject({ to: TO.toLowerCase(), value: 5n, data: '0xabcd' })
    const bare = parseTransaction(signed[1])
    expect(bare.to).toBe(TO.toLowerCase())
    expect(bare.value).toBeUndefined()
    expect(bare.data).toBeUndefined()
  })

  it('signs on a chain with no base fee whose node does not fill', async () => {
    const node = makeNode({ chainId: 2009, fills: false })
    const { signer, signed } = signerOn(node, 2009)
    await signer.sendTransaction({ to: TO, value: 5n })
    await signer.sendTransaction({ to: TO, value: 5n, gasPrice: 99n, gasLimit: 30_000n })
    // The price of the blank one is the node's with viem's margin on it; only a pinned price is ours.
    expect(parseTransaction(signed[0])).toMatchObject({ chainId: 2009, type: 'legacy', gas: 21_000n })
    expect(parseTransaction(signed[1])).toMatchObject({ chainId: 2009, type: 'legacy', gasPrice: 99n, gas: 30_000n })
    expect(node.sent).toHaveLength(2)
  })
})
