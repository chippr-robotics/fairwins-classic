// @vitest-environment-options { "url": "http://node.lan:8546/app" }
//
// Spec 128 — before a wallet is handed a public host the member is told which, and asked. Through
// `WalletContext.switchNetwork` (custody, mini-apps, hooks, the automatic switch) and through the
// hook itself, both shapes. In a single-network bundle the one network left to ask about is its own,
// where the page is served over plain http from a host a wallet cannot use.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const h = vi.hoisted(() => ({
  walletChainId: 61,
  connector: { id: 'injected' },
  switchChain: null,
  switchChainAsync: null,
  reset: null,
}))

vi.mock('wagmi', async () => {
  const { useState } = await import('react')
  return {
  useAccount: () => ({
    address: '0x1234567890123456789012345678901234567890',
    isConnected: true,
    connector: h.connector,
    status: 'connected',
  }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [{ id: 'injected' }] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  // wagmi keeps a failed switch in `error` until `reset` or the next request.
  useSwitchChain: () => {
    const [error, setError] = useState(h.staleError)
    return {
      switchChain: h.switchChain,
      switchChainAsync: h.switchChainAsync,
      reset: () => setError(null),
      error,
      isPending: false,
    }
  },
  useWalletClient: () => ({ data: undefined }),
  }
})
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.walletChainId }))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))

const SAID =
  'If your wallet does not already know Ethereum Classic, it will be given etc.etcdesktop.com to reach it.'
const dialog = () => screen.queryByRole('dialog')
const press = (name) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  restoreBuild()
  h.connector = { id: 'injected' }
  h.staleError = null
})

async function mounted({ etc = 'same-origin', panel = false } = {}) {
  h.switchChain = vi.fn()
  h.switchChainAsync = vi.fn(async () => {})
  buildAs(readManifest('classic'), 61)
  vi.stubEnv('VITE_RPC_URL_ETC', etc)
  const same = await import('../../config/sameOriginRpc')
  await import('../../config/networks')
  // What `wagmi.js` does for each chain it registers; the wagmi layer is mocked here.
  same.walletRpcUrl(61, 'https://etc.etcdesktop.com')
  const { WalletProvider } = await import('../../contexts/WalletContext.jsx')
  const { useWallet } = await import('../../hooks/useWalletManagement')
  const { useDisclosedSwitchChain } = await import('../../lib/network/useDisclosedSwitchChain')
  const { default: WalletSwitchConsent } = await import('../../components/network/WalletSwitchConsent')
  const consent = await import('../../lib/network/switchConsent')
  const { default: WalletRpcDisclosure } = await import('../../components/network/WalletRpcDisclosure')
  const sink = { consent, underneath: [] }
  const Probe = () => {
    sink.wallet = useWallet()
    sink.hook = useDisclosedSwitchChain()
    sink.other = useDisclosedSwitchChain()
    return null
  }
  render(
    <WalletProvider>
      <Probe />
      <button type="button" onClick={() => sink.hook.switchChain({ chainId: 61 })}>
        Trigger
      </button>
      <button type="button">Behind</button>
      {panel && <WalletRpcDisclosure chainId={61} />}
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
  'WalletContext.switchNetwork': (sink) => () => sink.wallet.switchNetwork(61),
  'the hook, async': (sink) => () => sink.hook.switchChainAsync({ chainId: 61 }),
}

describe.each(Object.keys(callers))('a switch to the bundle network through %s', (name) => {
  it('asks the wallet nothing until the member has read the host and continued', async () => {
    const sink = await mounted()
    const done = start(callers[name](sink))
    await waitFor(() => expect(dialog()).not.toBeNull())
    expect(dialog()).toHaveTextContent(SAID)
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    press('Continue')
    expect((await done).error).toBeUndefined()
    expect(h.switchChainAsync.mock.calls).toEqual([[{ chainId: 61 }]])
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
    await act(async () => sink.hook.switchChain({ chainId: 61 }, options))
    expect(h.switchChain).not.toHaveBeenCalled()
    await act(async () => press('Continue'))
    expect(h.switchChainAsync.mock.calls).toEqual([[{ chainId: 61 }]])
    // Told once: the same network is not asked about again on this page.
    await act(async () => sink.hook.switchChain({ chainId: 61 }))
    expect(dialog()).toBeNull()
    expect(h.switchChainAsync).toHaveBeenCalledTimes(2)
    expect(h.switchChain).not.toHaveBeenCalled()
  })

  it('reports a cancel the way a wallet refusal is reported', async () => {
    const sink = await mounted()
    const options = { onError: vi.fn(), onSettled: vi.fn() }
    await act(async () => sink.hook.switchChain({ chainId: 61 }, options))
    await act(async () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }))
    expect(h.switchChain).not.toHaveBeenCalled()
    expect(options.onError.mock.calls[0][0].code).toBe(4001)
    expect(options.onSettled).toHaveBeenCalledTimes(1)
  })
})

describe('a wallet left on another network', () => {
  afterEach(() => {
    h.walletChainId = 61
  })

  it('is asked to move to the bundle network, and told the host first', async () => {
    h.walletChainId = 1
    await mounted()
    await waitFor(() => expect(dialog()).not.toBeNull(), { timeout: 3000 })
    expect(dialog()).toHaveTextContent(SAID)
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    await act(async () => press('Cancel'))
  })

  it('and never to move anywhere else', async () => {
    const sink = await mounted()
    const refused = await sink.hook.switchChainAsync({ chainId: 63 }).catch((error) => error)
    expect(refused.message).toBe(
      'This network switch is for Ethereum Classic Mordor. This app serves only Ethereum Classic. Use the app for Ethereum Classic Mordor.',
    )
    await expect(sink.wallet.switchNetwork(63)).rejects.toThrow(/serves only Ethereum Classic/)
    expect(h.switchChain).not.toHaveBeenCalled()
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    expect(dialog()).toBeNull()
  })
})

describe('where nothing would be handed to the wallet', () => {
  it('a build with an RPC URL of its own: no question', async () => {
    const sink = await mounted({ etc: 'https://node.example' })
    await act(async () => sink.hook.switchChain({ chainId: 61 }))
    expect(h.switchChain.mock.calls).toEqual([[{ chainId: 61 }]])
    expect(dialog()).toBeNull()
  })
})

const trigger = () => screen.getByRole('button', { name: 'Trigger' })
const button = (name) => screen.getByRole('button', { name })
const keyOn = (node, key, extra = {}) => act(async () => void fireEvent.keyDown(node, { key, ...extra }))

/** Press the control a member would press, and wait for the question. */
async function asked(options) {
  const sink = await mounted(options)
  await act(async () => {
    trigger().focus()
    fireEvent.click(trigger())
  })
  await waitFor(() => expect(dialog()).not.toBeNull())
  return sink
}

describe('the dialog is modal to the keyboard', () => {
  it('has a name, a description, and focus on Continue', async () => {
    await asked()
    expect(dialog()).toHaveAccessibleName(/switch your wallet.s network/i)
    expect(dialog()).toHaveAccessibleDescription(SAID)
    expect(dialog()).toHaveAttribute('aria-modal', 'true')
    expect(document.activeElement).toBe(button('Continue'))
  })

  it('has no axe violations', async () => {
    await asked()
    expect(await axe(document.querySelector('.wallet-switch-consent'))).toHaveNoViolations()
  })

  it('keeps Tab and Shift+Tab inside, from inside and from the page', async () => {
    await asked()
    await keyOn(document.activeElement, 'Tab')
    expect(document.activeElement).toBe(button('Cancel'))
    await keyOn(document.activeElement, 'Tab')
    expect(document.activeElement).toBe(button('Continue'))
    await keyOn(document.activeElement, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(button('Cancel'))
    await act(async () => document.activeElement.blur())
    await keyOn(document.body, 'Tab')
    expect(document.activeElement).toBe(button('Cancel'))
    await act(async () => document.activeElement.blur())
    await keyOn(document.body, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(button('Continue'))
  })

  it('cancels on Escape with focus on the page, and no modal underneath hears it', async () => {
    const heard = vi.fn()
    // One of each kind the app has: bubbling, and capturing (the sheets), both added first.
    document.addEventListener('keydown', heard)
    document.addEventListener('keydown', heard, true)
    await asked()
    await act(async () => document.activeElement.blur())
    await keyOn(document.body, 'Escape')
    expect(dialog()).toBeNull()
    expect(heard).not.toHaveBeenCalled()
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    await keyOn(document.body, 'Escape')
    expect(heard).toHaveBeenCalledTimes(2)
    document.removeEventListener('keydown', heard)
    document.removeEventListener('keydown', heard, true)
  })

  it.each(['Cancel', 'Continue'])('returns focus to what opened it after %s', async (answer) => {
    await asked()
    await act(async () => press(answer))
    expect(document.activeElement).toBe(trigger())
  })

  it('makes the page behind inert while open, and only then', async () => {
    const already = document.body.appendChild(document.createElement('div'))
    already.setAttribute('inert', '')
    await asked()
    const page = trigger().closest('body > *')
    expect(page).toHaveAttribute('inert')
    expect(document.querySelector('.wallet-switch-consent')).not.toHaveAttribute('inert')
    await act(async () => press('Cancel'))
    expect(page).not.toHaveAttribute('inert')
    expect(already).toHaveAttribute('inert')
    already.remove()
  })

  it.each(['mousedown', 'pointerdown', 'touchstart', 'click'])(
    'a %s on the dialog is not an outside press to what is underneath',
    async (type) => {
      const outside = vi.fn()
      document.addEventListener(type, outside)
      await asked()
      outside.mockClear()
      await act(async () => {
        const backdrop = document.querySelector('.wallet-switch-consent')
        backdrop.dispatchEvent(new Event(type, { bubbles: true }))
      })
      expect(outside).not.toHaveBeenCalled()
      document.removeEventListener(type, outside)
    },
  )
})

const outcome = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error }),
  )

/** Two callers in one act: overlapping `act` calls corrupt React's queue. */
async function both(sink) {
  const done = []
  await act(async () => {
    done.push(outcome(sink.hook.switchChainAsync({ chainId: 61 })))
    done.push(outcome(sink.other.switchChainAsync({ chainId: 61 })))
  })
  return done
}

describe('one network, one wallet request', () => {
  /** A wallet that has not answered yet. */
  const pending = () => {
    const wallet = {}
    h.switchChainAsync.mockImplementation(
      () => new Promise((resolve, reject) => Object.assign(wallet, { resolve, reject })),
    )
    return wallet
  }

  it('joins a second caller while the question is open and while the wallet is asked', async () => {
    const sink = await mounted()
    const wallet = pending()
    const [first, second] = await both(sink)
    await waitFor(() => expect(dialog()).not.toBeNull())
    await act(async () => press('Continue'))
    const onSuccess = vi.fn()
    await act(async () => sink.other.switchChain({ chainId: 61 }, { onSuccess }))
    expect(h.switchChainAsync).toHaveBeenCalledTimes(1)
    expect(h.switchChain).not.toHaveBeenCalled()
    await act(async () => wallet.resolve('switched'))
    expect(await first).toEqual({ value: 'switched' })
    expect(await second).toEqual({ value: 'switched' })
    expect(onSuccess).toHaveBeenCalledWith('switched', { chainId: 61 })
    // Over: the next call is its own request.
    await act(async () => void sink.hook.switchChainAsync({ chainId: 61 }))
    expect(h.switchChainAsync).toHaveBeenCalledTimes(2)
    await act(async () => wallet.resolve())
  })

  it('gives every joined caller the wallet refusal', async () => {
    const sink = await mounted()
    const wallet = pending()
    const [first, second] = await both(sink)
    await waitFor(() => expect(dialog()).not.toBeNull())
    await act(async () => press('Continue'))
    const refusal = new Error('refused')
    await act(async () => wallet.reject(refusal))
    expect((await first).error).toBe(refusal)
    expect((await second).error).toBe(refusal)
  })
})

/**
 * A passkey session makes `WalletContext` import these two lazily, and nothing in a test awaits
 * that. Left in flight, the import finishes after `restoreBuild()` has dropped the tenant mock and
 * puts the default tenant's configuration into the NEXT test's module cache, where a "same-origin"
 * build of eleven networks stops at load. Importing the same specifiers joins the pending load.
 */
async function passkeyImportsSettled() {
  await act(async () => {
    await Promise.all([import('../../lib/passkey/prfKeys'), import('../../lib/passkey/credentials')])
  })
}

describe('a passkey session has no wallet to hand a host to', () => {
  it.each([
    ['id', { id: 'fairwinsPasskey' }],
    ['type', { id: 'x', type: 'passkey' }],
  ])('asks nothing, by connector %s, and says nothing about a wallet', async (_, connector) => {
    h.connector = connector
    const sink = await mounted({ panel: true })
    await act(async () => sink.hook.switchChain({ chainId: 61 }))
    await act(async () => void sink.hook.switchChainAsync({ chainId: 61 }))
    expect(dialog()).toBeNull()
    expect(h.switchChain.mock.calls).toEqual([[{ chainId: 61 }]])
    expect(h.switchChainAsync.mock.calls).toEqual([[{ chainId: 61 }]])
    expect(screen.queryByText(SAID)).toBeNull()
    await passkeyImportsSettled()
  })

  it('a wallet session is still told beside the offer', async () => {
    await mounted({ panel: true })
    expect(screen.getByText(SAID)).toBeInTheDocument()
  })
})

describe('a cancel leaves no earlier failure on screen', () => {
  it('through the hook', async () => {
    h.staleError = new Error('an earlier failure')
    const sink = await mounted()
    expect(sink.hook.error).toBe(h.staleError)
    await act(async () => sink.hook.switchChain({ chainId: 61 }))
    expect(dialog()).not.toBeNull()
    await act(async () => press('Cancel'))
    expect(sink.hook.error).toBeNull()
  })
})

describe('the app lock', () => {
  it('cancels a pending question and refuses new ones until released', async () => {
    const sink = await mounted()
    let done
    await act(async () => {
      done = outcome(sink.hook.switchChainAsync({ chainId: 61 }))
    })
    let release
    await act(async () => {
      release = sink.consent.holdSwitchConsent()
    })
    expect(dialog()).toBeNull()
    expect((await done).error.code).toBe(4001)
    let during
    await act(async () => {
      during = outcome(sink.hook.switchChainAsync({ chainId: 61 }))
    })
    expect((await during).error.code).toBe(4001)
    expect(dialog()).toBeNull()
    expect(h.switchChainAsync).not.toHaveBeenCalled()
    await act(async () => release())
    await act(async () => void outcome(sink.hook.switchChainAsync({ chainId: 61 })))
    expect(dialog()).not.toBeNull()
    await act(async () => press('Cancel'))
  })
})
