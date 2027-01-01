// Spec 128 (FR-010) — Trezor is hidden in the edition until the member turns it on.
//
// Trezor is a third party's website, so what matters is the REQUEST, not only what is drawn. The
// SDK stand-in below records when its module is evaluated, and does what the real one does to the
// page: an iframe, and a window. While Trezor is off none of the three may happen; the "on" cases
// prove the recorder would have seen it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const OWNER = '0x1111111111111111111111111111111111111111'
const HW = '0xAaA0000000000000000000000000000000000001'
const PATH = "m/44'/60'/0'/0/0"
const ENTRY = { address: HW, vendor: 'trezor', path: PATH, label: 'Cold', addedAt: 1 }
const SAVED_KEY = `fw_user_${OWNER}_hardware_accounts`
const OFF_TEXT = 'Trezor is turned off on this device. Turn it on to sign with this account.'

const wallet = vi.hoisted(() => ({ current: null }))
vi.mock('../../hooks', () => ({ useWallet: () => wallet.current }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => wallet.current }))
vi.mock('../../hooks/useWeb3', () => ({
  useWeb3: () => ({ account: wallet.current.address, chainId: wallet.current.chainId, signer: null }),
}))
vi.mock('../../hooks/useAddressBook', () => ({
  useAddressBook: () => ({ findByAddress: () => null, addContact: () => {}, updateContact: () => {} }),
}))
vi.mock('../../hooks/useVaultProposals', () => ({ useVaultProposals: () => ({ queue: [], loading: false }) }))

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

let sdk
let evaluated // how many times the SDK module was loaded
let openSpy

const iframes = () => document.querySelectorAll('iframe').length

function touchPage() {
  if (!document.getElementById('trezorconnect')) {
    const frame = document.createElement('iframe')
    frame.id = 'trezorconnect'
    document.body.appendChild(frame)
  }
  window.open('https://connect.trezor.io/9/popup.html', 'modal')
}

function expectNothingAsked() {
  expect(evaluated).toBe(0)
  expect(sdk.init).not.toHaveBeenCalled()
  expect(openSpy).not.toHaveBeenCalled()
  expect(iframes()).toBe(0)
}

function build(manifest, chainId) {
  wallet.current = { address: OWNER, chainId }
  buildAs(manifest, chainId)
  vi.doMock('@trezor/connect-web', () => {
    evaluated += 1
    return { default: sdk }
  })
}

const stored = (value) => localStorage.setItem('fw_global_prefs', JSON.stringify({ trezor_enabled: value }))
const save = (entry = ENTRY) =>
  localStorage.setItem(SAVED_KEY, JSON.stringify({ [entry.address.toLowerCase()]: entry }))

beforeEach(() => {
  localStorage.clear()
  evaluated = 0
  openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
  sdk = {
    init: vi.fn(async () => {}),
    cancel: vi.fn(),
    dispose: vi.fn(async () => document.getElementById('trezorconnect')?.remove()),
    ethereumGetAddress: vi.fn(async () => {
      touchPage()
      return { success: true, payload: { address: HW } }
    }),
    ethereumSignMessage: vi.fn(async () => ({ success: true, payload: { signature: 'ab' } })),
  }
})

afterEach(() => {
  cleanup()
  document.getElementById('trezorconnect')?.remove()
  delete window.__fwHardwareTestAdapter__
  for (const id of ['@trezor/connect-web', '../../lib/hardware/ledgerAdapter', '../../lib/hardware/sigilAdapter']) {
    vi.doUnmock(id)
  }
  vi.restoreAllMocks()
  restoreBuild()
})

describe.each([61, 63])('classic on chain %i, Trezor not turned on', (chainId) => {
  beforeEach(() => build(CLASSIC, chainId))

  it('the seam refuses before the SDK, the test seam or any page change', async () => {
    const { connectHardware } = await import('../../lib/hardware/adapters')
    window.__fwHardwareTestAdapter__ = vi.fn()
    await expect(connectHardware('trezor')).rejects.toMatchObject({ code: 'vendor-turned-off', vendor: 'trezor' })
    expect(window.__fwHardwareTestAdapter__).not.toHaveBeenCalled()
    expectNothingAsked()
  })

  it('reconnecting a saved account asks Trezor nothing', async () => {
    const { connectHardwareAccount } = await import('../../lib/hardware/connectAccount')
    await expect(connectHardwareAccount({ entry: ENTRY, chainId })).rejects.toMatchObject({ code: 'vendor-turned-off' })
    expectNothingAsked()
  })

  it('the console connects no Trezor, and says where to turn it on', async () => {
    save()
    const { AdminActingProvider } = await import('../../components/admin/adminActing/AdminActingProvider')
      .then((m) => ({ AdminActingProvider: m.AdminActingProvider ?? m.default }))
    const { AdminActingContext } = await import('../../components/admin/adminActing/AdminActingContext')
    const { default: AdminActingBar } = await import('../../components/admin/adminActing/AdminActingBar')
    let acting
    render(
      <MemoryRouter>
        <AdminActingProvider>
          <AdminActingContext.Consumer>
            {(value) => {
              acting = value
              return <AdminActingBar acting={value} />
            }}
          </AdminActingContext.Consumer>
        </AdminActingProvider>
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: /connect trezor/i })).toBeNull()
    expect(screen.getByText(new RegExp(OFF_TEXT))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /off chain/i })).toHaveAttribute('href', '/wallet?tab=custody#custody-offchain')

    await act(async () => expect(await acting.connectDevice(ENTRY)).toBe(false))
    expect(acting.deviceState.error.code).toBe('vendor-turned-off')
    expectNothingAsked()
  })

  it('Ledger and Sigil still reach their adapters', async () => {
    const connectLedger = vi.fn(async () => 'ledger-session')
    const connectSigil = vi.fn(async () => 'sigil-session')
    vi.doMock('../../lib/hardware/ledgerAdapter', () => ({ connectLedger }))
    vi.doMock('../../lib/hardware/sigilAdapter', () => ({ connectSigil }))
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { hid: {} }))
    try {
      const { connectHardware } = await import('../../lib/hardware/adapters')
      await expect(connectHardware('ledger')).resolves.toBe('ledger-session')
      await expect(connectHardware('sigil')).resolves.toBe('sigil-session')
    } finally {
      vi.unstubAllGlobals()
    }
    expectNothingAsked()
  })

  it('Off chain keeps the saved account, says why it cannot sign, and offers the switch', async () => {
    save()
    const { default: Section } = await import('../../components/custody/HardwareWalletSection')
    render(<Section />)
    const row = screen.getByTestId(`hw-account-${HW.toLowerCase()}`)
    expect(within(row).getByText('Cold')).toBeInTheDocument()
    expect(within(row).getByText(OFF_TEXT)).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('hw-add'))
    expect(screen.queryByTestId('hw-vendor-trezor')).toBeNull()
    expect(screen.getByTestId('hw-vendor-ledger')).toBeInTheDocument()
    expect(screen.getByTestId('hw-vendor-sigil')).toBeInTheDocument()

    const toggle = screen.getByTestId('hw-trezor-toggle')
    expect(toggle).not.toBeChecked()
    expect(toggle).toHaveAccessibleDescription(
      /connect\.trezor\.io.*site’s address and support email.*internet address and what you ask it to sign.*Ledger and Sigil do not use a website/,
    )
    fireEvent.click(toggle)
    expect(toggle).toBeChecked()
    expect(within(row).queryByText(OFF_TEXT)).toBeNull()
    expect(screen.getByTestId('hw-vendor-trezor')).toBeInTheDocument()
    expectNothingAsked() // turning it on contacts nobody either
  })

  it('offers the switch with no wallet connected', async () => {
    wallet.current = { address: null, chainId: null }
    const { default: Section } = await import('../../components/custody/HardwareWalletSection')
    render(<Section />)
    expect(screen.getByTestId('hw-trezor-toggle')).toBeInTheDocument()
    expect(screen.queryByTestId('hw-add')).toBeNull()
  })

  it('names Trezor in no text that offers hardware wallets, and search still finds the switch', async () => {
    const { NAV_DESTINATIONS } = await import('../../config/navSearchIndex')
    const card = NAV_DESTINATIONS.find((d) => d.id === 'custody-offchain')
    expect(card.summary).toBe('Cold storage: add and use Ledger or Sigil accounts.')
    expect(card.keywords).toContain('trezor')

    const { default: AccountAddSheet } = await import('../../components/account/AccountAddSheet')
    render(<MemoryRouter><AccountAddSheet open onClose={() => {}} /></MemoryRouter>)
    expect(document.body).toHaveTextContent('Cold storage with a hardware wallet')
    expect(document.body.textContent).not.toContain('Trezor')
    cleanup()

    const { default: LandingPage } = await import('../../components/LandingPage')
    render(<MemoryRouter><LandingPage /></MemoryRouter>)
    expect(document.body).toHaveTextContent('Use hardware wallet accounts beside your vaults.')
    expect(document.body.textContent).not.toContain('Trezor')
  })
})

describe('classic, Trezor turned on', () => {
  beforeEach(() => {
    build(CLASSIC, 61)
    stored(true)
  })

  it('loads the SDK once, when a device is asked for and not before', async () => {
    const { connectHardware } = await import('../../lib/hardware/adapters')
    expectNothingAsked()
    const session = await connectHardware('trezor')
    await expect(session.getAddress(PATH)).resolves.toEqual({ address: HW })
    await session.signPersonalMessage(PATH, new Uint8Array([1]))
    expect(evaluated).toBe(1)
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(openSpy).toHaveBeenCalledTimes(1)
    expect(iframes()).toBe(1)
  })

  it('a session opened while on asks nothing once it is off, and the frame is gone', async () => {
    const { connectHardware } = await import('../../lib/hardware/adapters')
    const { setTrezorOn } = await import('../../lib/hardware/trezorOptIn')
    const session = await connectHardware('trezor')
    await session.getAddress(PATH)
    expect(iframes()).toBe(1)

    expect(setTrezorOn(false)).toBe(true)
    await waitFor(() => expect(iframes()).toBe(0))
    expect(sdk.dispose).toHaveBeenCalledTimes(1)
    await expect(session.getAddress(PATH)).rejects.toMatchObject({ code: 'vendor-turned-off' })
    await expect(session.signPersonalMessage(PATH, new Uint8Array([1]))).rejects.toMatchObject({ code: 'vendor-turned-off' })
    expect(sdk.ethereumGetAddress).toHaveBeenCalledTimes(1)
    expect(sdk.ethereumSignMessage).not.toHaveBeenCalled()

    // On again: the same session works, on an SDK started afresh.
    setTrezorOn(true)
    await expect(session.getAddress(PATH)).resolves.toEqual({ address: HW })
    expect(sdk.init).toHaveBeenCalledTimes(2)
  })

  it('a call waiting when it is turned off ends, and is cancelled before the SDK is disposed', async () => {
    const { connectHardware } = await import('../../lib/hardware/adapters')
    const { setTrezorOn } = await import('../../lib/hardware/trezorOptIn')
    const session = await connectHardware('trezor')
    let end
    sdk.ethereumSignMessage.mockReturnValue(new Promise((r) => { end = r }))
    sdk.cancel.mockImplementation(() => end({ success: false, payload: { code: 'Method_Interrupted' } }))
    const signing = session.signPersonalMessage(PATH, new Uint8Array([1]))
    await vi.waitFor(() => expect(sdk.ethereumSignMessage).toHaveBeenCalled())

    setTrezorOn(false)
    await expect(signing).rejects.toMatchObject({ code: 'vendor-turned-off' })
    await vi.waitFor(() => expect(sdk.dispose).toHaveBeenCalledTimes(1))
    expect(sdk.cancel.mock.invocationCallOrder[0]).toBeLessThan(sdk.dispose.mock.invocationCallOrder[0])
  })
})

describe('classic, acting as a saved Trezor account', () => {
  async function mount() {
    build(CLASSIC, 61)
    save()
    const { CustodyProvider } = await import('../../contexts/CustodyContext.jsx')
    const { CustodyContext } = await import('../../contexts/CustodyContext')
    const { WalletContext } = await import('../../contexts/WalletContext')
    const { default: SignerRequestHost } = await import('../../components/account/SignerRequestHost')
    const view = {}
    render(
      <WalletContext.Provider value={wallet.current}>
        <CustodyProvider>
          <CustodyContext.Consumer>{(value) => { view.custody = value; return null }}</CustodyContext.Consumer>
          <SignerRequestHost />
        </CustodyProvider>
      </WalletContext.Provider>,
    )
    act(() => view.custody.operateAsHardware({ address: HW, vendor: 'trezor' }))
    return view
  }

  it('turning it on from the signing dialog continues the waiting action', async () => {
    const view = await mount()
    let pending
    act(() => { pending = view.custody.requestActingSigner() })
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(OFF_TEXT)
    expect(dialog).toHaveTextContent('connect.trezor.io')
    expect(within(dialog).queryByRole('button', { name: 'Connect' })).toBeNull()
    expectNothingAsked()

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on Trezor and connect' }))
      await expect(pending).resolves.toMatchObject({ address: HW, vendor: 'trezor' })
    })
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem('fw_global_prefs')).trezor_enabled).toBe(true)

    // Off again: the signer in memory is dropped, so the next action asks instead of failing.
    const { setTrezorOn } = await import('../../lib/hardware/trezorOptIn')
    expect(view.custody.hardwareSigner).not.toBeNull()
    act(() => { setTrezorOn(false) })
    expect(view.custody.hardwareSigner).toBeNull()
    expect(view.custody.active).toMatchObject({ mode: 'hardware', address: HW })
  })

  it('a browser that does not keep the setting leaves Trezor off, and says so', async () => {
    const view = await mount()
    act(() => { view.custody.requestActingSigner().catch(() => {}) })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Turn on Trezor and connect' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(/did not save the setting, so Trezor is still off/)
    expectNothingAsked()
  })
})

describe('the stored choice', () => {
  beforeEach(() => build(CLASSIC, 61))

  it('is off by default, and only a literal true turns it on', async () => {
    const { isTrezorOn } = await import('../../lib/hardware/trezorOptIn')
    expect(isTrezorOn()).toBe(false)
    for (const junk of ['true', 1, {}, [], null, false]) {
      stored(junk)
      expect(isTrezorOn(), JSON.stringify(junk)).toBe(false)
    }
    stored(true)
    expect(isTrezorOn()).toBe(true)
  })

  it('belongs to the device: no account key, and not in the backup', async () => {
    const { setTrezorOn, TREZOR_PREF_KEY } = await import('../../lib/hardware/trezorOptIn')
    expect(setTrezorOn(true)).toBe(true)
    expect(Object.keys(localStorage)).toEqual(['fw_global_prefs'])
    const registry = readFileSync(resolve(process.cwd(), 'src/lib/backup/syncedObjects.js'), 'utf-8')
    expect(registry).not.toMatch(/trezor/i)
    expect(registry).not.toContain(TREZOR_PREF_KEY)
  })

  it('reports a change made in another tab', async () => {
    const { subscribeTrezor } = await import('../../lib/hardware/trezorOptIn')
    const heard = vi.fn()
    const stop = subscribeTrezor(heard)
    window.dispatchEvent(new StorageEvent('storage', { key: 'fw_global_prefs' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'something_else' }))
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
  })

  it('the setting says so when the browser does not keep it', async () => {
    const { default: TrezorSetting } = await import('../../components/custody/TrezorSetting')
    render(<TrezorSetting />)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    fireEvent.click(screen.getByTestId('hw-trezor-toggle'))
    expect(screen.getByRole('alert')).toHaveTextContent('so Trezor is still off')
    expect(screen.getByTestId('hw-trezor-toggle')).not.toBeChecked()
  })
})

describe('the default tenant is unchanged', () => {
  beforeEach(() => {
    build(FAIRWINS, 137)
    stored(false) // a value left by anything must not matter
    save()
  })

  it('reaches Trezor with nothing turned on', async () => {
    const { connectHardware } = await import('../../lib/hardware/adapters')
    await connectHardware('trezor')
    expect(sdk.init).toHaveBeenCalledTimes(1)
  })

  it('lists the three vendors in order, with no setting and no note', async () => {
    const { default: Section } = await import('../../components/custody/HardwareWalletSection')
    render(<Section />)
    expect(screen.queryByTestId('hw-trezor-setting')).toBeNull()
    expect(screen.queryByText(OFF_TEXT)).toBeNull()
    fireEvent.click(screen.getByTestId('hw-add'))
    expect([...document.querySelectorAll('.hw-vendor-option__name')].map((n) => n.textContent)).toEqual(['Ledger', 'Trezor', 'Sigil'])
  })

  it('keeps its words', async () => {
    const { NAV_DESTINATIONS } = await import('../../config/navSearchIndex')
    expect(NAV_DESTINATIONS.find((d) => d.id === 'custody-offchain').summary).toBe(
      'Cold storage: add and use Ledger or Trezor accounts.',
    )
    const { default: AccountAddSheet } = await import('../../components/account/AccountAddSheet')
    render(<MemoryRouter><AccountAddSheet open onClose={() => {}} /></MemoryRouter>)
    expect(screen.getByText('Cold storage with a Ledger or Trezor — connected in Protect ▸ Off chain.')).toBeInTheDocument()
    cleanup()
    const { default: LandingPage } = await import('../../components/LandingPage')
    render(<MemoryRouter><LandingPage /></MemoryRouter>)
    expect(
      screen.getByText(
        'Use Ledger and Trezor accounts beside your vaults. Every signature is confirmed on the device, and the platform stores only the public address and derivation path.',
      ),
    ).toBeInTheDocument()
    cleanup()
    const { default: AdminActingBar } = await import('../../components/admin/adminActing/AdminActingBar')
    render(<MemoryRouter><AdminActingBar acting={{ hardwareEntries: [], deviceState: {} }} /></MemoryRouter>)
    expect(document.body).toHaveTextContent(
      'To sign with a Ledger or Trezor directly, add it under Protect ▸ Off chain first.',
    )
  })
})
