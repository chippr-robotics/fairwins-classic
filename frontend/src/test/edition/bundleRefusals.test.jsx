// Spec 128 (FR-002) — every path that takes a chain id from data, in the Ethereum Classic bundle,
// given Mordor. Each refuses by name; none re-aims the request at its own network.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'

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

const SERVES = 'This app serves only Ethereum Classic. Use the app for Ethereum Classic Mordor.'
const ADDRESS = '0x2222222222222222222222222222222222222222'
const VAULT = '0x1111111111111111111111111111111111111111'

const h = vi.hoisted(() => ({
  payload: '',
  references: [],
  screen: null,
  find: null,
  transfer: null,
}))

vi.mock('../../hooks', () => ({
  useWallet: () => ({ isConnected: true, address: '0x9999999999999999999999999999999999999999', chainId: 61, signer: {}, loginMethod: 'eoa' }),
}))
vi.mock('../../hooks/useTransfer', () => ({
  useTransfer: () => h.transfer,
  TRANSFER_KIND: { NATIVE: 'native', STABLE: 'stable' },
}))
vi.mock('../../hooks/useSelectableAssets', () => ({
  useSelectableAssets: () => ({ options: [], defaultKey: null, isGasless: () => false }),
}))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ identity: { mode: 'personal' }, isVault: false, isLegacy: false }),
}))
vi.mock('../../hooks/useAccountSwitcher', async (importOriginal) => ({
  ...(await importOriginal()),
  useAccountSwitcher: () => ({ accounts: [], currentId: 'personal', hasChoices: false, choose: vi.fn() }),
}))
vi.mock('../../hooks/useEffectiveAccount', () => ({
  useEffectiveAccount: () => ({ address: '0xabc', isActingAccount: false }),
}))
vi.mock('../../hooks/useBitcoinWallet', () => ({
  useBitcoinWallet: () => ({ status: 'idle', networkId: null, balances: { spendableSats: 0 } }),
}))
vi.mock('../../hooks/useAddressScreening', () => ({
  useAddressScreening: () => ({ screenOne: h.screen }),
}))
vi.mock('../../hooks/useUI', () => ({ useNotification: () => ({ showNotification: vi.fn() }) }))
vi.mock('wagmi', () => ({ useSwitchChain: () => ({ switchChainAsync: vi.fn(), reset: vi.fn(), isPending: false }) }))
vi.mock('../../components/ui/AddressInput', () => ({
  default: ({ value, onChange }) => <input aria-label="To" value={value} onChange={onChange} />,
}))
vi.mock('../../components/ui/AddressBookButton', () => ({ default: () => null }))
vi.mock('../../components/ui/QRScanner', () => ({
  default: ({ isOpen, onScanSuccess }) =>
    isOpen ? <button type="button" onClick={() => onScanSuccess(h.payload)}>simulate scan</button> : null,
}))
vi.mock('../../lib/custody/vaultReferences', () => ({
  loadVaultReferences: () => h.references,
  upsertVaultReference: vi.fn(),
  removeVaultReference: vi.fn(),
}))
vi.mock('../../lib/custody/safeVault', async (importOriginal) => ({
  ...(await importOriginal()),
  loadVault: async (address, chainId) => ({ isSafe: true, address, chainId, owners: [], threshold: 1, version: '1.4.1' }),
  findVaultAcrossChains: (...args) => h.find(...args),
}))
vi.mock('../../utils/blockchainService', () => ({ getProvider: () => ({}) }))
vi.mock('../../lib/custody/policy', () => ({ readPolicy: vi.fn(), summarizeRules: vi.fn() }))
vi.mock('../../lib/custody/policyV2', () => ({ getPolicyStatus: vi.fn(async () => 'none'), readPolicyV2: vi.fn() }))

import PayPanel from '../../components/fairwins/PayPanel'
import VerifyMessageForm from '../../components/custody/VerifyMessageForm'
import ContactCard from '../../components/account/ContactCard'
import { useCustodyVaults } from '../../hooks/useCustodyVaults'
import { bundleSigner } from '../../lib/network/bundleSigner'
import { SIGN_SCHEMES, buildSignedMessage, serializeSignedMessage } from '../../lib/verify/signedMessage'

beforeEach(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
  localStorage.clear()
  h.references = []
  h.screen = vi.fn(async () => 'clear')
  h.find = vi.fn(async () => ({ matches: [], unreachable: [], searched: [61] }))
  h.transfer = { status: 'idle', error: null, send: vi.fn(), refreshBalances: vi.fn() }
})

describe('a scanned payment request', () => {
  it('for the other network fills nothing and says which app it needs', async () => {
    h.payload = `ethereum:${ADDRESS}@63?value=1000000000000000000`
    render(<PayPanel />)
    fireEvent.click(screen.getByRole('button', { name: /scan qr code/i }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /simulate scan/i }))
    })
    expect(
      screen.getByText(`This payment request is for Ethereum Classic Mordor. ${SERVES} Nothing was filled in.`),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toHaveValue('')
    expect(h.screen).not.toHaveBeenCalled()
    expect(h.transfer.send).not.toHaveBeenCalled()
  })
})

describe('the signer', () => {
  const inner = () => ({
    signTypedData: vi.fn(async () => '0xsig'),
    sendTransaction: vi.fn(async () => ({ hash: '0x1' })),
    signMessage: vi.fn(async () => '0xmsg'),
  })

  it.each([
    ['typed data naming it', (s) => s.signTypedData({ chainId: 63 }, {}, {})],
    ['a transaction naming it', (s) => s.sendTransaction({ to: ADDRESS, chainId: 63 })],
  ])('refuses %s', async (_name, ask) => {
    const signer = inner()
    await expect(ask(bundleSigner(signer, () => 61))).rejects.toThrow(
      `This signature is for Ethereum Classic Mordor. ${SERVES}`,
    )
    expect(signer.signTypedData).not.toHaveBeenCalled()
    expect(signer.sendTransaction).not.toHaveBeenCalled()
  })

  it('signs nothing with a chain while the wallet is on another network', async () => {
    const signer = inner()
    const bound = bundleSigner(signer, () => 63)
    const said =
      'Your wallet is on Ethereum Classic Mordor. This app serves only Ethereum Classic, so nothing has been signed. Switch your wallet to Ethereum Classic.'
    await expect(bound.sendTransaction({ to: ADDRESS })).rejects.toThrow(said)
    await expect(bound.signTypedData({ chainId: 61 }, {}, {})).rejects.toThrow(said)
    expect(signer.sendTransaction).not.toHaveBeenCalled()
  })

  it('signs on its own network', async () => {
    const signer = inner()
    const bound = bundleSigner(signer, () => 61)
    await bound.sendTransaction({ to: ADDRESS })
    await bound.signTypedData({ chainId: 61 }, {}, {})
    expect(signer.sendTransaction).toHaveBeenCalledTimes(1)
    expect(signer.signTypedData).toHaveBeenCalledTimes(1)
  })
})

describe('an unlocked or hardware account', () => {
  it('gets no signer for the other network', async () => {
    const { localKeySigner } = await import('../../lib/chains/localKeySigner')
    const { connectHardwareAccount } = await import('../../lib/hardware/connectAccount')
    expect(localKeySigner({ account: { address: ADDRESS }, chainId: 63, client: {} })).toBeNull()
    await expect(
      connectHardwareAccount({ entry: { address: ADDRESS, vendor: 'ledger', path: "44'/60'/0'/0/0" }, chainId: 63 }),
    ).rejects.toThrow(`This account connection is for Ethereum Classic Mordor. ${SERVES}`)
  })
})

describe('saved and pasted vaults', () => {
  it('lists no vault saved for the other network, and keeps the record', async () => {
    h.references = [
      { chainId: 63, address: VAULT, label: 'Test vault' },
      { chainId: 61, address: ADDRESS, label: 'Treasury' },
    ]
    const { result } = renderHook(() => useCustodyVaults())
    await waitFor(() => expect(result.current.vaults).toHaveLength(1))
    expect(result.current.vaults[0].chainId).toBe(61)
    expect(h.references).toHaveLength(2)
  })

  it('refuses an address that names the other network, without reading any chain', async () => {
    const { result } = renderHook(() => useCustodyVaults())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await expect(result.current.loadByAddress(`etcm:${VAULT}`)).rejects.toThrow(
      `This vault address is for Ethereum Classic Mordor. ${SERVES}`,
    )
    expect(h.find).not.toHaveBeenCalled()
  })

  it('searches its own network only', async () => {
    const { result } = renderHook(() => useCustodyVaults())
    await waitFor(() => expect(result.current.loading).toBe(false))
    await act(async () => {
      await result.current.loadByAddress(VAULT).catch(() => {})
    })
    expect(h.find.mock.calls[0][1]).toEqual([61])
  })
})

describe('a signed-message document', () => {
  it('that names the other network is said to, by name, and the chain is not adopted', async () => {
    const draft = { message: '', signature: '', address: '', chainId: '' }
    const onDraftChange = vi.fn()
    render(<VerifyMessageForm draft={draft} onDraftChange={onDraftChange} onVerify={() => {}} onClear={() => {}} />)
    const text = serializeSignedMessage(
      buildSignedMessage({ address: ADDRESS, chainId: 63, message: 'hello', signature: `0x${'11'.repeat(65)}`, scheme: SIGN_SCHEMES.EIP191 }),
    )
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } })
    expect(await screen.findByText(/Read a signed-message document/)).toHaveTextContent(
      `The document is for Ethereum Classic Mordor. ${SERVES}`,
    )
    expect(onDraftChange.mock.calls[0][0].chainId).toBe('')
  })
})

describe('the address book', () => {
  const contact = {
    id: 'c1',
    nickname: 'Sam',
    addresses: [
      { address: VAULT, chainId: 63 },
      { address: ADDRESS, chainId: 61 },
    ],
  }

  it('shows no address saved for the other network, and edits the whole contact', () => {
    const onEdit = vi.fn()
    render(<ContactCard contact={contact} onEdit={onEdit} />)
    expect(screen.getByText('1 network')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /show details/i }))
    expect(screen.queryByText(VAULT)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /edit contact/i }))
    expect(onEdit).toHaveBeenCalledWith(contact)
  })
})
