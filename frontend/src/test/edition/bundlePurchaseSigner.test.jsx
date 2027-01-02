// Spec 128 (FR-002) — in a single-network bundle the membership purchase signs with the wallet
// context's signer, which is inside the bundle's bound, so a wallet that moves mid-purchase is
// refused. The default tenant builds its injected signer as before.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.hoisted(() => {
  vi.stubEnv('VITE_NETWORK_ID', '63')
})
vi.mock('virtual:tenant', async () => {
  const { readManifest, readFeatureCatalog } = await import('./editionHarness')
  return {
    activeTenantManifest: readManifest('classic'),
    featureCatalog: readFeatureCatalog(),
    tenantContractSets: {},
  }
})

const ACCOUNT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed'
const m = vi.hoisted(() => ({ started: [], notify: null, signer: null, bundle: 63 }))

vi.mock('../../config/bundle', async (orig) => ({ ...(await orig()), bundleNetworkId: () => m.bundle }))

vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', chainId: 63, loginMethod: 'wallet', isConnected: true, provider: null }),
}))
vi.mock('../../hooks/useWeb3', () => ({
  useWeb3: () => ({
    account: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed',
    isConnected: true,
    isCorrectNetwork: true,
    switchNetwork: vi.fn(),
    chainId: 63,
    loginMethod: 'wallet',
    sendCalls: vi.fn(),
    provider: {},
    signer: m.signer,
  }),
}))
vi.mock('../../hooks/useRoles', () => ({
  useRoles: () => ({ grantRole: vi.fn(), loadRoles: vi.fn() }),
}))
vi.mock('../../hooks/useUI', () => ({ useNotification: () => ({ showNotification: m.notify }) }))
vi.mock('../../hooks/useTierPrices', () => ({
  useTierPrices: () => ({
    getPrice: () => 2,
    getLimits: () => ({ monthly: 15, concurrent: 5 }),
    usingFallbackPrices: false,
    isTierActive: () => true,
  }),
}))
vi.mock('../../hooks/useEncryption', () => ({
  useEncryption: () => ({ ensureInitialized: vi.fn(), isInitialized: true }),
}))
vi.mock('../../hooks/useActiveAccount', () => {
  const hook = () => ({ submit: vi.fn(), resolveActingSigner: vi.fn() })
  return { useActiveAccount: hook, default: hook }
})
vi.mock('../../utils/blockchainService', async (orig) => ({
  ...(await orig()),
  getUserTierOnChain: () => Promise.resolve({ tier: 0, tierName: 'None', readable: true }),
}))
vi.mock('../../hooks/usePurchaseFlow', () => {
  const flow = () => ({
    steps: [], status: 'idle', total: 0, completedCount: 0, activeIndex: -1, activeStep: null,
    progressFraction: 0, keyRegOutcome: null, canContinueAnyway: false, purchaseReceipt: null,
    start: (params) => { m.started.push(params); return Promise.resolve() },
    retry: vi.fn(), continueAnyway: vi.fn(), reset: vi.fn(),
  })
  return { usePurchaseFlow: flow, default: flow }
})

import PremiumPurchaseModal from '../../components/ui/PremiumPurchaseModal'
import { bundleSigner } from '../../lib/network/bundleSigner'

function injectedWalletOn(chainHex) {
  const request = vi.fn(async ({ method }) => {
    if (method === 'eth_chainId') return chainHex
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [ACCOUNT]
    if (method === 'eth_blockNumber') return '0x1'
    throw new Error(`unexpected ${method}`)
  })
  window.ethereum = { request }
  return request
}

async function confirmPurchase() {
  rtlRender(
    <MemoryRouter>
      <PremiumPurchaseModal />
    </MemoryRouter>,
  )
  const radio = await waitFor(() => {
    const found = document.querySelector('input[type="radio"][value="BRONZE"]')
    if (!found) throw new Error('no tier offered')
    return found
  })
  fireEvent.click(radio)
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }))
  screen.getAllByRole('checkbox').forEach((cb) => fireEvent.click(cb))
  fireEvent.click(screen.getByRole('button', { name: /^Confirm Purchase/i }))
}

let walletChain
const sent = vi.fn(async () => ({ hash: '0x1' }))
beforeEach(() => {
  m.started = []
  m.notify = vi.fn()
  m.bundle = 63
  walletChain = 63
  sent.mockClear()
  // What the wallet context hands out: its signer, bound to the bundle.
  m.signer = bundleSigner({ getAddress: async () => ACCOUNT, sendTransaction: sent }, () => walletChain)
})
afterEach(() => {
  delete window.ethereum
})

describe('the membership purchase signer', () => {
  it('in a bundle is the wallet context signer, never one built from the injected wallet', async () => {
    const request = injectedWalletOn('0x3f')
    await confirmPurchase()
    await waitFor(() => expect(m.started).toHaveLength(1))
    expect(m.started[0].signer).toBe(m.signer)
    expect(request.mock.calls.map(([a]) => a.method)).not.toContain('eth_requestAccounts')
  })

  it('in a bundle refuses, by name, a wallet that moves after Confirm', async () => {
    injectedWalletOn('0x3f')
    await confirmPurchase()
    await waitFor(() => expect(m.started).toHaveLength(1))
    walletChain = 61
    await expect((async () => m.started[0].signer.sendTransaction({ to: ACCOUNT }))()).rejects.toThrow(
      /Your wallet is on Ethereum Classic\. This app serves only Ethereum Classic Mordor/,
    )
    expect(sent).not.toHaveBeenCalled()
  })

  it('in a bundle with no signer says nothing was signed', async () => {
    injectedWalletOn('0x3f')
    m.signer = null
    await confirmPurchase()
    await waitFor(() =>
      expect(m.notify).toHaveBeenCalledWith(
        expect.stringMatching(/nothing has been signed/),
        'error',
        expect.any(Number),
      ),
    )
    expect(m.started).toHaveLength(0)
  })

  it('outside a bundle is built from the injected wallet, as before', async () => {
    m.bundle = null
    const request = injectedWalletOn('0x3f')
    await confirmPurchase()
    await waitFor(() => expect(m.started).toHaveLength(1))
    expect(m.started[0].signer).not.toBe(m.signer)
    expect(request.mock.calls.map(([a]) => a.method)).toContain('eth_requestAccounts')
  })
})
