/**
 * Spec 128 — a wallet that arrives on a chain the build does not have is sent to the BUILD's
 * network, not to the primary one.
 *
 * The two are the same chain in a mainnet build, which is why this went unnoticed. In a testnet
 * build the primary network is still the mainnet home, so the automatic switch crossed the cohort
 * boundary: a Mordor build moved the wallet to a mainnet the build never reads. With the network
 * bound, "a chain the build does not have" is also every network outside the tenant's list, so
 * this is the path a member on Polygon takes when they open the Ethereum Classic edition.
 *
 * The test build is VITE_NETWORK_ID=63 (vite.config.js), so the primary network (137) and the
 * build's network (63) differ here, and the assertion can tell them apart.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'

const ACCOUNT = '0x1234567890123456789012345678901234567890'
const BNB = 56

const h = vi.hoisted(() => ({ walletChainId: 56, switchChain: null }))
h.switchChain = vi.fn()

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: ACCOUNT, isConnected: true, connector: { id: 'injected' }, status: 'connected' }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({ switchChain: h.switchChain, switchChainAsync: vi.fn() }),
  useWalletClient: () => ({ data: undefined }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.walletChainId }))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

import { WalletProvider } from '../../contexts/WalletContext.jsx'
import { useWallet } from '../../hooks/useWalletManagement'
import { NETWORKS, PRIMARY_CHAIN_ID, getCurrentChainId } from '../../config/networks'

function Probe({ sink }) {
  sink.wallet = useWallet()
  return null
}

beforeEach(() => {
  h.switchChain.mockReset()
  h.walletChainId = BNB
})

describe('a wallet on a chain this build does not have', () => {
  it('the premise: this build is not on its primary network, and does not know the wallet chain', () => {
    expect(getCurrentChainId()).toBe(63)
    expect(PRIMARY_CHAIN_ID).not.toBe(getCurrentChainId())
    expect(NETWORKS[BNB]).toBeUndefined()
  })

  it('is asked to switch to the build network, once', async () => {
    render(<WalletProvider><Probe sink={{}} /></WalletProvider>)
    await waitFor(() => expect(h.switchChain).toHaveBeenCalled())
    expect(h.switchChain).toHaveBeenCalledTimes(1)
    expect(h.switchChain.mock.calls[0][0]).toEqual({ chainId: getCurrentChainId() })
    expect(h.switchChain.mock.calls[0][0].chainId).not.toBe(PRIMARY_CHAIN_ID)
  })

  it('names the build network when the wallet refuses, and never a network it is not for', async () => {
    const sink = {}
    render(<WalletProvider><Probe sink={sink} /></WalletProvider>)
    await waitFor(() => expect(h.switchChain).toHaveBeenCalled())
    h.switchChain.mock.calls[0][1].onError(new Error('User rejected'))
    await waitFor(() => expect(sink.wallet.networkError).toBeTruthy())
    expect(sink.wallet.networkError).toBe(`Please switch to ${NETWORKS[getCurrentChainId()].name} in your wallet.`)
    expect(sink.wallet.networkError).not.toMatch(/Polygon/)
  })

  it('is left alone on a network the build has', async () => {
    h.walletChainId = 63
    const sink = {}
    render(<WalletProvider><Probe sink={sink} /></WalletProvider>)
    await waitFor(() => expect(sink.wallet).toBeTruthy())
    expect(h.switchChain).not.toHaveBeenCalled()
    expect(sink.wallet.networkError).toBeFalsy()
  })
})
