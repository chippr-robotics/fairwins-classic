/**
 * The purchase receipt names private wagers only in a build that offers wagers.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const CONNECTED = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'
const tenant = vi.hoisted(() => ({ wagers: true }))

vi.mock('../config/tenant', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, isFeatureEnabled: (id) => (id === 'wagers' ? tenant.wagers : actual.isFeatureEnabled(id)) }
})
vi.mock('../hooks/useWeb3', () => ({
  useWeb3: () => ({
    account: CONNECTED, isConnected: true, isCorrectNetwork: true, switchNetwork: vi.fn(),
    chainId: 137, loginMethod: 'wallet', sendCalls: vi.fn(), provider: {},
  }),
}))
vi.mock('../hooks/useWalletManagement', () => ({
  useWallet: () => ({ address: CONNECTED, chainId: 137, loginMethod: 'wallet', isConnected: true, provider: null }),
}))
vi.mock('../hooks/useRoles', () => ({ useRoles: () => ({ grantRole: vi.fn(), loadRoles: vi.fn() }) }))
vi.mock('../hooks/useUI', () => ({ useNotification: () => ({ showNotification: vi.fn() }) }))
vi.mock('../hooks/useTierPrices', () => ({
  useTierPrices: () => ({
    getPrice: () => 2,
    getLimits: () => ({ monthly: 15, concurrent: 5 }),
    usingFallbackPrices: false,
    isTierActive: () => true,
  }),
}))
vi.mock('../hooks/useEncryption', () => ({ useEncryption: () => ({ ensureInitialized: vi.fn() }) }))
vi.mock('../hooks/useEffectiveAccount', () => ({
  useEffectiveAccount: () => ({
    address: CONNECTED, isActingAccount: false, type: 'personal', label: null,
    connectedAddress: CONNECTED, chainId: null,
  }),
}))
vi.mock('../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ submit: vi.fn() }),
  default: () => ({ submit: vi.fn() }),
}))
vi.mock('../utils/blockchainService', async (orig) => ({
  ...(await orig()),
  getUserTierOnChain: async () => ({ tier: 0, readable: true }),
}))
// A purchase that has just succeeded and registered a key.
vi.mock('../hooks/usePurchaseFlow', () => {
  const flow = () => ({
    steps: [], status: 'succeeded', total: 0, completedCount: 0, activeIndex: -1, activeStep: null,
    progressFraction: 1, keyRegOutcome: 'success', canContinueAnyway: false, purchaseReceipt: null,
    start: vi.fn(), retry: vi.fn(), continueAnyway: vi.fn(), reset: vi.fn(), invalidateIdentity: vi.fn(),
  })
  return { usePurchaseFlow: flow, default: flow }
})

import PremiumPurchaseModal from '../components/ui/PremiumPurchaseModal'

const receipt = async () => {
  render(<MemoryRouter><PremiumPurchaseModal /></MemoryRouter>)
  return screen.findByText(/^Encryption key registered/)
}

describe('membership receipt — encryption key line', () => {
  beforeEach(() => { tenant.wagers = true })

  it('says what the key is for where wagers are offered', async () => {
    expect((await receipt()).textContent).toBe('Encryption key registered — you can send and receive private wagers.')
  })

  it('names no wager where none is offered', async () => {
    tenant.wagers = false
    expect((await receipt()).textContent).toBe('Encryption key registered.')
  })
})
