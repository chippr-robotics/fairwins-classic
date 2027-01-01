// Spec 128 (US1.5) — a native balance is priced by its own chain. An ETC balance is never
// multiplied by the POL quote, and a build with no POL network never asks for that quote.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const POL_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=polygon-ecosystem-token&vs_currencies=usd'

let fetchMock
let reads

beforeEach(() => {
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ 'polygon-ecosystem-token': { usd: 7 } }) }))
  vi.stubGlobal('fetch', fetchMock)
  reads = vi.fn(async () => {
    throw new Error('unreadable')
  })
})

afterEach(() => {
  cleanup()
  vi.doUnmock('../../lib/chains/readContract')
  vi.unstubAllGlobals()
  restoreBuild()
})

async function priceHook(manifest, buildChain, walletChain = buildChain) {
  buildAs(manifest, buildChain)
  vi.stubEnv('VITE_SKIP_BLOCKCHAIN_CALLS', 'false')
  vi.doMock('../../lib/chains/readContract', () => ({ readContract: (...args) => reads(...args) }))
  const { default: usePriceConversion } = await import('../../hooks/usePriceConversion')
  return renderHook(() => usePriceConversion({ chainId: walletChain }))
}

/** A Chainlink answer of `usd` on `chainId`'s feeds. */
const feedAnswers = (usd) => async (_chainId, { functionName }) => {
  if (functionName === 'decimals') return 8
  if (functionName === 'latestRoundData') return [1n, BigInt(usd) * 10n ** 8n, 0n, BigInt(Math.floor(Date.now() / 1000)), 1n]
  throw new Error(`unexpected read ${functionName}`)
}

describe.each([61, 63])('classic on chain %i', (chainId) => {
  it('asks no price service, and says an ETC balance with no source has no value', async () => {
    const { result } = await priceHook(CLASSIC, chainId)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.nativeUsdRate).toBeNull()
    expect(result.current.etcUsdRate).toBeNull()
    expect(result.current.convertToUsd(10)).toBeNull()
    expect(result.current.convertToUsd(0)).toBe(0)
    expect(result.current.formatPrice(10)).toBe('—')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

it('classic on 61 prices ETC from the pool on its own exchange', async () => {
  // One pool, token0 = WETC, 1 WETC (18 dp) = 20 USC (6 dp).
  buildAs(CLASSIC, 61)
  const { NETWORKS } = await import('../../config/networks')
  const { getWrappedNative } = await import('../../config/wrappedNative')
  const wetc = getWrappedNative(61).address
  expect(NETWORKS[61].dex).toBeTruthy()
  const sqrtPriceX96 = BigInt(Math.round(Math.sqrt(20 * 1e-12) * 2 ** 96))
  reads = vi.fn(async (readChain, { functionName }) => {
    expect(readChain).toBe(61)
    if (functionName === 'getPool') return '0x2222222222222222222222222222222222222222'
    if (functionName === 'slot0') return [sqrtPriceX96]
    if (functionName === 'token0') return wetc
    if (functionName === 'liquidity') return 1n
    throw new Error(`unexpected read ${functionName}`)
  })
  const { result } = await priceHook(CLASSIC, 61)
  await waitFor(() => expect(result.current.nativeUsdRate).not.toBeNull())
  expect(result.current.convertToUsd(10)).toBeCloseTo(200, 4)
  expect(fetchMock).not.toHaveBeenCalled()
})

describe('the default tenant', () => {
  it('on 137 prices POL with the same request as before', async () => {
    const { result } = await priceHook(FAIRWINS, 137)
    await waitFor(() => expect(result.current.nativeUsdRate).toBe(7))
    expect(result.current.convertToUsd(2)).toBe(14)
    expect(fetchMock).toHaveBeenCalledWith(POL_URL, expect.anything())
    expect(reads).not.toHaveBeenCalled()
  })

  it.each([
    [1, 3000],
    [8453, 3000],
    [61, null],
  ])('with the wallet on %i never applies the POL quote', async (walletChain, usd) => {
    if (usd) reads = vi.fn(feedAnswers(usd))
    const { result } = await priceHook(FAIRWINS, 137, walletChain)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.nativeUsdRate).toBe(usd)
    expect(result.current.convertToUsd(2)).toBe(usd ? usd * 2 : null)
  })
})
