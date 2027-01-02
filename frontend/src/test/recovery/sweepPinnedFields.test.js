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
import { quoteAllAssets, sweepAllAssets, sweepNativeToSmartAccount } from '../../lib/recovery/legacyKeys'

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
 *
 * `says` is what it answers NOW, and a test changes it between the quote and the sweep: a price
 * multiplier, called once per fee read, and the gas estimate for sending coin.
 */
function makeNode({ chainId, legacy = false, gasFor = () => TOKEN_GAS, feeAnswers = true, rejects = null }) {
  const sent = []
  const fills = []
  const hashes = new Set()
  const says = { priceTimes: () => 1n, coinGas: 21_000n }
  let times = 1n
  const refuse = (method) => {
    throw Object.assign(new Error(`the method ${method} does not exist`), { code: -32601 })
  }
  const request = async ({ method, params }) => {
    switch (method) {
      case 'eth_chainId': return hex(chainId)
      case 'eth_blockNumber': return '0x64'
      case 'eth_getBalance': return hex(BALANCE)
      case 'eth_getTransactionCount': return '0x7'
      case 'eth_gasPrice': return feeAnswers ? hex(PRICE * (legacy ? times : 1n)) : refuse(method)
      case 'eth_maxPriorityFeePerGas': return legacy ? refuse(method) : hex(TIP)
      case 'eth_getBlockByNumber':
        if (!feeAnswers) return refuse(method)
        times = says.priceTimes()
        return { number: '0x64', timestamp: '0x1', transactions: [], ...(legacy ? {} : { baseFeePerGas: hex((PRICE * times - TIP) / 2n) }) }
      case 'eth_call': return encodeAbiParameters([{ type: 'uint256' }], [500n])
      case 'eth_estimateGas': {
        const { to, data } = params[0]
        return hex(data ? gasFor(to.toLowerCase()) : says.coinGas)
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
  return { client, sent, fills, says }
}

const args = (node, chainId) => ({ kind: 'privateKey', secret: PK, to: TO, chainId, client: node.client })
/** Quote, as the panel does, let the node change its mind, then sweep with that quote. */
const sweep = async (node, chainId, { change = () => {}, ...extra } = {}) => {
  const request = { ...args(node, chainId), ...extra }
  const quoted = await quoteAllAssets(request)
  change(node.says)
  return sweepAllAssets({ ...request, quoted })
}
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
    const outcomes = await sweep(node, chainId)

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
    const outcomes = await sweep(node, chainId)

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
    const outcomes = await sweep(node, 1)

    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(outcomes[0].error).toMatch(/far more gas than a token transfer needs, so nothing has been sent for this asset/)
    expect(outcomes[0].detail.gasLimit).toBeUndefined()
    expect(node.sent.map((t) => [t.to, t.nonce])).toEqual([[BBB, 7], [TO, 8]])
  })

  it('signs an estimate exactly at the ceiling', async () => {
    const node = makeNode({ chainId: 1, gasFor: () => 500_000n })
    await sweep(node, 1)
    expect(node.sent.map((t) => t.gas)).toEqual([500_000n, 500_000n, 25_200n])
  })

  // Arbitrum's estimate includes the cost of posting to Ethereum, so its ceiling is higher.
  it('allows a larger estimate on Arbitrum, and still has a ceiling there', async () => {
    const node = makeNode({ chainId: 42161, gasFor: (to) => (to === AAA ? 5_000_001n : 2_000_000n) })
    const outcomes = await sweep(node, 42161)
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(node.sent[0]).toMatchObject({ to: BBB, gas: 2_000_000n })
  })

  it('takes the chain from the connection when the caller names none', async () => {
    const node = makeNode({ chainId: 42161, gasFor: () => 2_000_000n })
    const outcomes = await sweep(node, 42161, { chainId: undefined })
    expect(outcomes.filter((o) => /far more gas/.test(o.error ?? ''))).toEqual([])
  })
})

describe('a token leg the node will not accept', () => {
  it('reports the gas limit it was signed with', async () => {
    const node = makeNode({ chainId: 1, rejects: AAA })
    const outcomes = await sweep(node, 1)
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(outcomes[0].detail.gasLimit).toBe(String(TOKEN_GAS))
  })
})

/*
 * The bound: what the member was shown before confirming limits what is signed after.
 *
 * Prices here are PRICE times a whole number, so a rise is 2x or more and the limit is 1.5x.
 */
describe.each(CHAINS)('the fee the member was shown, on %s', (_name, chainId, legacy) => {
  it('signs nothing when the price is above the limit, and names both amounts', async () => {
    const node = makeNode({ chainId, legacy })
    const outcomes = await sweep(node, chainId, { change: (says) => { says.priceTimes = () => 1000n } })

    expect(node.sent).toEqual([])
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:failed', 'COIN:failed'])
    // 60,000 gas at 2,000 gwei now, against 60,000 gas at 2 gwei and half as much again.
    expect(outcomes[0].error).toBe(
      'The network fee for this asset rose to 0.12 COIN. The limit when you checked was 0.00018 COIN, so nothing has been sent for it. Check balances again to see the new fee.',
    )
    // 25,200 gas for the coin.
    expect(outcomes[2].error).toMatch(/rose to 0\.0504 COIN\. The limit when you checked was 0\.0000756 COIN/)
  })

  it('fails only the leg that read an absurd price; the legs behind it are signed at the shown price', async () => {
    const node = makeNode({ chainId, legacy })
    let reads = 0
    const outcomes = await sweep(node, chainId, { change: (says) => { says.priceTimes = () => (reads++ === 0 ? 1000n : 1n) } })

    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(node.sent).toMatchObject([
      { to: BBB, nonce: 7, ...feesOn(legacy) },
      { to: TO, nonce: 8, ...feesOn(legacy) },
    ])
  })
})

describe('the limit itself', () => {
  const quoteAt = async (node, change) => {
    const quoted = await quoteAllAssets(args(node, 1))
    change?.(quoted)
    return sweepAllAssets({ ...args(node, 1), quoted })
  }

  it('is half as much again as each leg’s estimate, and the total shown adds them up', async () => {
    const quoted = await quoteAllAssets(args(makeNode({ chainId: 1 }), 1))
    const estimate = [TOKEN_GAS * PRICE, TOKEN_GAS * PRICE, 25_200n * PRICE]
    expect(quoted.holdings.map((h) => h.fee)).toEqual(estimate)
    expect(quoted.networkFee).toBe(estimate[0] + estimate[1] + estimate[2])
    expect(quoted.networkFeeLimit).toBe((quoted.networkFee * 3n) / 2n)
  })

  it('bounds the total of what was signed, whichever of gas and price rose', async () => {
    // Gas up by exactly half, price unchanged: the last amount that is allowed.
    let tokenGas = TOKEN_GAS
    const node = makeNode({ chainId: 1, gasFor: () => tokenGas })
    const quoted = await quoteAllAssets(args(node, 1))
    tokenGas = (TOKEN_GAS * 3n) / 2n
    node.says.coinGas = 31_500n
    const outcomes = await sweepAllAssets({ ...args(node, 1), quoted })

    expect(statuses(outcomes)).toEqual(['AAA:sent', 'BBB:sent', 'COIN:sent'])
    const signed = node.sent.reduce((sum, t) => sum + t.gas * t.maxFeePerGas, 0n)
    expect(signed).toBe(quoted.networkFeeLimit)
  })

  it('refuses one wei above it', async () => {
    const node = makeNode({ chainId: 1 })
    const outcomes = await quoteAt(node, (q) => { q.holdings[0].feeLimit = TOKEN_GAS * PRICE - 1n })
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(node.sent.map((t) => t.to)).toEqual([BBB, TO])
  })

  it('does not send an asset that had no fee on the screen', async () => {
    const node = makeNode({ chainId: 1 })
    const outcomes = await quoteAt(node, (q) => { q.holdings.shift() })
    expect(statuses(outcomes)).toEqual(['AAA:failed', 'BBB:sent', 'COIN:sent'])
    expect(outcomes[0].error).toMatch(/No network fee was shown for this asset, so nothing has been sent/)
  })

  it.each([
    ['no quote', { quoted: undefined }],
    ['the quote of another account', (quoted) => ({ quoted: { ...quoted, from: '0x' + 'e'.repeat(40) } })],
    ['another destination', { to: '0x' + 'e'.repeat(40) }],
    ['another network', { chainId: 137 }],
  ])('signs nothing with %s', async (_what, change) => {
    const node = makeNode({ chainId: 1 })
    const quoted = await quoteAllAssets(args(node, 1))
    await expect(sweepAllAssets({ ...args(node, 1), quoted, ...(typeof change === 'function' ? change(quoted) : change) })).rejects.toThrow(/Nothing has been sent/)
    expect(node.sent).toEqual([])
  })
})

describe('the gas estimate for sending coin', () => {
  it('fails the coin, rather than leaving some behind, when it rises after the quote', async () => {
    const node = makeNode({ chainId: 1 })
    const outcomes = await sweep(node, 1, { change: (says) => { says.coinGas = 90_000n } })
    expect(statuses(outcomes)).toEqual(['AAA:sent', 'BBB:sent', 'COIN:failed'])
    expect(node.sent.map((t) => t.to)).toEqual([AAA, BBB])
  })

  it('fails the coin above the ceiling even when that is what was quoted', async () => {
    const node = makeNode({ chainId: 1 })
    node.says.coinGas = 100_001n
    const outcomes = await sweep(node, 1)
    expect(statuses(outcomes)).toEqual(['AAA:sent', 'BBB:sent', 'COIN:failed'])
    expect(outcomes[2].error).toMatch(/far more gas than sending coin needs, so nothing has been sent for this asset/)
    expect(node.sent.map((t) => t.to)).toEqual([AAA, BBB])
  })

  it('fails the coin, not "skipped", when an inflated price would eat the whole balance', async () => {
    const node = makeNode({ chainId: 1 })
    const outcomes = await sweep(node, 1, { change: (says) => { says.priceTimes = () => 10n ** 9n } })
    expect(statuses(outcomes)[2]).toBe('COIN:failed')
  })

  it.each([[1, 100_000n], [42161, 1_000_000n]])('signs an estimate exactly at the ceiling on chain %i', async (chainId, gas) => {
    const node = makeNode({ chainId })
    node.says.coinGas = gas
    await sweep(node, chainId)
    expect(node.sent[2]).toMatchObject({ to: TO, gas: (gas * 12n) / 10n })
  })
})
