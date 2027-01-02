// Spec 128 — a single-network bundle has no other side for the testnet/mainnet toggle: it asks for
// no switch at all. The switch seam would refuse one anyway; this is the toggle's own guard.
import { describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useNetworkMode } from '../../hooks/useNetworkMode'

vi.hoisted(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
})
vi.mock('virtual:tenant', async () => {
  const { readManifest, readFeatureCatalog } = await import('./editionHarness')
  return { activeTenantManifest: readManifest('classic'), featureCatalog: readFeatureCatalog(), tenantContractSets: {} }
})
const switchChain = vi.hoisted(() => vi.fn())
vi.mock('../../lib/network/useDisclosedSwitchChain', () => ({
  useDisclosedSwitchChain: () => ({ switchChain, isPending: false, error: null }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => 61 }))

describe('useNetworkMode in a single-network bundle', () => {
  it.each(['toggle', 'testnet'])('switchMode(%s) asks for nothing', (target) => {
    const { result } = renderHook(() => useNetworkMode())
    result.current.switchMode(target)
    expect(switchChain).not.toHaveBeenCalled()
  })
})
