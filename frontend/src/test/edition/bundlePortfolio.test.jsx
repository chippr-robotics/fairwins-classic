// Spec 128 — a single-network bundle's portfolio is its one network. The sibling test network is
// not scanned even for a member who turned test assets on, and a Mordor bundle needs no such
// preference to show its own.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')

async function portfolio(chainId, showTestnetAssets) {
  buildAs(CLASSIC, chainId)
  vi.doMock('../../hooks/useWalletManagement', () => ({
    useWallet: () => ({ address: null, isConnected: false, chainId }),
  }))
  vi.doMock('../../hooks/useUserPreferences', () => ({
    useUserPreferences: () => ({ preferences: { showTestnetAssets, showZeroBalances: false } }),
  }))
  const { default: usePortfolio } = await import('../../hooks/usePortfolio')
  return renderHook(() => usePortfolio()).result.current
}

afterEach(() => {
  vi.doUnmock('../../hooks/useWalletManagement')
  vi.doUnmock('../../hooks/useUserPreferences')
  restoreBuild()
})

describe('usePortfolio in a single-network bundle', () => {
  it('on Ethereum Classic scans no Mordor, whatever the preference says', async () => {
    const read = await portfolio(61, true)
    expect(read.chainIds).toEqual([61])
    expect(read.holdings.every((h) => h.chainId === 61)).toBe(true)
  })

  it('on Mordor scans Mordor with the preference off, and reports test assets as shown', async () => {
    const read = await portfolio(63, false)
    expect(read.chainIds).toEqual([63])
    expect(read.showTestnetAssets).toBe(true)
  })

  it('on Mordor, a caller that states no preference still gets Mordor', async () => {
    buildAs(CLASSIC, 63)
    const { getPortfolioChainIds } = await import('../../config/assetTaxonomy')
    expect(getPortfolioChainIds()).toEqual([63])
  })
})
