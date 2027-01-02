// Spec 128 (FR-007/FR-008) — the menu, the drawer's search, the routes and the deep links agree
// with `isSurfaceOffered`, and the default tenant sees what it saw before any of them asked.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild, SERVICE_ENV, stubServices } from './editionHarness'

vi.mock('../../hooks', () => ({
  useWallet: () => ({ address: '0x1111111111111111111111111111111111111111', isConnected: true, provider: null, signer: null, loginMethod: 'injected', openConnectModal: () => {} }),
  useWalletRoles: () => ({ roles: [], hasRole: () => false, blockchainSynced: true }),
  useWalletConnection: () => ({ connectWallet: () => {} }),
}))
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => ({ isInitialized: false, isInitializing: false, registerKeyNow: () => {} }) }))
vi.mock('../../hooks/useUserPreferences', () => ({ useUserPreferences: () => ({ preferences: {}, setPolymarketCategories: () => {} }) }))
vi.mock('../../hooks/usePwaInstall', () => ({ usePwaInstall: () => ({}) }))
vi.mock('../../hooks/usePwaUpdate', () => ({ usePwaUpdate: () => ({}) }))
vi.mock('../../hooks/useChainTokens', () => ({ useChainTokens: () => ({ capabilities: {} }) }))
vi.mock('../../hooks/useUI', () => ({ useModal: () => ({ showModal: () => {}, hideModal: () => {} }) }))
vi.mock('../../hooks/useRoleDetails', () => ({ useRoleDetails: () => ({ getRoleDetails: () => null }) }))
vi.mock('../../hooks/useMediaQuery', () => ({ useIsMobile: () => false }))
vi.mock('../../hooks/useHashPerpChainId', () => ({ useHashPerpChainId: () => null }))
vi.mock('../../contexts/FriendMarketsContext.js', () => ({ useFriendMarkets: () => ({ friendMarkets: [] }) }))

const stub = vi.hoisted(() => () => ({ default: () => null }))
vi.mock('../../components/fairwins/TradePanel', stub)
vi.mock('../../components/perps/PerpsView', stub)
vi.mock('../../components/wallet/WrapView', stub)
vi.mock('../../components/wallet/BridgePanel', stub)
vi.mock('../../components/hashperp/HashPerpView', stub)
vi.mock('../../components/earn/EarnLendView', stub)
vi.mock('../../components/earn/EarnRewardsView', stub)
vi.mock('../../components/earn/StakeView', stub)
vi.mock('../../components/earn/SupplyView', stub)
vi.mock('../../components/collectibles/CollectiblesPanel', stub)
vi.mock('../../components/predict/PredictPanel', stub)
vi.mock('../../components/custody/CustodyPanel', stub)
vi.mock('../../components/miniapps/CatalogPanel', stub)
vi.mock('../../components/account/MyAccountView', stub)
vi.mock('../../components/account/ControllersPanel', stub)
vi.mock('../../components/account/RecoverAccountPanel', stub)
vi.mock('../../components/account/LegacyKeyRecoveryPanel', stub)
vi.mock('../../components/account/NotificationProfilesPanel', stub)
vi.mock('../../components/account/HomePreferencesPanel', stub)
vi.mock('../../components/account/WalletDisplayPreferencesPanel', stub)
vi.mock('../../components/account/PortfolioPreferencesPanel', stub)
vi.mock('../../components/account/PrivacyPreferencesPanel', stub)
vi.mock('../../components/account/AppLockPreferencesPanel', stub)
vi.mock('../../components/account/NavigationPreferencesPanel', stub)
vi.mock('../../components/assistant/AssistantToolsPanel', stub)
vi.mock('../../components/account/AddressBookPanel', stub)
vi.mock('../../components/account/CallsignPanel', stub)
vi.mock('../../components/account/BackupPanel', stub)
vi.mock('../../components/account/EncryptionPhrasePanel', stub)
vi.mock('../../components/account/PasskeyKeyQuestion', stub)
vi.mock('../../components/account/NetworkPanel', stub)
vi.mock('../../components/account/RecoveryCodesPanel', stub)
vi.mock('../../components/wallet/TaxReportsPanel', stub)
vi.mock('../../components/nav/SectionIconNav', stub)
vi.mock('../../components/ui/PremiumPurchaseModal', stub)
vi.mock('../../components/fairwins/CreateChallengePanel', stub)
vi.mock('../../components/fairwins/PayPanel', stub)
vi.mock('../../components/fairwins/RequestPanel', stub)
vi.mock('../../components/fairwins/WagerActions', stub)
vi.mock('../../components/fairwins/MembershipBanner', stub)
vi.mock('../../components/fairwins/UnifiedLookupModal', stub)
vi.mock('../../components/fairwins/MyMarketsModal', stub)
vi.mock('../../components/fairwins/PolymarketTickerCrawler', stub)
vi.mock('../../components/wallet/DeviceLossWarning', stub)

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

afterEach(() => {
  cleanup()
  restoreBuild()
})

async function load(manifest, chainId, services = {}) {
  buildAs(manifest, chainId)
  stubServices(services)
  const [surfaces, nav, index, availability] = await Promise.all([
    import('../../config/surfaceAvailability'),
    import('../../config/appNav'),
    import('../../config/navSearchIndex'),
    import('../../lib/nav/destinationAvailability'),
  ])
  return { surfaces, nav, index, availability }
}

const SESSION = { isPasskey: true, chainId: 63 }
const menuIds = ({ nav }) => nav.NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id))
const offMenuIds = ({ index }) => index.OFF_MENU_ITEMS.map((item) => item.id)
const destinationIds = ({ index, availability }) =>
  index.NAV_DESTINATIONS.filter((d) => availability.destinationAvailable(d, SESSION)).map((d) => d.id)

// Written out, not derived: these are the ids the default build had before spec 128's wiring.
const DEFAULT_MENU = ['earn', 'trade', 'collectibles', 'predict', 'custody', 'addressbook', 'security', 'reports', 'apps', 'assistant']
const DEFAULT_OFF_MENU = ['settings', 'network', 'membership', 'account']
const DEFAULT_DESTINATIONS = [
  'home-pay', 'home-request', 'home-wager', 'home-request-pool',
  'earn-lend', 'earn-rewards', 'earn-stake', 'earn-supply',
  'trade-swap', 'trade-wrap', 'trade-bridge', 'trade-perps', 'trade-hashprice',
  'custody-onchain', 'custody-verify', 'custody-offchain',
  'backup', 'controllers', 'recover-account', 'legacy-recovery', 'encryption-key', 'encryption-phrase', 'recovery-codes',
  'account-activity', 'account-stats',
  'home-screen', 'menu-density', 'wallet-display', 'portfolio-prefs', 'privacy-prefs', 'notifications',
  'assistant-prefs', 'guttertoken-key', 'api-access', 'app-lock', 'markets', 'install-app', 'pwa-update', 'legal-policies',
]

describe.each([137, 80002])('the default tenant on a chain %i build', (chainId) => {
  it('has the menu and the search index it had before', async () => {
    vi.stubEnv('VITE_RELAYER_URL', 'https://gateway.example')
    const mods = await load(FAIRWINS, chainId)
    expect(mods.surfaces.isSurfaceOffered('wager-create')).toBe(true)
    expect(menuIds(mods)).toEqual(DEFAULT_MENU)
    expect(offMenuIds(mods)).toEqual(DEFAULT_OFF_MENU)
    expect(destinationIds(mods)).toEqual(DEFAULT_DESTINATIONS)
    const words = (id) => mods.index.destinationById(id).keywords
    expect(words('home-pay')).toEqual(expect.arrayContaining(['bitcoin', 'btc']))
    expect(mods.index.NAV_ITEM_TERMS.addressbook).toContain('callsign')
  })
})

// The classic builds, with no gateway and no service of the deployment's own.
const CLASSIC_BUILDS = [
  {
    chainId: 61,
    menu: ['trade', 'custody', 'addressbook', 'security', 'reports'],
    offMenu: ['settings', 'network', 'account'],
    present: ['trade-swap', 'trade-wrap', 'custody-onchain', 'legacy-recovery'],
    absent: ['home-wager', 'home-request-pool', 'earn-lend', 'earn-stake', 'trade-bridge', 'trade-perps', 'trade-hashprice', 'backup', 'assistant-prefs', 'guttertoken-key'],
  },
  {
    chainId: 63,
    menu: ['trade', 'custody', 'addressbook', 'security', 'reports', 'apps'],
    offMenu: ['settings', 'network', 'membership', 'account'],
    present: ['home-wager', 'trade-wrap', 'trade-hashprice', 'custody-onchain'],
    absent: ['backup', 'home-request-pool', 'earn-lend', 'trade-swap', 'trade-bridge', 'trade-perps', 'assistant-prefs'],
  },
  {
    chainId: 63,
    services: SERVICE_ENV,
    menu: ['trade', 'custody', 'addressbook', 'security', 'reports', 'apps'],
    offMenu: ['settings', 'network', 'membership', 'account'],
    present: ['home-wager', 'trade-hashprice', 'backup'],
    absent: ['home-request-pool', 'trade-swap'],
  },
  {
    chainId: 63,
    services: { VITE_IPFS_GATEWAY: 'off' },
    menu: ['trade', 'custody', 'addressbook', 'security', 'reports'],
    offMenu: ['settings', 'network', 'membership', 'account'],
    present: ['home-wager', 'trade-wrap'],
    absent: ['backup'],
  },
]

describe.each(CLASSIC_BUILDS)('classic on chain $chainId', ({ chainId, services, menu, offMenu, present, absent }) => {
  it('lists only what the build offers, in the menu and in the search', async () => {
    const mods = await load(CLASSIC, chainId, services)
    expect(menuIds(mods)).toEqual(menu)
    expect(offMenuIds(mods)).toEqual(offMenu)
    const found = destinationIds(mods)
    for (const id of present) expect(found, id).toContain(id)
    for (const id of absent) expect(found, id).not.toContain(id)
    // Every id the map carries agrees with the table, both ways.
    for (const id of [...menuIds(mods), 'earn', 'collectibles', 'predict', 'apps', 'assistant', 'membership', 'wagers']) {
      const surface = mods.nav.surfaceForNavItem(id)
      if (surface) expect(mods.nav.isNavItemEnabledForTenant(id), id).toBe(mods.surfaces.isSurfaceOffered(surface))
    }
  })

  it('does not teach the search a word for something the build lacks', async () => {
    const mods = await load(CLASSIC, chainId, services)
    expect(mods.index.destinationById('home-pay').keywords).not.toContain('bitcoin')
    expect(mods.index.NAV_ITEM_TERMS.addressbook).not.toContain('callsign')
  })
})

function Home() {
  const { state } = useLocation()
  return <div data-testid="home">{state?.surfaceNotice ?? 'no-notice'}</div>
}

async function renderAt(path, importPage, { manifest = CLASSIC, chainId = 61, pattern } = {}) {
  buildAs(manifest, chainId)
  const Page = await importPage()
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app" element={<Home />} />
        <Route path={pattern ?? '/wallet'} element={<Page />} />
      </Routes>
    </MemoryRouter>,
  )
}

// The guard as App.jsx applies it to its own routes.
const guarded = (surface, surfacesFor) => async () => {
  const { default: SurfaceRoute } = await import('../../components/routing/SurfaceRoute')
  return function Guarded() {
    return (
      <SurfaceRoute surface={surface} surfacesFor={surfacesFor}>
        <div data-testid="page">page</div>
      </SurfaceRoute>
    )
  }
}

describe('guarded routes', () => {
  const ROUTES = [
    ['/pools/:address', 'pools'],
    ['/fund/:ref', 'funding-pools'],
    ['/vouchers', 'membership'],
    ['/friend-market/accept', 'wagers'],
    ['/apps/:slug', 'miniapps'],
  ]

  it('App.jsx guards each of them with the surface tested here', () => {
    const app = readFileSync(resolve(__dirname, '../../App.jsx'), 'utf8')
    for (const [path, surface] of ROUTES) {
      expect(app, path).toMatch(new RegExp(`path="${path}" element={<SurfaceRoute surface="${surface}"`))
    }
  })

  for (const chainId of [61, 63]) {
    it.each(ROUTES)(`classic on ${chainId}: %s follows isSurfaceOffered(%s)`, async (pattern, surface) => {
      const path = pattern.replace(/:\w+/, 'x')
      await renderAt(path, guarded(surface), { chainId, pattern })
      const { whyNotOffered } = await import('../../config/surfaceAvailability')
      const reason = whyNotOffered(surface)
      if (reason) expect(screen.getByTestId('home').textContent).toBe(reason)
      else expect(screen.getByTestId('page')).toBeInTheDocument()
    })
  }
})

describe('section tabs and views', () => {
  const walletPage = async () => (await import('../../pages/WalletPage')).default
  const tradeSection = async () => (await import('../../components/fairwins/TradeSection')).default
  const earnPanel = async () => (await import('../../components/earn/EarnPanel')).default

  it.each([
    ['earn', 'not-in-edition'],
    ['predict', 'not-in-edition'],
    ['collectibles', 'not-in-edition'],
    ['assistant', 'no-gateway'],
    ['apps', 'not-on-network'],
    ['membership', 'not-on-network'],
  ])('classic on 61 sends ?tab=%s home (%s)', async (tab, reason) => {
    await renderAt(`/wallet?tab=${tab}`, walletPage)
    expect(screen.getByTestId('home').textContent).toBe(reason)
  })

  it.each(['custody', 'security'])('classic on 61 keeps ?tab=%s', async (tab) => {
    await renderAt(`/wallet?tab=${tab}`, walletPage)
    expect(screen.queryByTestId('home')).toBeNull()
  })

  it.each([
    [61, 'bridge', 'not-in-edition'],
    [61, 'perps', 'not-in-edition'],
    [61, 'hashprice', 'not-on-network'],
    [63, 'swap', 'not-on-network'],
  ])('classic on %i sends Trade ?view=%s home (%s)', async (chainId, view, reason) => {
    await renderAt(`/wallet?tab=trade&view=${view}`, tradeSection, { chainId })
    expect(screen.getByTestId('home').textContent).toBe(reason)
  })

  it.each(['constructor', 'toString', '__proto__', 'nothing-like-this'])(
    'a view id that is no view (?view=%s) falls back quietly, on both sections',
    async (view) => {
      // The id comes from a URL. `constructor` is a key of every object, so a plain lookup in the
      // view map returned a function and the availability table threw on it.
      await renderAt(`/wallet?tab=trade&view=${view}`, tradeSection, { chainId: 61 })
      expect(screen.queryByTestId('home')).toBeNull()
      expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Swap', 'Wrap'])
      cleanup()
      await renderAt(`/wallet?tab=earn&view=${view}`, earnPanel, { manifest: FAIRWINS, chainId: 80002 })
      expect(screen.queryByTestId('home')).toBeNull()
    },
  )

  it.each(['constructor', 'toString', '__proto__'])('a tab id that is no tab (?tab=%s) is not a surface', async (tab) => {
    buildAs(CLASSIC, 61)
    const { surfaceForNavItem, surfaceForView, isNavItemEnabledForTenant } = await import('../../config/appNav')
    expect(surfaceForNavItem(tab)).toBeNull()
    expect(surfaceForView(tab, 'swap')).toBeNull()
    expect(surfaceForView('trade', tab)).toBeNull()
    expect(isNavItemEnabledForTenant(tab)).toBe(true)
  })

  it('Trade shows only the views the build offers', async () => {
    await renderAt('/wallet?tab=trade', tradeSection, { chainId: 61 })
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Swap', 'Wrap'])
  })

  it('classic sends Earn ?view=stake home', async () => {
    await renderAt('/wallet?tab=earn&view=stake', earnPanel)
    expect(screen.getByTestId('home').textContent).toBe('not-in-edition')
  })

  it('the default tenant keeps every Trade view it had, and Stake', async () => {
    await renderAt('/wallet?tab=trade&view=bridge', tradeSection, { manifest: FAIRWINS, chainId: 80002 })
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Swap', 'Wrap', 'Bridge'])
    cleanup()
    await renderAt('/wallet?tab=earn', earnPanel, { manifest: FAIRWINS, chainId: 80002 })
    expect(screen.getByRole('button', { name: /^Stake/ })).toBeInTheDocument()
  })
})

describe('the notice on the home screen', () => {
  async function renderHome(entry, chainId = 61, manifest = CLASSIC) {
    buildAs(manifest, chainId)
    const { default: HomeScreen } = await import('../../components/fairwins/HomeScreen')
    render(<MemoryRouter initialEntries={[entry]}><HomeScreen /></MemoryRouter>)
  }

  it('states the reason a redirect carried, as a status, and can be dismissed', async () => {
    await renderHome({ pathname: '/app', state: { surfaceNotice: 'not-on-network' } })
    expect(screen.getByRole('status')).toHaveTextContent('not available on this network')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByTestId('surface-notice')).toBeNull()
  })

  it.each(['/app?mode=wager', '/app?kind=pool', '/app?mode=pay&chain=bitcoin&token=BTC'])(
    'says why for the link %s',
    async (path) => {
      await renderHome(path)
      expect(screen.getAllByTestId('surface-notice')).toHaveLength(1)
    },
  )

  it('says nothing to the default tenant', async () => {
    await renderHome('/app?mode=wager', 137, FAIRWINS)
    expect(screen.queryByTestId('surface-notice')).toBeNull()
  })
})

describe('a payment link for the other network (spec 128)', () => {
  it('is refused by name on the home screen, not applied to this network', async () => {
    buildAs(CLASSIC, 61)
    const { otherNetworkRefusal } = await import('../../config/bundle')
    const { default: HomeScreen } = await import('../../components/fairwins/HomeScreen')
    render(
      <MemoryRouter initialEntries={['/app?mode=pay&chain=63&asset=native']}>
        <HomeScreen />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('surface-notice')).toHaveTextContent(otherNetworkRefusal(63, 'This payment link'))
    expect(screen.getByTestId('surface-notice')).toHaveTextContent('for Ethereum Classic Mordor')
  })
})
