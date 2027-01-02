/**
 * The stand-in for the node that serves the FairWins Classic edition (spec 128), for the no-chain
 * tier. The edition reads its chain from the origin that served it, so the "node" is whatever answers
 * `POST /` there: `classicEdition.js` wires this into `cy.intercept`.
 *
 * PURE (ethers only, no Cypress), so the same answers can be driven outside the runner.
 *
 * `eth_sendTransaction` is the member's wallet request. It is recorded in `sent`. By default it is
 * answered with a hash whose receipt succeeds; with `wallet: 'refuse'` it is refused as a wallet's
 * Cancel is (EIP-1193 4001). Nothing is signed and nothing costs anything.
 */
import { AbiCoder, Interface, keccak256, toUtf8Bytes } from 'ethers'

const coder = AbiCoder.defaultAbiCoder()
const selector = (signature) => keccak256(toUtf8Bytes(signature)).slice(0, 10)
const hex = (n) => `0x${BigInt(n).toString(16)}`
const word = (type, value) => coder.encode([type], [value])

const MULTICALL = new Interface([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[])',
])
const CREATE_OPEN_WAGER =
  'createOpenWager(address,address,address,uint128,uint64,uint64,uint8,bytes32,bool,bytes32,string)'

/** Classic USD, the edition's stablecoin, at the same address on both its networks (6 decimals). */
export const USC_ADDRESS = '0xDE093684c796204224BC081f937aa059D903c52a'
const HEAD = 30_000_000

const isUsc = (to) => String(to).toLowerCase() === USC_ADDRESS.toLowerCase()

// Every other token is answered as the 18-decimal wrapped coin.
const CALLS = {
  [selector('decimals()')]: (to) => word('uint8', isUsc(to) ? 6 : 18),
  [selector('symbol()')]: (to) => word('string', isUsc(to) ? 'USC' : 'WETC'),
  [selector('balanceOf(address)')]: (to) =>
    word('uint256', isUsc(to) ? 1_000_000n * 10n ** 6n : 5n * 10n ** 18n),
  [selector('allowance(address,address)')]: () => word('uint256', (1n << 256n) - 1n),
  [selector(CREATE_OPEN_WAGER)]: () => word('uint256', 1n),
}

const ethCall = (to, data = '0x') => {
  if (data.slice(0, 10) === MULTICALL.getFunction('aggregate3').selector) {
    const [calls] = MULTICALL.decodeFunctionData('aggregate3', data)
    return MULTICALL.encodeFunctionResult('aggregate3', [
      calls.map((call) => {
        const answer = ethCall(call.target, call.callData)
        return [answer !== '0x', answer]
      }),
    ])
  }
  return CALLS[data.slice(0, 10)]?.(to) ?? '0x'
}

export function createClassicNode({ chainId, wallet = 'accept' }) {
  /** Every JSON-RPC envelope that arrived, with the URL it was sent to. */
  const requests = []
  /** Every transaction the wallet was asked to sign. */
  const sent = []
  const mined = new Map()
  const state = { chainId, wallet }

  const block = () => ({
    number: hex(HEAD),
    hash: `0x${'b1'.repeat(32)}`,
    parentHash: `0x${'b0'.repeat(32)}`,
    timestamp: hex(Math.floor(Date.now() / 1000)),
    nonce: '0x0000000000000000',
    difficulty: '0x1',
    gasLimit: hex(8_000_000),
    gasUsed: '0x0',
    miner: `0x${'00'.repeat(20)}`,
    extraData: '0x',
    transactions: [],
  })

  const answer = (method, params = []) => {
    switch (method) {
      case 'eth_chainId':
        return { result: hex(state.chainId) }
      // What the listener serves, as every node answers it. Only the public namespaces: a node
      // that takes operator commands is stood up by the spec that is about one (spec 129).
      case 'rpc_modules':
        return { result: { eth: '1.0', net: '1.0', web3: '1.0', rpc: '1.0' } }
      case 'net_version':
        return { result: String(state.chainId) }
      case 'eth_blockNumber':
        return { result: hex(HEAD + sent.length * 2) }
      case 'eth_getBlockByNumber':
        return { result: block() }
      case 'eth_getBalance':
        return { result: hex(100n * 10n ** 18n) }
      case 'eth_getTransactionCount':
        return { result: '0x1' }
      case 'eth_gasPrice':
      case 'eth_maxPriorityFeePerGas':
        return { result: hex(1_000_000_000) }
      case 'eth_estimateGas':
        return { result: hex(200_000) }
      case 'eth_getCode':
        return { result: '0x' }
      case 'eth_getLogs':
        return { result: [] }
      case 'eth_call':
        return { result: ethCall(params[0]?.to, params[0]?.data ?? params[0]?.input) }
      case 'eth_sendTransaction': {
        sent.push(params[0])
        if (state.wallet === 'refuse') return { error: { code: 4001, message: 'User rejected the request.' } }
        const hash = keccak256(toUtf8Bytes(`classic-edition-tx-${sent.length}`))
        mined.set(hash, params[0])
        return { result: hash }
      }
      case 'eth_getTransactionByHash': {
        const tx = mined.get(params[0])
        if (!tx) return { result: null }
        return {
          result: {
            hash: params[0], from: tx.from, to: tx.to, input: tx.data ?? '0x', value: tx.value ?? '0x0',
            nonce: '0x1', gas: hex(200_000), gasPrice: hex(1_000_000_000), type: '0x0',
            chainId: hex(state.chainId), blockNumber: hex(HEAD), blockHash: `0x${'b1'.repeat(32)}`,
            transactionIndex: '0x0', v: '0x1b', r: `0x${'11'.repeat(32)}`, s: `0x${'22'.repeat(32)}`,
          },
        }
      }
      case 'eth_getTransactionReceipt': {
        const tx = mined.get(params[0])
        if (!tx) return { result: null }
        return {
          result: {
            transactionHash: params[0], from: tx.from, to: tx.to, status: '0x1', logs: [],
            logsBloom: `0x${'00'.repeat(256)}`, blockNumber: hex(HEAD), blockHash: `0x${'b1'.repeat(32)}`,
            transactionIndex: '0x0', gasUsed: hex(100_000), cumulativeGasUsed: hex(100_000),
            effectiveGasPrice: hex(1_000_000_000), contractAddress: null, type: '0x0',
          },
        }
      }
      default:
        return { error: { code: -32601, message: `${method} is not served by this stand-in node` } }
    }
  }

  /** One request body (single or batch) sent to `url`, answered in the same shape. */
  const handle = (body, url) => {
    const one = (envelope) => {
      requests.push({ url, method: envelope.method, params: envelope.params })
      return { jsonrpc: '2.0', id: envelope.id, ...answer(envelope.method, envelope.params) }
    }
    return Array.isArray(body) ? body.map(one) : one(body)
  }

  return { handle, requests, sent, state }
}
