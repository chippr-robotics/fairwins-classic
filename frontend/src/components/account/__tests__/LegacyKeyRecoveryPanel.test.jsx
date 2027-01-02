/**
 * Legacy key & word-list recovery panel (Recovery section, spec 062).
 *
 * Covers: session gating, the guided flow ending at SAVED (recovery completes
 * with no transfer), the audit call on save, the optional save-to-address-book
 * upsert, the optional all-asset sweep (balances → per-asset outcomes, partial
 * failure), and the stored-key list (unlock-to-move + remove). The recovery
 * library, address book, and audit source are mocked so the test drives the
 * component's orchestration; their internals are covered in their own suites.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'vitest-axe'
import { __resetRuntimeForTests } from '../../../lib/native/runtime'

const mockWallet = {
  address: '0x' + 'a'.repeat(40), // passkey smart account → suggested destination
  provider: {},
  loginMethod: 'passkey',
  chainId: 137,
  isConnected: true,
}
vi.mock('../../../hooks/useWalletManagement', () => ({ useWallet: () => mockWallet }))

// The rest of the module is the real one: code under test reaches `config/contracts` and the
// backup registry, which read more of it than this suite replaces (spec 128).
vi.mock('../../../config/networks', async (importOriginal) => ({
  ...(await importOriginal()),
  getNetwork: () => ({ name: 'Polygon', nativeCurrency: { symbol: 'MATIC' }, explorer: { baseUrl: 'https://polygonscan.com' } }),
  // The panel pulls in connectors/passkey (readSession), which resolves a passkey session's
  // chain from the build's home network (issue #1286).
  getCurrentChainId: () => 137,
}))

vi.mock('../../ui/AddressInput', () => ({
  default: ({ id, value, onChange, label }) => <input aria-label={label} id={id} value={value} onChange={onChange} />,
}))
vi.mock('../../ui/AddressBookButton', () => ({ default: () => <button type="button">Book</button> }))

// Address book hook — controlled.
const book = vi.hoisted(() => ({ findByAddress: vi.fn(), addContact: vi.fn(), updateContact: vi.fn() }))
vi.mock('../../../hooks/useAddressBook', () => ({ useAddressBook: () => book }))

// Audit source — spy.
const audit = vi.hoisted(() => ({ captureLegacyRecovery: vi.fn() }))
vi.mock('../../../data/ledger/sources/legacyRecoverySource', () => ({ captureLegacyRecovery: audit.captureLegacyRecovery }))

// Recovery library — fully controlled per test.
const lib = vi.hoisted(() => ({
  classifySecret: vi.fn(),
  encryptLegacySecret: vi.fn(),
  encryptLegacySecretWithPasskey: vi.fn(),
  decryptLegacySecret: vi.fn(),
  decryptLegacySecretWithPasskey: vi.fn(),
  quoteAllAssets: vi.fn(),
  sweepAllAssets: vi.fn(),
  store: new Map(),
}))
vi.mock('../../../lib/recovery/legacyKeys', () => ({
  classifySecret: lib.classifySecret,
  encryptLegacySecret: lib.encryptLegacySecret,
  encryptLegacySecretWithPasskey: lib.encryptLegacySecretWithPasskey,
  decryptLegacySecret: lib.decryptLegacySecret,
  decryptLegacySecretWithPasskey: lib.decryptLegacySecretWithPasskey,
  quoteAllAssets: lib.quoteAllAssets,
  sweepAllAssets: lib.sweepAllAssets,
  legacyKeyVault: () => ({
    list: () => Array.from(lib.store.values()).sort((a, b) => (b.importedAt || 0) - (a.importedAt || 0)),
    get: (a) => lib.store.get(String(a).toLowerCase()) ?? null,
    has: (a) => lib.store.has(String(a).toLowerCase()),
    set: (e) => lib.store.set(String(e.address).toLowerCase(), e),
    delete: (a) => lib.store.delete(String(a).toLowerCase()),
  }),
}))

import LegacyKeyRecoveryPanel from '../LegacyKeyRecoveryPanel'

/** A quote as the library answers it. `fee: null` is an asset the network gave no usable fee for. */
const quoteOf = (...rows) => {
  const holdings = rows.map(([symbol, balance, fee]) => ({
    asset: { id: symbol, symbol, kind: symbol === 'MATIC' ? 'native' : 'erc20', decimals: symbol === 'USDC' ? 6 : 18 },
    balance, fee, feeLimit: fee == null ? null : (fee * 3n) / 2n,
  }))
  return {
    from: LEGACY_ADDR, holdings, unread: [], hasNative: rows.some(([symbol]) => symbol === 'MATIC'),
    networkFee: holdings.reduce((sum, h) => sum + (h.fee ?? 0n), 0n),
    networkFeeLimit: holdings.reduce((sum, h) => sum + (h.feeLimit ?? 0n), 0n),
  }
}

const LEGACY_ADDR = '0x' + 'f'.repeat(40)
const DEST = mockWallet.address

beforeEach(() => {
  lib.store.clear()
  vi.clearAllMocks()
  lib.classifySecret.mockReturnValue({ kind: 'empty' })
})

async function importToSaved(user, kind = 'privateKey') {
  await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
  await user.click(screen.getByRole('button', { name: 'Get started' }))
  lib.classifySecret.mockReturnValue({ kind, address: LEGACY_ADDR, secret: '0xkey' })
  await user.type(screen.getByLabelText('Private key or recovery word list'), '0xkey')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await user.type(screen.getByLabelText('Passphrase'), 'longenough')
  await user.type(screen.getByLabelText('Confirm passphrase'), 'longenough')
  await user.click(screen.getByRole('button', { name: 'Encrypt & save' }))
  await screen.findByTestId('lkr-saved')
}

// The panel is a COLLAPSED accordion section on the Recovery tab, so tests open
// the section first — the same order a member does it in. (jsdom does not
// enforce `inert`, so skipping the expand would pass here and fail in a browser.)
function renderPanel(props = {}) {
  const utils = render(<LegacyKeyRecoveryPanel {...props} />)
  fireEvent.click(screen.getByRole('button', { name: /legacy key & word-list recovery/i }))
  return utils
}

describe('LegacyKeyRecoveryPanel', () => {
  it('renders nothing when disconnected', () => {
    mockWallet.isConnected = false
    const { container } = render(<LegacyKeyRecoveryPanel />)
    expect(container).toBeEmptyDOMElement()
    mockWallet.isConnected = true
  })

  it('completes recovery at SAVED without any transfer, and writes the audit record', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, kind: 'privateKey', address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    renderPanel()
    await importToSaved(user)

    // Recovery is complete on its own — the SAVED screen, no transfer required.
    expect(screen.getByTestId('lkr-saved')).toHaveTextContent(/stored encrypted/i)
    expect(lib.encryptLegacySecret).toHaveBeenCalledWith(expect.objectContaining({ passphrase: 'longenough' }))
    // Audit written with address + type, never a secret.
    expect(audit.captureLegacyRecovery).toHaveBeenCalledWith(
      DEST, 137, { recoveredAddress: LEGACY_ADDR, source: 'privateKey' }
    )
    // Closing here (Done) leaves recovery complete without moving funds.
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })

  it('protects the key with biometrics (no passphrase) when a passkey is available', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecretWithPasskey.mockResolvedValue({ v: 2, protection: 'passkey', address: LEGACY_ADDR, credentialId: 'cred-1', importedAt: 1, ct: 'x' })
    // deps.readSession makes a passkey credential available → biometric-first.
    render(<LegacyKeyRecoveryPanel deps={{ readSession: () => ({ credentialId: 'cred-1' }) }} />)
    await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    lib.classifySecret.mockReturnValue({ kind: 'privateKey', address: LEGACY_ADDR, secret: '0xkey' })
    await user.type(screen.getByLabelText('Private key or recovery word list'), '0xkey')
    await user.click(screen.getByRole('button', { name: 'Continue' }))

    // Biometric step: no passphrase fields, a "Protect with biometrics" action.
    expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Protect with biometrics' }))
    await waitFor(() =>
      expect(lib.encryptLegacySecretWithPasskey).toHaveBeenCalledWith(expect.objectContaining({ credentialId: 'cred-1' }))
    )
    expect(lib.encryptLegacySecret).not.toHaveBeenCalled()
    expect(await screen.findByTestId('lkr-saved')).toBeInTheDocument()
  })

  it('goes straight to the passphrase in the iOS app, where a passkey cannot protect the key', async () => {
    vi.stubGlobal('webkit', { messageHandlers: { bridge: {} } })
    __resetRuntimeForTests()
    try {
      const user = userEvent.setup()
      render(<LegacyKeyRecoveryPanel deps={{ readSession: () => ({ credentialId: 'cred-1' }) }} />)
      await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
      await user.click(screen.getByRole('button', { name: 'Get started' }))
      lib.classifySecret.mockReturnValue({ kind: 'privateKey', address: LEGACY_ADDR, secret: '0xkey' })
      await user.type(screen.getByLabelText('Private key or recovery word list'), '0xkey')
      await user.click(screen.getByRole('button', { name: 'Continue' }))
      expect(screen.getByLabelText('Passphrase')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /biometrics/i })).toBeNull()
    } finally {
      vi.unstubAllGlobals()
      __resetRuntimeForTests()
    }
  })

  it('lets the member fall back to a passphrase from the biometric step', async () => {
    const user = userEvent.setup()
    render(<LegacyKeyRecoveryPanel deps={{ readSession: () => ({ credentialId: 'cred-1' }) }} />)
    await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    lib.classifySecret.mockReturnValue({ kind: 'privateKey', address: LEGACY_ADDR, secret: '0xkey' })
    await user.type(screen.getByLabelText('Private key or recovery word list'), '0xkey')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Use a passphrase instead' }))
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument()
  })

  it('unlocks a biometric-protected stored key without a passphrase', async () => {
    lib.store.set(LEGACY_ADDR.toLowerCase(), { protection: 'passkey', kind: 'privateKey', address: LEGACY_ADDR, importedAt: 42, credentialId: 'cred-1', ct: 'x' })
    lib.decryptLegacySecretWithPasskey.mockResolvedValue('0xkey')
    lib.quoteAllAssets.mockResolvedValue({ from: LEGACY_ADDR, holdings: [], unread: [], nativeGasReserve: 1n, hasNative: false })
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Move funds' }))
    // No passphrase field — biometric unlock button instead.
    expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Unlock with biometrics' }))
    await waitFor(() => expect(lib.decryptLegacySecretWithPasskey).toHaveBeenCalled())
    expect(await screen.findByLabelText('Destination smart account')).toBeInTheDocument()
  })

  it('suggests BIP-39 completions while typing a word list', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    lib.classifySecret.mockReturnValue({ kind: 'invalid' })
    await user.type(screen.getByLabelText('Private key or recovery word list'), 'legal winner aban')
    // A completion chip for the partial word appears; clicking it completes the word.
    const chip = await screen.findByRole('button', { name: 'abandon' })
    await user.click(chip)
    expect(screen.getByLabelText('Private key or recovery word list')).toHaveValue('legal winner abandon ')
  })

  it('blocks continuing when passphrases do not match', async () => {
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    lib.classifySecret.mockReturnValue({ kind: 'mnemonic', address: LEGACY_ADDR, secret: 'a b c' })
    await user.type(screen.getByLabelText('Private key or recovery word list'), 'a b c')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.type(screen.getByLabelText('Passphrase'), 'longenough')
    await user.type(screen.getByLabelText('Confirm passphrase'), 'different1')
    expect(screen.getByRole('button', { name: 'Encrypt & save' })).toBeDisabled()
    expect(lib.encryptLegacySecret).not.toHaveBeenCalled()
  })

  it('saves the recovered account to the address book (upsert)', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    book.findByAddress.mockReturnValue(null) // not yet in book → addContact
    renderPanel()
    await importToSaved(user)

    await user.click(screen.getByRole('button', { name: 'Save to address book' }))
    expect(book.addContact).toHaveBeenCalledWith(
      expect.objectContaining({ addresses: [expect.objectContaining({ address: LEGACY_ADDR, chainId: 137 })] })
    )
    expect(await screen.findByText(/Saved to your address book/i)).toBeInTheDocument()
  })

  it('moves all supported assets to the smart account and shows per-asset outcomes', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['USDC', 5_000_000n, 1n], ['MATIC', 10n ** 17n, 1n]))
    lib.sweepAllAssets.mockResolvedValue([
      { asset: { symbol: 'USDC' }, status: 'sent', txHash: '0x1' },
      { asset: { symbol: 'MATIC' }, status: 'sent', txHash: '0x2' },
    ])
    renderPanel()
    await importToSaved(user)

    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move funds' }))
    expect(screen.getByLabelText('Destination smart account')).toHaveValue(DEST)
    await user.click(screen.getByRole('button', { name: 'Check balances' }))
    await waitFor(() => expect(screen.getByText('USDC')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Transfer all' }))
    await waitFor(() => expect(lib.sweepAllAssets).toHaveBeenCalledWith(expect.objectContaining({ to: DEST, chainId: 137 })))
    expect(await screen.findByText(/Funds moved to your smart account/i)).toBeInTheDocument()
  })

  it('keeps a partial failure visible instead of declaring success', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['USDC', 5_000_000n, 1n], ['MATIC', 10n ** 17n, 1n]))
    lib.sweepAllAssets.mockResolvedValue([
      { asset: { symbol: 'USDC' }, status: 'failed', error: 'reverted' },
      { asset: { symbol: 'MATIC' }, status: 'sent', txHash: '0x2' },
    ])
    renderPanel()
    await importToSaved(user)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move funds' }))
    await user.click(screen.getByRole('button', { name: 'Check balances' }))
    await waitFor(() => expect(screen.getByText('USDC')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Transfer all' }))
    // Failure is shown; we do NOT advance to the success screen.
    expect(await screen.findByText(/failed — reverted/i)).toBeInTheDocument()
    expect(screen.queryByText(/Funds moved to your smart account/i)).not.toBeInTheDocument()
  })

  it('discloses the estimated fee and blocks transfer when there is no native for gas', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    // Tokens present but zero native ⇒ cannot pay gas ⇒ transfer must be blocked.
    lib.quoteAllAssets.mockResolvedValue({
      from: LEGACY_ADDR,
      holdings: [{ asset: { id: 'usdc', symbol: 'USDC', decimals: 6 }, balance: 5_000_000n }],
      unread: [],
      nativeGasReserve: 0n,
      hasNative: false,
    })
    renderPanel()
    await importToSaved(user)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move funds' }))
    await user.click(screen.getByRole('button', { name: 'Check balances' }))
    await waitFor(() => expect(screen.getByText('USDC')).toBeInTheDocument())
    expect(screen.getByText(/no MATIC to pay network fees/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()
    expect(lib.sweepAllAssets).not.toHaveBeenCalled()
  })

  it('discloses the estimated network fee before signing', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    // 0.03 for the token and 0.02 for the coin: the total is shown, not the coin's fee alone.
    const quoted = quoteOf(['USDC', 5_000_000n, 3n * 10n ** 16n], ['MATIC', 10n ** 18n, 2n * 10n ** 16n])
    lib.quoteAllAssets.mockResolvedValue(quoted)
    lib.sweepAllAssets.mockResolvedValue([])
    renderPanel()
    await importToSaved(user)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move funds' }))
    await user.click(screen.getByRole('button', { name: 'Check balances' }))
    expect(await screen.findByText(/Estimated network fee/i)).toBeInTheDocument()
    expect(screen.getByText(/≈ 0.05 MATIC/)).toBeInTheDocument()
    expect(screen.getByText('Network fee limit').nextSibling).toHaveTextContent('0.075 MATIC')

    // And what was shown is what the sweep is held to.
    await user.click(screen.getByRole('button', { name: 'Transfer all' }))
    await waitFor(() => expect(lib.sweepAllAssets).toHaveBeenCalledWith(expect.objectContaining({ quoted })))
  })

  let panel
  const checkBalances = async (user) => {
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    panel = renderPanel()
    await importToSaved(user)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Move funds' }))
    await user.click(screen.getByRole('button', { name: 'Check balances' }))
  }

  it.each([[true, 'says'], [false, 'does not say']])('with hasL1DataFee %s, %s that the final fee can be above the limit', async (hasL1DataFee) => {
    lib.quoteAllAssets.mockResolvedValue({ ...quoteOf(['MATIC', 10n ** 18n, 2n * 10n ** 16n]), hasL1DataFee })
    await checkBalances(userEvent.setup())
    expect(await screen.findByText('Network fee limit')).toBeInTheDocument()
    const sentence = 'On this network part of the fee is set when the transaction is included, so the final fee can be higher than this limit.'
    expect(screen.queryAllByText(sentence)).toHaveLength(hasL1DataFee ? 1 : 0)
  })

  it('names an asset with no usable fee, and still offers the rest', async () => {
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['USDC', 5_000_000n, null], ['MATIC', 10n ** 18n, 2n * 10n ** 16n]))
    await checkBalances(userEvent.setup())
    expect(await screen.findByText(/No network fee could be worked out for USDC, so nothing will be sent for it\. The token may be refusing the transfer, or the network did not answer\. Check balances again\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeEnabled()
  })

  it('shows no fee figure and offers no transfer when the network gave no fee at all', async () => {
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['USDC', 5_000_000n, null], ['MATIC', 10n ** 18n, null]))
    await checkBalances(userEvent.setup())
    expect(await screen.findByText(/worked out for USDC, MATIC, so nothing will be sent for them\. The destination may not accept the transfer, or the network did not give a usable answer\./)).toBeInTheDocument()
    expect(screen.queryByText('Estimated network fee')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()
  })

  it('names an asset whose balance could not be read, and still offers the rest', async () => {
    lib.quoteAllAssets.mockResolvedValue({ ...quoteOf(['MATIC', 10n ** 18n, 2n * 10n ** 16n]), unread: [{ symbol: 'USDC' }] })
    await checkBalances(userEvent.setup())
    expect(await screen.findByText('USDC could not be read, so it will not be moved. Check balances again.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeEnabled()
  })

  it('does not say the account has no coin when the coin could not be read', async () => {
    lib.quoteAllAssets.mockResolvedValue({ ...quoteOf(['USDC', 5_000_000n, 2n * 10n ** 16n]), unread: [{ symbol: 'MATIC' }], hasNative: null })
    await checkBalances(userEvent.setup())
    expect(await screen.findByText(/^MATIC could not be read, so it will not be moved/)).toBeInTheDocument()
    expect(screen.queryByText(/has no MATIC/)).not.toBeInTheDocument()
    expect(screen.getByText('Network fee limit')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeEnabled()
  })

  it('does not say nothing was found when nothing could be read', async () => {
    lib.quoteAllAssets.mockResolvedValue({ ...quoteOf(), unread: [{ symbol: 'USDC' }, { symbol: 'MATIC' }], hasNative: null })
    await checkBalances(userEvent.setup())
    expect(await screen.findByText(/^USDC, MATIC could not be read, so they will not be moved/)).toBeInTheDocument()
    expect(screen.queryByText(/No supported-asset balances found/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()
  })

  it('withdraws the quote when the destination changes', async () => {
    const user = userEvent.setup()
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['MATIC', 10n ** 18n, 2n * 10n ** 16n]))
    await checkBalances(user)
    expect(await screen.findByText('Network fee limit')).toBeInTheDocument()

    const destination = screen.getByLabelText('Destination smart account')
    await user.clear(destination)
    await user.type(destination, '0x' + 'e'.repeat(40))
    expect(screen.queryByText('Network fee limit')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()
  })

  it('withdraws the quote when the network changes, until balances are checked again', async () => {
    const user = userEvent.setup()
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['MATIC', 10n ** 18n, 2n * 10n ** 16n]))
    const chainId = mockWallet.chainId
    try {
      await checkBalances(user)
      expect(await screen.findByText('Network fee limit')).toBeInTheDocument()

      mockWallet.chainId = 1
      panel.rerender(<LegacyKeyRecoveryPanel />)
      expect(screen.queryByText('Network fee limit')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()

      await user.click(screen.getByRole('button', { name: 'Check balances' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Transfer all' })).toBeEnabled())
    } finally {
      mockWallet.chainId = chainId
    }
  })

  describe('a balance check still running when another account is opened', () => {
    const OTHER = '0x' + 'a'.repeat(40)
    const quoted = quoteOf(['MATIC', 10n ** 18n, 2n * 10n ** 16n])

    /** Check `LEGACY_ADDR`, close the sheet before the answer, and open the other account's sheet. */
    const openOther = async (user) => {
      lib.store.set(OTHER, { address: OTHER, kind: 'privateKey', protection: 'passkey', importedAt: 2 })
      lib.decryptLegacySecretWithPasskey.mockResolvedValue('0xother')
      let late
      lib.quoteAllAssets.mockImplementationOnce(() => new Promise((resolve, reject) => { late = { resolve, reject } }))
      await checkBalances(user)
      await user.click(screen.getByRole('button', { name: 'Do this later' }))
      const row = within(screen.getByRole('list', { name: /Recovered legacy keys/ })).getAllByRole('listitem')[0]
      await user.click(within(row).getByRole('button', { name: 'Move funds' }))
      await user.click(screen.getByRole('button', { name: 'Unlock with biometrics' }))
      await screen.findByRole('button', { name: 'Check balances' })
      return late
    }

    it('is not shown as the other account’s', async () => {
      const late = await openOther(userEvent.setup())
      await act(async () => late.resolve(quoted))
      expect(screen.queryByText('Network fee limit')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Transfer all' })).toBeDisabled()
    })

    it('does not replace the other account’s own quote, or report its failure there', async () => {
      const user = userEvent.setup()
      const late = await openOther(user)
      lib.quoteAllAssets.mockResolvedValue(quoted)
      await user.click(screen.getByRole('button', { name: 'Check balances' }))
      expect(await screen.findByText('Network fee limit')).toBeInTheDocument()
      await act(async () => late.reject(new Error('too late')))
      expect(screen.queryByText(/too late/)).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Transfer all' })).toBeEnabled()
    })
  })

  it('says why an asset was skipped', async () => {
    const user = userEvent.setup()
    lib.quoteAllAssets.mockResolvedValue(quoteOf(['MATIC', 5n, 2n]))
    lib.sweepAllAssets.mockResolvedValue([{ asset: { symbol: 'MATIC' }, status: 'skipped', error: 'Not enough to cover the network fee.' }])
    await checkBalances(user)
    await user.click(await screen.findByRole('button', { name: 'Transfer all' }))
    expect(await screen.findByText('skipped — Not enough to cover the network fee.')).toBeInTheDocument()
  })

  it('unlocks a stored key before moving funds', async () => {
    lib.store.set(LEGACY_ADDR.toLowerCase(), { kind: 'mnemonic', address: LEGACY_ADDR, importedAt: 42, ct: 'x' })
    lib.decryptLegacySecret.mockResolvedValue('word list secret')
    lib.quoteAllAssets.mockResolvedValue({ from: LEGACY_ADDR, holdings: [], unread: [], nativeGasReserve: 1n, hasNative: false })
    const user = userEvent.setup()
    renderPanel()

    const item = screen.getByRole('listitem')
    expect(within(item).getByText(/word list/i)).toBeInTheDocument()
    await user.click(within(item).getByRole('button', { name: 'Move funds' }))
    await user.type(screen.getByLabelText('Passphrase'), 'unlockme1')
    await user.click(screen.getByRole('button', { name: 'Unlock' }))
    await waitFor(() => expect(lib.decryptLegacySecret).toHaveBeenCalled())
    expect(await screen.findByLabelText('Destination smart account')).toBeInTheDocument()
  })

  it('removes a stored key only after the confirmation sheet is confirmed', async () => {
    lib.store.set(LEGACY_ADDR.toLowerCase(), { kind: 'privateKey', address: LEGACY_ADDR, importedAt: 42, ct: 'x' })
    const user = userEvent.setup()
    renderPanel()
    expect(screen.getByRole('listitem')).toBeInTheDocument()

    // Backing out of the confirmation keeps the key.
    await user.click(screen.getByRole('button', { name: /Remove stored key/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /keep it/i }))
    expect(screen.getByRole('listitem')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Remove stored key/i }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /remove key/i }))
    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
  })

  it('has no accessibility violations on the entry and SAVED screens', async () => {
    const user = userEvent.setup()
    lib.encryptLegacySecret.mockResolvedValue({ v: 1, address: LEGACY_ADDR, importedAt: 1, ct: 'x' })
    const { container } = renderPanel()
    expect(await axe(container)).toHaveNoViolations()
    await importToSaved(user)
    expect(await axe(container)).toHaveNoViolations()
  })

  it('surfaces a decryption failure on unlock', async () => {
    lib.store.set(LEGACY_ADDR.toLowerCase(), { kind: 'privateKey', address: LEGACY_ADDR, importedAt: 42, ct: 'x' })
    lib.decryptLegacySecret.mockRejectedValue(new Error('That passphrase did not unlock this key.'))
    const user = userEvent.setup()
    renderPanel()
    await user.click(screen.getByRole('button', { name: 'Move funds' }))
    await user.type(screen.getByLabelText('Passphrase'), 'wrongpass1')
    await user.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not unlock/i)
  })
})
