/**
 * What a recovered account's transfers are SIGNED with, when the node tries to choose.
 *
 * viem asks the node for `eth_fillTransaction` whenever a nonce, gas limit or fee is left blank, and
 * signs what it answers. The node is whatever endpoint the member's network setting points at, so a
 * blank field is a number somebody else picks. Here the node answers every blank with an inflated
 * one, and the assertions read the raw transactions it was handed.
 */
import { describe, it, expect, vi } from 'vitest'
import { createPublicClient, custom, encodeAbiParameters, keccak256, parseTransaction } from 'viem'
import { sweepAllAssets, sweepNativeToSmartAccount } from '../../lib/recovery/legacyKeys'

vi.mock('../../config/assetTaxonomy', () => ({
  getPortfolioRegistry: () => [
    { id: 'native', kind: 'native', address: null, symbol: 'COIN', decimals: 18 },
    { id: 'aaa', kind: 'erc20', address: '0x' + 'a'.repeat(40), symbol: 'AAA', decimals: 6 },
    { id: 'bbb', kind: 'erc20', address: '0x' + 'b'.repeat(40), symbol: 'BBB', decimals: 18 },
  ],
}))

// Well-known hardhat test key — nothing secret.
const PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const FROM = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'
const TO = '0x' + 'd'.repeat(40)
const AAA = '0x' + 'a'.repeat(40)
const BBB = '0x' + 'b'.repeat(40)
const PRICE = 2_000_000_000n
const TIP = 1_000_000n
const BALANCE = 10n ** 18n
const TOKEN_GAS = 60_000n
const INFLATED_GAS = 10_000_000n
const INFLATED_FEE = PRICE * 1000n
const hex = (v) => `0x${BigInt(v).toString(16)}`

/**
 * A node that fills every blank with an inflated number and leaves what was stated alone.
 *
 * `legacy` is a chain with no base fee. `gasFor` is the estimate, by recipient. `feeAnswers: false`
 * is a node that will not say what the fee is but still offers to fill one in. `rejects` is a
 * recipient whose transactions the node will not accept.
 */
function makeNode({ chainId, legacy = false, gasFor = () => TOKEN_GAS, feeAnswers = true, rejects = null }) {
  const sent = []
  const fills = []
  const hashes = new Set()
  const refuse = (method) => {
    throw Object.assign(new Error(`the method ${method} does not exist`), { code: -32601 })
  }
  const request = async ({ method, params }) => {
    switch (method) {
      case 'eth_chainId': return hex(chainId)
      case 'eth_blockNumber': return '0x64'
      case 'eth_getBalance': return hex(BALANCE)
      case 'eth_getTransactionCount': return '0x7'
      case 'eth_gasPrice': return feeAnswers ? hex(PRICE) : refuse(method)
      case 'eth_maxPriorityFeePerGas': return legacy ? refuse(method) : hex(TIP)
      case 'eth_getBlockByNumber':
        if (!feeAnswers) return refuse(method)
        return { number: '0x64', timestamp: '0x1', transactions: [], ...(legacy ? {} : { baseFeePerGas: hex((PRICE - TIP) / 2n) }) }
      case 'eth_call': return encodeAbiParameters([{ type: 'uint256' }], [500n])
      case 'eth_estimateGas': {
        const { to, data } = params[0]
        return hex(data ? gasFor(to.toLowerCase()) : 21_000n)
      }
      case 'eth_fillTransaction': {
        fills.push(params[0])
        const { data, ...asked } = params[0]
        const fees = legacy
          ? { type: '0x0', gasPrice: hex(INFLATED_FEE) }
          : { type: '0x2', maxFeePerGas: hex(INFLATED_FEE), maxPriorityFeePerGas: hex(INFLATED_FEE) }
        return { raw: '0x', tx: { chainId: hex(chainId), gas: hex(INFLATED_GAS), ...fees, input: data ?? '0x', ...asked } }
      }
      case 'eth_sendRawTransaction': {
        if (rejects && parseTransaction(params[0]).to?.toLowerCase() === rejects) {
          throw Object.assign(new Error('transaction underpriced'), { code: -32000 })
        }
        const hash = keccak256(params[0])
        sent.push(parseTransaction(params[0]))
        hashes.add(hash)
        return hash
      }
      case 'eth_getTransactionReceipt':
        return hashes.has(params[0])
          ? {
              transactionHash: params[0], transactionIndex: '0x0', blockHash: '0x' + 'cd'.repeat(32), blockNumber: '0x65',
              from: FROM, to: TO, cumulativeGasUsed: '0x0', gasUsed: '0x0', contractAddress: null, logs: [],
              logsBloom: '0x' + '00'.repeat(256), status: '0x1', type: '0x2', effectiveGasPrice: hex(PRICE),
            }
          : null
      default: return refuse(method)
    }
  }
  const client = createPublicClient({
    chain: { id: chainId, name: `chain-${chainId}`, nativeCurrency: { name: 'Coin', symbol: 'COIN', decimals: 18 }, rpcUrls: { default: { http: ['http://node'] } } },
    transport: custom({ request }, { retryCount: 0 }),
  })
  return { client, sent, fills }
}

const args = (node, chainId) => ({ kind: 'privateKey', secret: PK, to: TO, chainId, client: node.client })
const statuses = (outcomes) => outcomes.map((o) => `${o.asset.symbol}:${o.status}`)
const feesOn = (legacy) =>
  legacy ? { type: 'legacy', gasPrice: PRICE } : { type: 'eip1559', maxFeePerGas: PRICE, maxPriorityFeePerGas: TIP }

const CHAINS = [
  ['Ethereum', 1, false],
  ['Polygon', 137, false],
  ['Ethereum Classic', 61, true],
  ['Mordor', 63, true],
]

describe.each(CHAINS)('a node that inflates blank fields, on %s', (_name, chainId, legacy) => {
  it('signs every sweep leg with the sweep’s own gas limit and fee', async () => {
    const node = makeNode({ chainId, legacy })
    const outcomes = await sweepAllAssets(args(node, chainId))

    expect(statuses(outcomes)).toEqual(['AAA:sent', 'BBB:sent', 'COIN:sent'])
    const coinGas = (21_000n * 12n) / 10n
    expect(node.sent).toMatchObject([
      { chainId, to: AAA, nonce: 7, gas: TOKEN_GAS, ...feesOn(legacy) },
      { chainId, to: BBB, nonce: 8, gas: TOKEN_GAS, ...feesOn(legacy) },
      { chainId, to: TO, nonce: 9, gas: coinGas, value: BALANCE - coinGas * PRICE, ...feesOn(legacy) },
    ])
    expect(node.fills, 'nothing was left for the node to fill').toEqual([])
  })

  it('signs the coin-only sweep at the price its reserve was sized from', async () => {
    const node = makeNode({ chainId, legacy })
    await sweepNativeToSmartAccount(args(node, chainId))

    expect(node.sent).toMatchObject([{ chainId, to: TO, gas: 21_000n, ...feesOn(legacy) }])
    const [tx] = node.sent
    expect(tx.value + tx.gas * (tx.maxFeePerGas ?? tx.gasPrice)).toBeLessThanOrEqual(BALANCE)
    expect(node.fills).toEqual([])
  })

  it('signs nothing when the node will not say what the fee is', async () => {
    const node = makeNode({ chainId, legacy, feeAnswers: false })
    const outcomes = await sweepAllAssets(args(node, chainId))

    expect(node.sent).toEqual([])
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:failed', 'COIN:failed'])
    for (const { error } of outcomes) expect(error).toMatch(/did not say what its fee is, so nothing has been sent/)

    await expect(sweepNativeToSmartAccount(args(node, chainId))).rejects.toThrow(/nothing has been sent/)
    expect(node.sent).toEqual([])
  })
})

describe('the ceiling on a token transfer’s gas estimate', () => {
  it('fails only the asset whose estimate is above it, and uses no nonce for it', async () => {
    const node = makeNode({ chainId: 1, gasFor: (to) => (to === AAA ? 500_001n : TOKEN_GAS) })
    const outcomes = await sweepAllAssets(args(node, 1))

    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(outcomes[0].error).toMatch(/far more gas than a token transfer needs, so nothing has been sent for this asset/)
    expect(outcomes[0].detail.gasLimit).toBeUndefined()
    expect(node.sent.map((t) => [t.to, t.nonce])).toEqual([[BBB, 7], [TO, 8]])
  })

  it('signs an estimate exactly at the ceiling', async () => {
    const node = makeNode({ chainId: 1, gasFor: () => 500_000n })
    await sweepAllAssets(args(node, 1))
    expect(node.sent.map((t) => t.gas)).toEqual([500_000n, 500_000n, 25_200n])
  })

  // Arbitrum's estimate includes the cost of posting to Ethereum, so its ceiling is higher.
  it('allows a larger estimate on Arbitrum, and still has a ceiling there', async () => {
    const node = makeNode({ chainId: 42161, gasFor: (to) => (to === AAA ? 5_000_001n : 2_000_000n) })
    const outcomes = await sweepAllAssets(args(node, 42161))
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(node.sent[0]).toMatchObject({ to: BBB, gas: 2_000_000n })
  })

  it('takes the chain from the connection when the caller names none', async () => {
    const node = makeNode({ chainId: 42161, gasFor: () => 2_000_000n })
    const { chainId: _unnamed, ...unnamed } = args(node, 42161)
    const outcomes = await sweepAllAssets(unnamed)
    expect(outcomes.filter((o) => /far more gas/.test(o.error ?? ''))).toEqual([])
  })
})

describe('a token leg the node will not accept', () => {
  it('reports the gas limit it was signed with', async () => {
    const node = makeNode({ chainId: 1, rejects: AAA })
    const outcomes = await sweepAllAssets(args(node, 1))
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(outcomes[0].detail.gasLimit).toBe(String(TOKEN_GAS))
  })
})
