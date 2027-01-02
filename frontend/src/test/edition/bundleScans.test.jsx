// Spec 128 (FR-002) — a scanned code that names another network, in every address field that reads
// a scan, in the Ethereum Classic bundle. Each says so in place and fills nothing.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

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

const ADDRESS = '0x2222222222222222222222222222222222222222'
const SELF = '0x9999999999999999999999999999999999999999'
const REFUSAL =
  'This code is for Ethereum Classic Mordor. This app serves only Ethereum Classic. ' +
  'Use the app for Ethereum Classic Mordor. Nothing was filled in.'

const h = vi.hoisted(() => ({ payload: '' }))

vi.mock('../../components/ui/QRScanner', () => ({
  default: ({ isOpen, onScanSuccess }) =>
    isOpen ? <button type="button" onClick={() => onScanSuccess(h.payload)}>simulate scan</button> : null,
}))
vi.mock('../../components/ui/AddressInput', () => ({
  default: ({ id, value, onChange, errorMessage }) => (
    <>
      <input id={id} data-testid="address-input" value={value ?? ''} onChange={onChange} />
      {errorMessage ? <span role="alert">{errorMessage}</span> : null}
    </>
  ),
}))
vi.mock('../../components/ui/AddressBookButton', () => ({ default: () => null }))
vi.mock('../../components/ui/AddressScreenNotice', () => ({ default: () => null }))
vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ address: SELF, account: SELF, isConnected: true, chainId: 61, signer: {}, provider: {}, sendCalls: vi.fn() }),
}))
vi.mock('../../hooks', () => ({
  useWallet: () => ({ address: SELF, account: SELF, isConnected: true, chainId: 61, signer: {} }),
  useWeb3: () => ({ signer: {}, isCorrectNetwork: true, switchNetwork: vi.fn(), chainId: 61 }),
}))
vi.mock('../../hooks/useWeb3', () => ({ useWeb3: () => ({ chainId: 61, account: SELF, signer: {} }) }))
vi.mock('../../hooks/usePasskeyAccount', () => ({
  usePasskeyAccount: () => ({
    isPasskeySession: true, deployed: true, controllers: [], controllerCount: 2,
    singleControllerRisk: false, accountFlagged: false, encryption: { state: 'available' },
    error: null, refresh: vi.fn(),
  }),
}))
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => ({ isInitialized: true, isInitializing: false }) }))
vi.mock('../../hooks/useFriendMarketCreation', () => ({ useFriendMarketCreation: () => ({ createFriendMarket: vi.fn() }) }))
vi.mock('../../hooks/useDex', () => ({
  useDex: () => ({ tokens: { STABLE: { symbol: 'USC' }, WNATIVE: { symbol: 'WETC' }, NATIVE: { symbol: 'ETC' } } }),
}))
vi.mock('../../hooks/useVouchers', () => ({
  useVouchers: () => ({
    status: 'idle', error: null, lastTxHash: null, voucherAvailable: true, batchMintAvailable: true,
    mintVouchers: vi.fn(), redeemVoucher: vi.fn(), transferVoucher: vi.fn(),
    listMyVouchers: async () => [{ tokenId: '7', tier: 1, tierName: 'BRONZE' }], reset: vi.fn(),
  }),
}))
const USDC_OPTION = { key: '61:usc', chainId: 61, kind: 'erc20', address: '0x1111111111111111111111111111111111111111', symbol: 'USC', name: 'Classic USD', decimals: 6, networkName: 'Ethereum Classic', balance: 1 }
vi.mock('../../hooks/useSelectableAssets', () => {
  const assets = { options: [USDC_OPTION], defaultKey: USDC_OPTION.key, isGasless: () => false }
  return { useSelectableAssets: () => assets, default: () => assets }
})
vi.mock('../../hooks/useTierPrices', () => ({
  useTierPrices: () => ({
    getPrice: () => 2,
    ROLE_HASHES: { WAGER_PARTICIPANT: '0xrole' },
    TIER_IDS: { BRONZE: 1, SILVER: 2, GOLD: 3, PLATINUM: 4 },
    isTierActive: () => true,
  }),
}))

import { extractAddressFromScan } from '../../lib/addressBook/scanAddress'
import { scanRefusal, scannedChainId } from '../../lib/addressBook/scanNetwork'
import ContactEditModal from '../../components/account/ContactEditModal'
import CustodyAddressField from '../../components/custody/CustodyAddressField'
import ControllersPanel from '../../components/account/ControllersPanel'

const MORDOR = `ethereum:${ADDRESS}@63`

const scan = () => fireEvent.click(screen.getByRole('button', { name: 'simulate scan' }))

describe('the shared scan helper', () => {
  it.each([
    ['an EIP-681 address', MORDOR],
    ['a hex chain id', `ethereum:${ADDRESS}@0x3f`],
    ['a token request', `ethereum:pay-${ADDRESS}@63/transfer?address=${ADDRESS}&uint256=1`],
    ['a link naming its network', `https://classic.fairwins.app/x?address=${ADDRESS}&chain=63`],
    ['a prefixed address', `etcm:${ADDRESS}`],
  ])('refuses %s for Mordor', (_name, text) => {
    expect(scannedChainId(text)).toBe(63)
    expect(scanRefusal(text)).toBe(REFUSAL)
    expect(extractAddressFromScan(text)).toBeNull()
  })

  it.each([ADDRESS, `ethereum:${ADDRESS}`, `ethereum:${ADDRESS}@61`, `etc:${ADDRESS}`, `https://x.test/a/${ADDRESS}`])(
    'reads %s as before',
    (text) => {
      expect(scanRefusal(text)).toBeNull()
      expect(extractAddressFromScan(text)).toBe(ADDRESS)
    },
  )
})

describe('the address fields', () => {
  it('the contact form says so and fills nothing', () => {
    h.payload = MORDOR
    render(<ContactEditModal defaultChainId={61} networks={[{ chainId: 61, name: 'Ethereum Classic' }]} onSave={() => {}} onCancel={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan a QR code for address 1' }))
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.getByLabelText('Address *')).toHaveValue('')
  })

  it('the custody field says so and fills nothing', () => {
    h.payload = MORDOR
    const onChange = vi.fn()
    render(<CustodyAddressField id="owner" label="Owner" value="" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR code' }))
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('the controller sheet says so and fills nothing', () => {
    h.payload = MORDOR
    render(<ControllersPanel />)
    fireEvent.click(screen.getByRole('button', { name: /devices & controllers/i }))
    fireEvent.click(screen.getByRole('button', { name: /link a wallet/i }))
    const sheet = screen.getByRole('dialog')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Scan QR code' }))
    scan()
    expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(within(screen.getByRole('dialog')).getByTestId('address-input')).toHaveValue('')
  })

  it('the recovery wizard says so and fills nothing', async () => {
    h.payload = MORDOR
    const { default: RecoverAccountPanel } = await import('../../components/account/RecoverAccountPanel')
    render(<RecoverAccountPanel />)
    fireEvent.click(screen.getByRole('button', { name: /recover an account/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
    fireEvent.click(screen.getByRole('button', { name: /scan qr code/i }))
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
  })

  it('the voucher recipient says so and fills nothing', async () => {
    h.payload = MORDOR
    const { default: VouchersPage } = await import('../../pages/VouchersPage')
    render(
      <MemoryRouter>
        <VouchersPage />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Scan recipient QR code' }))
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.getAllByTestId('address-input')[0]).toHaveValue('')
  })

  it('the open-challenge arbitrator says so and fills nothing', async () => {
    h.payload = MORDOR
    const { default: CreateChallengePanel } = await import('../../components/fairwins/CreateChallengePanel')
    const { OPEN_RESOLUTION_TYPES } = await import('../../hooks/useOpenChallengeCreate')
    render(
      <MemoryRouter>
        <CreateChallengePanel embedded onClose={() => {}} initialResolutionType={OPEN_RESOLUTION_TYPES.ThirdParty} />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR code' }))
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.getByTestId('address-input')).toHaveValue('')
  })

  it('the wager form says so under the field and asks nothing else', async () => {
    h.payload = MORDOR
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { default: FriendMarketsModal } = await import('../../components/fairwins/FriendMarketsModal')
    render(
      <MemoryRouter>
        <FriendMarketsModal isOpen onClose={() => {}} onCreate={() => {}} initialType="oneVsOne" />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getAllByRole('button', { name: /scan.*qr/i })[0])
    scan()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.getAllByTestId('address-input')[0]).toHaveValue('')
    expect(confirm).not.toHaveBeenCalled()
  })
})
