// Spec 128 (FR-016) — the other two screens that write an address-book row from the wallet's
// network. In the Ethereum Classic bundle, with the wallet on Mordor, the row is filed under
// Ethereum Classic: filed under Mordor it would be hidden as soon as it was saved.
import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.hoisted(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
})
vi.mock('virtual:tenant', async () => {
  const { readManifest, readFeatureCatalog } = await import('./editionHarness')
  return {
    activeTenantManifest: readManifest('classic'),
    featureCatalog: readFeatureCatalog(),
    tenantContractSets: {},
  }
})

const OWNER = '0x1111111111111111111111111111111111111111'
const HARDWARE = '0xAAA0000000000000000000000000000000000001'
const LEGACY = '0x' + 'f'.repeat(40)

vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ address: '0x1111111111111111111111111111111111111111', chainId: 63, isConnected: true, loginMethod: 'wallet', provider: {} }),
}))
const book = vi.hoisted(() => ({ findByAddress: vi.fn(() => null), addContact: vi.fn(), updateContact: vi.fn() }))
vi.mock('../../hooks/useAddressBook', () => ({ useAddressBook: () => book }))
vi.mock('../../data/ledger/sources/hardwareWalletSource', () => ({
  captureHardwareAccountAdded: vi.fn(),
  captureHardwareAccountRemoved: vi.fn(),
}))
vi.mock('../../data/ledger/sources/legacyRecoverySource', () => ({ captureLegacyRecovery: vi.fn() }))
vi.mock('../../components/ui/AddressInput', () => ({ default: () => null }))
vi.mock('../../components/ui/AddressBookButton', () => ({ default: () => null }))
const stored = vi.hoisted(() => new Map())
vi.mock('../../lib/recovery/legacyKeys', () => ({
  classifySecret: (value) => (value ? { kind: 'privateKey', address: '0x' + 'f'.repeat(40), secret: value } : { kind: 'empty' }),
  encryptLegacySecret: async () => ({ v: 1, kind: 'privateKey', address: '0x' + 'f'.repeat(40), importedAt: 1, ct: 'x' }),
  encryptLegacySecretWithPasskey: vi.fn(),
  decryptLegacySecret: vi.fn(),
  decryptLegacySecretWithPasskey: vi.fn(),
  quoteAllAssets: vi.fn(),
  sweepAllAssets: vi.fn(),
  legacyKeyVault: () => ({
    list: () => [...stored.values()],
    get: (a) => stored.get(String(a).toLowerCase()) ?? null,
    has: (a) => stored.has(String(a).toLowerCase()),
    set: (e) => stored.set(String(e.address).toLowerCase(), e),
    delete: (a) => stored.delete(String(a).toLowerCase()),
  }),
}))

import { UIContext } from '../../contexts/UIContext'
import AddHardwareWalletSheet from '../../components/custody/AddHardwareWalletSheet'
import LegacyKeyRecoveryPanel from '../../components/account/LegacyKeyRecoveryPanel'

describe('saving to the address book from other screens', () => {
  it('a hardware account is filed under Ethereum Classic', async () => {
    const session = {
      vendor: 'ledger',
      getAddress: async () => ({ address: HARDWARE }),
      getAddresses: async (paths) => paths.map((path) => ({ path, address: HARDWARE })),
      close: async () => {},
    }
    render(
      <UIContext.Provider value={{ showNotification: vi.fn() }}>
        <AddHardwareWalletSheet
          open
          onClose={() => {}}
          deps={{
            connect: async () => session,
            availability: () => ({ available: true, reason: null }),
            provider: { getBalance: async () => 0n },
          }}
        />
      </UIContext.Provider>,
    )
    fireEvent.click(screen.getByTestId('hw-vendor-ledger'))
    fireEvent.click(screen.getByTestId('hw-connect'))
    await waitFor(() => expect(screen.getByTestId('hw-step-pick')).toBeInTheDocument())
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getByTestId('hw-save'))
    await waitFor(() => expect(book.addContact).toHaveBeenCalled())
    expect(book.addContact.mock.calls[0][0].addresses[0].chainId).toBe(61)
    expect(book.findByAddress).toHaveBeenCalledWith(HARDWARE, 61)
  })

  it('a recovered account is filed under Ethereum Classic', async () => {
    book.addContact.mockClear()
    const user = userEvent.setup()
    render(<LegacyKeyRecoveryPanel />)
    fireEvent.click(screen.getByRole('button', { name: /legacy key & word-list recovery/i }))
    await user.click(screen.getByRole('button', { name: 'Recover a legacy key' }))
    await user.click(screen.getByRole('button', { name: 'Get started' }))
    await user.type(screen.getByLabelText('Private key or recovery word list'), '0xkey')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.type(screen.getByLabelText('Passphrase'), 'longenough')
    await user.type(screen.getByLabelText('Confirm passphrase'), 'longenough')
    await user.click(screen.getByRole('button', { name: 'Encrypt & save' }))
    await screen.findByTestId('lkr-saved')
    await user.click(screen.getByRole('button', { name: 'Save to address book' }))
    expect(book.addContact).toHaveBeenCalledWith(
      expect.objectContaining({ addresses: [expect.objectContaining({ address: LEGACY, chainId: 61 })] }),
    )
    // FR-002: with the wallet on Mordor, moving funds is refused by name before anything is asked.
    const refusal = /Your wallet is on Ethereum Classic Mordor\. This app serves only Ethereum Classic/
    // The wizard's own button (the transfer step), then the stored row's (the unlock step).
    const moveButtons = () => screen.getAllByRole('button', { name: 'Move funds' })
    await user.click(moveButtons().find((b) => b.classList.contains('btn-primary')))
    expect(screen.getByRole('alert')).toHaveTextContent(refusal)
    expect(screen.queryByRole('button', { name: 'Check balances' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(moveButtons()[0])
    expect(screen.getByRole('alert')).toHaveTextContent(refusal)
    expect(screen.queryByLabelText('Passphrase')).toBeNull()
  })
})
