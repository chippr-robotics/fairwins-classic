/**
 * The wallet context tags the native balance with the chain it was read on, so a reader can tell
 * the previous chain's amount from this one's.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'

const ACCOUNT = '0x1234567890123456789012345678901234567890'

const h = vi.hoisted(() => ({ walletChainId: 137, getBalance: null }))

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: ACCOUNT, isConnected: true, connector: { id: 'injected' }, status: 'connected' }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({ switchChain: vi.fn(), switchChainAsync: vi.fn() }),
  useWalletClient: () => ({ data: undefined }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.walletChainId }))
vi.mock('../../utils/rpcProvider', async (importOriginal) => ({
  ...(await importOriginal()),
  makeReadProvider: () => ({ getBalance: (address) => h.getBalance(address) }),
}))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

import { WalletProvider } from '../../contexts/WalletContext.jsx'
import { useWallet } from '../../hooks/useWalletManagement'

function Probe({ sink }) {
  sink.wallet = useWallet()
  return null
}

beforeEach(() => {
  h.walletChainId = 137
  // With an injected wallet present, reads go to its provider and not to the one mocked here.
  vi.stubGlobal('ethereum', undefined)
  h.getBalance = vi.fn(async () => 5n * 10n ** 18n)
})

describe('wallet native balance', () => {
  it('carries the chain it was read on, and keeps that tag until the next read lands', async () => {
    const sink = {}
    const tree = () => <WalletProvider><Probe sink={sink} /></WalletProvider>
    const { rerender } = render(tree())
    await waitFor(() => expect(sink.wallet.balances.native).toBe('5.0'))
    expect(sink.wallet.balances.nativeChainId).toBe(137)

    // The read on the next chain fails: the old amount stays, still tagged as chain 137's.
    h.getBalance = vi.fn(async () => { throw new Error('unreadable') })
    h.walletChainId = 1
    rerender(tree())
    await waitFor(() => expect(h.getBalance).toHaveBeenCalled())
    expect(sink.wallet.balances.native).toBe('5.0')
    expect(sink.wallet.balances.nativeChainId).toBe(137)
  })
})
