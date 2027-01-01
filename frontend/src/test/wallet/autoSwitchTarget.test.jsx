/**
 * A wallet on a chain the app does not have is sent to the BUILD's network, not the primary one.
 * They are the same in a mainnet build; the test build (VITE_NETWORK_ID=63) tells them apart.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, act } from '@testing-library/react'

const ACCOUNT = '0x1234567890123456789012345678901234567890'
const BNB = 56

const h = vi.hoisted(() => ({ switchChain: null, switchChainAsync: null }))

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: ACCOUNT, isConnected: true, connector: { id: 'injected' }, status: 'connected' }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({ switchChain: h.switchChain, switchChainAsync: h.switchChainAsync }),
  useWalletClient: () => ({ data: undefined }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => 56 }))
vi.mock('../../utils/rpcProvider', async (importOriginal) => ({
  ...(await importOriginal()),
  makeReadProvider: () => ({ getBalance: async () => 0n }),
}))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

import { WalletProvider } from '../../contexts/WalletContext.jsx'
import { useWallet } from '../../hooks/useWalletManagement'
import { NETWORKS, PRIMARY_CHAIN_ID, getCurrentChainId } from '../../config/networks'

function Probe({ sink }) {
  sink.wallet = useWallet()
  return null
}

const mount = () => {
  const sink = {}
  render(<WalletProvider><Probe sink={sink} /></WalletProvider>)
  return sink
}

beforeEach(() => {
  h.switchChain = vi.fn()
  h.switchChainAsync = vi.fn(async () => {})
  expect(NETWORKS[BNB]).toBeUndefined()
  expect(getCurrentChainId()).not.toBe(PRIMARY_CHAIN_ID)
})

describe('a wallet on a chain this build does not have', () => {
  it('is asked to switch to the build network automatically', async () => {
    mount()
    await waitFor(() => expect(h.switchChain).toHaveBeenCalled())
    expect(h.switchChain).toHaveBeenCalledTimes(1)
    expect(h.switchChain.mock.calls[0][0]).toEqual({ chainId: getCurrentChainId() })
  })

  it('is told the build network’s name when it refuses', async () => {
    const sink = mount()
    await waitFor(() => expect(h.switchChain).toHaveBeenCalled())
    act(() => h.switchChain.mock.calls[0][1].onError(new Error('User rejected')))
    expect(sink.wallet.networkError).toBe(`Please switch to ${NETWORKS[getCurrentChainId()].name} in your wallet.`)
  })

  it('goes to the build network from the Switch Network button, which passes no chain', async () => {
    const sink = mount()
    await act(() => sink.wallet.switchNetwork())
    expect(h.switchChainAsync).toHaveBeenCalledWith({ chainId: getCurrentChainId() })
  })
})
