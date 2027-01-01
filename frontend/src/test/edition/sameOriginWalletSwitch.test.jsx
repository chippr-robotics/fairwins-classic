// @vitest-environment-options { "url": "http://localhost:8546/app" }
//
// Spec 128 — `WalletContext.switchNetwork` is what custody, mini-apps and the banner go through.
// While the wallet is being asked to add a network from a public host, the app says which.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const h = vi.hoisted(() => ({ settle: null, walletChainId: 61 }))

vi.mock('wagmi', () => ({
  useAccount: () => ({
    address: '0x1234567890123456789012345678901234567890',
    isConnected: true,
    connector: { id: 'injected' },
    status: 'connected',
  }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({
    switchChain: vi.fn(),
    switchChainAsync: () => new Promise((resolve, reject) => (h.settle = { resolve, reject })),
  }),
  useWalletClient: () => ({ data: undefined }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.walletChainId }))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

afterEach(() => {
  cleanup()
  restoreBuild()
})

describe.each(['resolve', 'reject'])('a switch to the other network that the wallet will %s', (outcome) => {
  it('is announced while it is asked, and not after', async () => {
    buildAs(readManifest('classic'), 61)
    vi.stubEnv('VITE_RPC_URL_ETC', 'same-origin')
    vi.stubEnv('VITE_RPC_URL_MORDOR', '')
    const same = await import('../../config/sameOriginRpc')
    await import('../../config/networks')
    // What `wagmi.js` does for each chain it registers; the wagmi layer is mocked here.
    same.walletRpcUrl(63, 'https://rpc.mordor.etccooperative.org')
    const { WalletProvider } = await import('../../contexts/WalletContext.jsx')
    const { useWallet } = await import('../../hooks/useWalletManagement')
    const sink = {}
    const Probe = () => {
      sink.wallet = useWallet()
      return null
    }
    render(
      <WalletProvider>
        <Probe />
      </WalletProvider>,
    )
    await waitFor(() => expect(sink.wallet).toBeTruthy())
    const switching = sink.wallet.switchNetwork(63).catch(() => 'refused')
    await waitFor(() => expect(h.settle).toBeTruthy())
    expect(same.getPendingSwitch()).toBe(63)
    h.settle[outcome](new Error('no'))
    await switching
    expect(same.getPendingSwitch()).toBeNull()
    h.settle = null
  })
})
