// @vitest-environment-options { "url": "http://localhost:8546/app" }
//
// Spec 128 — before a wallet is handed a public host the member is told which, and asked. Through
// `WalletContext.switchNetwork` (custody, mini-apps, hooks, the automatic switch) and through the
// hook itself, both shapes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const h = vi.hoisted(() => ({ walletChainId: 61, switchChain: null, switchChainAsync: null }))

vi.mock('wagmi', () => ({
  useAccount: () => ({
    address: '0x1234567890123456789012345678901234567890',
    isConnected: true,
    connector: { id: 'injected' },
    status: 'connected',
  }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({ switchChain: h.switchChain, switchChainAsync: h.switchChainAsync }),
  useWalletClient: () => ({ data: undefined }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.walletChainId }))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

const SAID =
  'If your wallet does not already know Ethereum Classic Mordor, it will be given rpc.mordor.etccooperative.org to reach it.'
const dialog = () => screen.queryByRole('alertdialog')
const press = (name) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  restoreBuild()
})

async function mounted({ etc = 'same-origin' } = {}) {
  h.switchChain = vi.fn()
  h.switchChainAsync = vi.fn(async () => {})
  buildAs(readManifest('classic'), 61)
  vi.stubEnv('VITE_RPC_URL_ETC', etc)
  vi.stubEnv('VITE_RPC_URL_MORDOR', '')
  const same = await import('../../config/sameOriginRpc')
  await import('../../config/networks')
  // What `wagmi.js` does for each chain it registers; the wagmi layer is mocked here.
  same.walletRpcUrl(61, 'https://etc.etcdesktop.com')
  same.walletRpcUrl(63, 'https://rpc.mordor.etccooperative.org')
  const { WalletProvider } = await import('../../contexts/WalletContext.jsx')
  const { useWallet } = await import('../../hooks/useWalletManagement')
  const { useDisclosedSwitchChain } = await import('../../lib/network/useDisclosedSwitchChain')
  const { default: WalletSwitchConsent } = await import('../../components/network/WalletSwitchConsent')
  const sink = {}
  const Probe = () => {
    sink.wallet = useWallet()
    sink.hook = useDisclosedSwitchChain()
    return null
  }
  render(
    <WalletProvider>
      <Probe />
      <WalletSwitchConsent />
    </WalletProvider>,
  )
  await waitFor(() => expect(sink.wallet).toBeTruthy())
  return sink
}

/** Start a switch and let it get as far as it can. */
async function start(call) {
  const result = {}
  await act(async () => {
    result.promise = call().then(
      (value) => ({ value }),
      (error) => ({ error }),
    )
  })
  return result.promise
}

const callers = {
  'WalletContext.switchNetwork': (sink) => () => sink.wallet.switchNetwork(63),
  'the hook, async': (sink) => () => sink.hook.switchChainAsync({ chainId: 63 }),
}

describe.each(Object.keys(callers))('a switch to the other network through %s', (name) => {
  it('asks the wallet nothing until the member has read the host and continued', async () => {
    const sink = await mounted()
    const done = start(callers[name](sink))
    await waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()).toHaveTextContent(SAID)
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    press('Continue')
    expect((await done).error).toBeUndefined()
    expect(h.switchChainAsync.mock.calls).toEqual([[{ chainId: 63 }]])
    expect(dialog()).toBeNull()
  })

  it('never asks the wallet when the member cancels, and asks the member again next time', async () => {
    const sink = await mounted()
    const done = start(callers[name](sink))
    await waitFor(() => expect(dialog()).not.toBeNull())
    press('Cancel')
    expect((await done).error).toBeTruthy()
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    start(callers[name](sink))
    await waitFor(() => expect(dialog()).not.toBeNull())
    press('Cancel')
  })
})

describe('the fire-and-forget form', () => {
  it('waits for Continue, then passes its arguments on', async () => {
    const sink = await mounted()
    const options = { onError: vi.fn() }
    await act(async () => sink.hook.switchChain({ chainId: 63 }, options))
    expect(h.switchChain).not.toHaveBeenCalled()
    await act(async () => press('Continue'))
    expect(h.switchChain.mock.calls).toEqual([[{ chainId: 63 }, options]])
    // Told once: the same network is not asked about again on this page.
    await act(async () => sink.hook.switchChain({ chainId: 63 }))
    expect(dialog()).toBeNull()
    expect(h.switchChain).toHaveBeenCalledTimes(2)
  })

  it('reports a cancel the way a wallet refusal is reported', async () => {
    const sink = await mounted()
    const options = { onError: vi.fn(), onSettled: vi.fn() }
    await act(async () => sink.hook.switchChain({ chainId: 63 }, options))
    await act(async () => fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' }))
    expect(h.switchChain).not.toHaveBeenCalled()
    expect(options.onError.mock.calls[0][0].code).toBe(4001)
    expect(options.onSettled).toHaveBeenCalledTimes(1)
  })
})

describe('where the wallet is handed this node, or nothing changes', () => {
  it('the build network of a same-origin build: no question', async () => {
    const sink = await mounted()
    await act(async () => sink.hook.switchChain({ chainId: 61 }))
    expect(h.switchChain.mock.calls).toEqual([[{ chainId: 61 }]])
    expect(dialog()).toBeNull()
  })
})
