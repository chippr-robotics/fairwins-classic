// Spec 128 (B-113) — "Recover a passkey account" exists only where a passkey it adds could send.
//
// No bundler serves 61 or 63, so the classic bundles offer neither the card, nor its search result,
// nor the link in the connect dialog. The default tenant keeps all three on every network.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild, stubServices } from './editionHarness'

const wallet = vi.hoisted(() => () => ({
  address: '0x1111111111111111111111111111111111111111', provider: null, signer: null,
  loginMethod: 'injected', isConnected: true, openConnectModal: () => {},
}))
vi.mock('../../hooks', () => ({
  useWallet: wallet,
  useWalletRoles: () => ({ roles: [], hasRole: () => false, blockchainSynced: true }),
  useWalletConnection: () => ({ connectWallet: () => {} }),
}))
vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({
    isConnectModalOpen: true, closeConnectModal: () => {}, connectWallet: () => {}, isConnected: false,
    connectors: [{ id: 'fairwinsPasskey', name: 'Passkey', type: 'passkey' }],
  }),
}))
vi.mock('../../hooks/useConnectorAvailability', () => ({
  useConnectorAvailability: () => ({ isChecking: false, isAvailable: () => true, unavailableReason: () => undefined }),
}))
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => ({ isInitialized: false, isInitializing: false, registerKeyNow: () => {} }) }))
vi.mock('../../hooks/useUserPreferences', () => ({ useUserPreferences: () => ({ preferences: {}, setPolymarketCategories: () => {} }) }))
vi.mock('../../hooks/usePwaInstall', () => ({ usePwaInstall: () => ({}) }))
vi.mock('../../hooks/usePwaUpdate', () => ({ usePwaUpdate: () => ({}) }))
vi.mock('../../hooks/useChainTokens', () => ({ useChainTokens: () => ({ capabilities: {} }) }))
vi.mock('../../hooks/useUI', () => ({ useModal: () => ({ showModal: () => {}, hideModal: () => {} }) }))
vi.mock('../../hooks/useRoleDetails', () => ({ useRoleDetails: () => ({ getRoleDetails: () => null }) }))

const stub = vi.hoisted(() => () => ({ default: () => null }))
vi.mock('../../components/nav/SectionIconNav', stub)
vi.mock('../../components/ui/PremiumPurchaseModal', stub)
vi.mock('../../components/wallet/DeviceLossWarning', stub)
vi.mock('../../components/account/PasskeyKeyQuestion', stub)
// The cards of the Recovery tab, each standing as its name.
const card = vi.hoisted(() => (name) => () => ({ default: () => <div data-testid="card">{name}</div> }))
vi.mock('../../components/account/BackupPanel', card('backup'))
vi.mock('../../components/account/ControllersPanel', card('controllers'))
vi.mock('../../components/account/RecoverAccountPanel', card('recover-account'))
vi.mock('../../components/account/LegacyKeyRecoveryPanel', card('legacy-recovery'))
vi.mock('../../components/account/EncryptionPhrasePanel', card('encryption-phrase'))
vi.mock('../../components/account/RecoveryCodesPanel', card('recovery-codes'))

afterEach(() => {
  cleanup()
  restoreBuild()
})

const CARDS = ['backup', 'controllers', 'recover-account', 'legacy-recovery', 'encryption-phrase', 'recovery-codes']

async function build(tenantId, chainId) {
  buildAs(readManifest(tenantId), chainId)
  stubServices()
  // No bundler, whatever the machine running the tests has in its environment.
  for (const net of ['ETC', 'MORDOR', 'POLYGON', 'AMOY']) vi.stubEnv(`VITE_BUNDLER_URLS_${net}`, '')
}

async function recoveryTab(hash = '') {
  const { default: WalletPage } = await import('../../pages/WalletPage')
  render(<MemoryRouter initialEntries={[`/wallet?tab=security${hash}`]}><WalletPage /></MemoryRouter>)
  return screen.getAllByTestId('card').map((el) => el.textContent)
}

async function connectDialog() {
  const { default: ConnectModal } = await import('../../components/wallet/ConnectModal')
  const { container } = render(<MemoryRouter><ConnectModal /></MemoryRouter>)
  expect(screen.getByTestId('connect-options')).toBeInTheDocument()
  return { link: screen.queryByRole('link', { name: 'Recover with a linked wallet' }), footer: container.querySelector('.connect-modal__footer') }
}

async function inSearch() {
  const { NAV_DESTINATIONS } = await import('../../config/navSearchIndex')
  const { destinationAvailable } = await import('../../lib/nav/destinationAvailability')
  const offered = NAV_DESTINATIONS.filter((d) => destinationAvailable(d, { isPasskey: true })).map((d) => d.id)
  expect(offered).toContain('legacy-recovery')
  return offered.includes('recover-account')
}

describe.each([61, 63])('the classic bundle for %i', (chainId) => {
  it.each(['', '#recover-account'])('has every other Recovery card, and not this one (link "%s")', async (hash) => {
    await build('classic', chainId)
    const expected = CARDS.filter((name) => name !== 'recover-account')
    expect(await recoveryTab(hash)).toEqual(expected)
  })

  it('has no link to it in the connect dialog, and no empty footer', async () => {
    await build('classic', chainId)
    const { link, footer } = await connectDialog()
    expect(link).toBeNull()
    expect(footer).toBeNull()
  })

  it('has no search result for it', async () => {
    await build('classic', chainId)
    expect(await inSearch()).toBe(false)
  })
})

describe.each([137, 80002, 61, 63])('the default tenant on a chain %i build, with no bundler', (chainId) => {
  it('keeps the card, the link and the search result', async () => {
    await build('fairwins', chainId)
    const { isSurfaceAvailable, isSurfaceOffered, unavailableSurfacePolicy } = await import('../../config/surfaceAvailability')
    expect(unavailableSurfacePolicy()).toBe('disclose')
    expect(isSurfaceAvailable('passkey-recovery', chainId)).toBe(false)
    expect(isSurfaceOffered('passkey-recovery')).toBe(true)
    expect(await recoveryTab()).toEqual(CARDS)
    cleanup()
    const { link } = await connectDialog()
    expect(link).toHaveAttribute('href', '/wallet?tab=security')
    expect(await inSearch()).toBe(true)
  })
})
