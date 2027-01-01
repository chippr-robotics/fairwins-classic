/**
 * A native coin is priced by its own chain. The POL quote applies to POL chains only; another
 * coin is priced from the portfolio's on-chain ladder, and with no source it has no value.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ read: null }))

vi.mock('../../lib/chains/readContract', async (importOriginal) => ({
  ...(await importOriginal()),
  readContract: (...args) => h.read(...args),
}))

import usePriceConversion from '../../hooks/usePriceConversion'

const ETH = 1
const ETC = 61

/** A Chainlink answer of `usd` on the Ethereum feeds. */
const feedAnswers = (usd) => async (_chainId, { functionName }) => {
  if (functionName === 'decimals') return 8
  if (functionName === 'latestRoundData') {
    return [1n, BigInt(usd) * 10n ** 8n, 0n, BigInt(Math.floor(Date.now() / 1000)), 1n]
  }
  throw new Error(`unexpected read ${functionName}`)
}
const unreadable = async () => {
  throw new Error('unreadable')
}
const never = () => new Promise(() => {})
const ETH_FEED = '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419'
/** The (chainId, address) of every contract read sent. */
const requests = () => h.read.mock.calls.map(([chainId, call]) => [chainId, call.address])

const renderPrice = (chainId) =>
  renderHook((props) => usePriceConversion(props), { initialProps: { chainId } })

beforeEach(() => {
  vi.stubEnv('VITE_SKIP_BLOCKCHAIN_CALLS', 'false')
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ 'polygon-ecosystem-token': { usd: 7 } }) })),
  )
  h.read = vi.fn(unreadable)
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('usePriceConversion on a chain whose coin is not POL', () => {
  it('prices ETH from the Ethereum feed, not from the POL quote', async () => {
    h.read = vi.fn(feedAnswers(3000))
    const { result } = renderPrice(ETH)
    await waitFor(() => expect(result.current.nativeUsdRate).toBe(3000))
    expect(result.current.convertToUsd(2)).toBe(6000)
    expect(requests()).toContainEqual([ETH, ETH_FEED])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('with no source the amount has no value, shown as "—" and never $0', async () => {
    const { result } = renderPrice(ETC)
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.nativeUsdRate).toBeNull()
    expect(result.current.convertToUsd(10)).toBeNull()
    expect(result.current.convertToUsd(0)).toBe(0)
    expect(result.current.formatPrice(10)).toBe('—')
    expect(requests().length).toBeGreaterThan(0)
    expect([...new Set(requests().map(([chainId]) => chainId))]).toEqual([ETC])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('the last chain’s price is not the new chain’s price while the new one is read', async () => {
    const eth = feedAnswers(3000)
    h.read = vi.fn((chainId, call) => {
      if (chainId === ETH) return eth(chainId, call)
      if (chainId === ETC) return never()
      return unreadable()
    })
    const { result, rerender } = renderPrice(ETH)
    await waitFor(() => expect(result.current.nativeUsdRate).toBe(3000))

    rerender({ chainId: ETC })
    expect(result.current.nativeUsdRate).toBeNull()
    expect(result.current.convertToUsd(10)).toBeNull()
    expect(result.current.loading).toBe(true)
  })

  it('a read for the last chain that lands late does not replace the new chain’s', async () => {
    let releaseEth
    const gate = new Promise((resolve) => { releaseEth = resolve })
    const eth = feedAnswers(3000)
    h.read = vi.fn(async (chainId, call) => {
      if (chainId === ETH) {
        await gate
        return eth(chainId, call)
      }
      throw new Error('no pool')
    })
    const { result, rerender } = renderPrice(ETH)
    rerender({ chainId: ETC })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.nativeUsdRate).toBeNull()

    releaseEth()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(result.current.nativeUsdRate).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})

describe('usePriceConversion on a POL chain', () => {
  it('asks CoinGecko and makes no on-chain read', async () => {
    const { result } = renderPrice(137)
    await waitFor(() => expect(result.current.nativeUsdRate).toBe(7))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(h.read).not.toHaveBeenCalled()
  })
})

describe('an on-chain price read that never answers', () => {
  afterEach(() => vi.useRealTimers())

  it('stops loading at the deadline, with no price', async () => {
    vi.useFakeTimers()
    h.read = vi.fn(never)
    const { result } = renderPrice(ETH)
    await act(() => vi.advanceTimersByTimeAsync(9_999))
    expect(result.current.loading).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(1))
    expect(result.current.loading).toBe(false)
    expect(result.current.convertToUsd(1)).toBeNull()
  })
})
