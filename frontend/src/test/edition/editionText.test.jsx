// Spec 128 (FR-014, SC-002) — what a classic build says names no network or venue it does not have.
//
// The page components are the real ones; only the wallet, session and data hooks are stood in.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild, SERVICE_ENV, stubServices } from './editionHarness'

const chain = vi.hoisted(() => ({ id: 61 }))
const ACCOUNT = '0x1111111111111111111111111111111111111111'

const wallet = () => ({
  address: ACCOUNT, account: ACCOUNT, chainId: chain.id, isConnected: true,
  provider: null, signer: null, loginMethod: 'injected', balances: {},
  openConnectModal: () => {}, connectWallet: () => {}, disconnectWallet: () => {},
})
vi.mock('../../hooks', () => ({
  useWallet: () => wallet(),
  useWeb3: () => wallet(),
  useWalletRoles: () => ({ roles: [], hasRole: () => false, blockchainSynced: true }),
  useWalletConnection: () => wallet(),
}))
vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => wallet(),
  useWalletConnection: () => wallet(),
  useWalletRoles: () => ({ roles: [], hasRole: () => false }),
}))
vi.mock('../../hooks/useWeb3', () => ({ useWeb3: () => wallet() }))
vi.mock('../../hooks/useUI', () => ({
  useModal: () => ({ showModal: () => {}, hideModal: () => {} }),
  useNotification: () => ({ showNotification: () => {} }),
}))
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => ({ isInitialized: false }) }))
vi.mock('../../hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({
    preferences: {}, setPolymarketCategories: () => {},
    setShowTestnetAssets: () => {}, setShowZeroBalances: () => {},
  }),
}))
vi.mock('../../hooks/useRoleDetails', () => ({ useRoleDetails: () => ({ getRoleDetails: () => null }) }))
vi.mock('../../hooks/useMediaQuery', () => ({ useIsMobile: () => false }))
vi.mock('../../hooks/useChainTokens', async () => {
  // The real capabilities and names of whatever network the test build is on.
  return {
    useChainTokens: () => {
      const net = globalThis.__editionNet
      return {
        chainId: net.chainId, capabilities: net.capabilities, networkName: net.name,
        native: net.nativeCurrency.symbol, stable: net.stablecoin?.symbol,
      }
    },
  }
})
vi.mock('../../contexts/FriendMarketsContext.js', () => ({ useFriendMarkets: () => ({ friendMarkets: [] }) }))

const stub = vi.hoisted(() => () => ({ default: () => null }))
// Chrome that names nothing and needs providers of its own.
vi.mock('../../components/Header', stub)
vi.mock('../../components/nav/SectionIconNav', stub)
vi.mock('../../components/wallet/DeviceLossWarning', stub)
// Home panels with their own wallet and chain plumbing; their titles are on the home screen itself.
vi.mock('../../components/fairwins/PayPanel', stub)
vi.mock('../../components/fairwins/RequestPanel', stub)
vi.mock('../../components/fairwins/MembershipBanner', stub)
vi.mock('../../components/fairwins/FriendMarketsModal', stub)
vi.mock('../../components/fairwins/GroupPoolModal', stub)
vi.mock('../../components/fairwins/MyMarketsModal', stub)
vi.mock('../../components/fairwins/UnifiedLookupModal', stub)
vi.mock('../../components/ui/QRScanner', stub)

const CLASSIC = readManifest('classic')

// Whole words, case-sensitive: "Base" the network, not "based" or "database".
const FOREIGN = [
  'Polygon', 'Amoy', 'POL', 'MATIC', 'Arbitrum', 'Base', 'Optimism', 'Sepolia', 'Hoodi',
  'Polymarket', 'OpenSea', 'Hyperliquid', 'GMX', 'Gains', 'Bitcoin', 'Solana',
]
const wordsIn = (words, text) =>
  words.filter((word) => new RegExp(`(?<![A-Za-z])${word}(?![A-Za-z])`).test(text))
const foreignIn = (text) => wordsIn(FOREIGN, text)
// A bundle is one network's: its sibling's name is foreign too.
const SIBLING = { 61: ['Mordor', 'METC'], 63: [] }

/** Text a member reads or a screen reader says: text nodes and naming attributes. */
const spoken = (root) =>
  [
    root.textContent,
    ...[...root.querySelectorAll('[aria-label],[title],[placeholder],[alt]')].flatMap((el) =>
      ['aria-label', 'title', 'placeholder', 'alt'].map((a) => el.getAttribute(a) ?? ''),
    ),
  ].join(' \n ')

async function build(chainId, services = {}) {
  chain.id = chainId
  buildAs(CLASSIC, chainId)
  stubServices(services)
  const { NETWORKS } = await import('../../config/networks')
  globalThis.__editionNet = NETWORKS[chainId]
}

afterEach(() => {
  cleanup()
  delete globalThis.__editionNet
  localStorage.clear()
  restoreBuild()
})

it('the matcher finds whole words only', () => {
  expect(foreignIn('A database based on POLICY, Gainsboro')).toEqual([])
  expect(foreignIn('Send on Base or Polygon Amoy for POL.')).toEqual(['Polygon', 'Amoy', 'POL', 'Base'])
})

describe.each([61, 63])('classic on chain %i', (chainId) => {
  it('landing page', async () => {
    await build(chainId)
    const { default: LandingPage } = await import('../../components/LandingPage')
    render(<MemoryRouter><LandingPage /></MemoryRouter>)
    const text = spoken(document.body)
    expect(text).toContain('Ethereum Classic')
    const modules = [...document.querySelectorAll('#modules h3')].map((h) => h.textContent)
    expect(modules).toEqual(
      chainId === 61 ? ['Swaps'] : ['Peer-to-peer wagers', 'Group and funding pools'],
    )
    expect(document.querySelector('a[href*="polymarket"]')).toBeNull()
    expect(foreignIn(text)).toEqual([])
    expect(wordsIn(SIBLING[chainId], text)).toEqual([])
  })

  it('menu and search: labels, summaries and keywords', async () => {
    await build(chainId)
    const nav = await import('../../config/appNav')
    const index = await import('../../config/navSearchIndex')
    const { destinationAvailable } = await import('../../lib/nav/destinationAvailability')
    const items = [nav.HOME_ITEM, nav.PORTFOLIO_ITEM, ...nav.NAV_GROUPS.flatMap((g) => g.items), ...index.OFF_MENU_ITEMS]
    const text = JSON.stringify([
      nav.NAV_GROUPS.map((g) => g.label),
      items.map((item) => [item.label, index.NAV_ITEM_TERMS[item.id]]),
      index.NAV_DESTINATIONS.filter((d) => destinationAvailable(d, { isPasskey: true, chainId })).map(
        (d) => [d.label, d.summary, d.keywords],
      ),
    ])
    // Search keywords are lower case, so they are matched without regard to case. "Capital gains"
    // is a tax term, not the Gains venue.
    const searched = text.replace(/capital gains/gi, '')
    const hits = FOREIGN.filter((w) => new RegExp(`(?<![A-Za-z])${w}(?![A-Za-z])`, 'i').test(searched))
    expect(hits).toEqual([])
  })

  it('Settings, every card open', async () => {
    await build(chainId)
    const { default: WalletPage } = await import('../../pages/WalletPage')
    render(
      <MemoryRouter initialEntries={['/wallet?tab=settings']}>
        <Routes><Route path="/wallet" element={<WalletPage />} /></Routes>
      </MemoryRouter>,
    )
    const seen = []
    const closed = () => [...document.querySelectorAll('button[aria-expanded="false"]')]
    for (const header of closed()) {
      fireEvent.click(header)
      seen.push(spoken(document.body))
    }
    const text = seen.join(' \n ')
    // No other cohort, so no switch between cohorts.
    expect(text).not.toContain('Show testnet tokens')
    expect(text).toContain('Show zero-balance assets')
    expect(wordsIn(SIBLING[chainId], text)).toEqual([])
    expect(text).toContain('Ethereum Classic')
    expect(text).not.toContain('Markets')
    expect(foreignIn(text)).toEqual([])
  })

  // The wager mode is read twice: as a bare RPC build, and with an upload endpoint.
  const modes = [['pay', {}], ['request', {}], ...(chainId === 61 ? [] : [['wager', {}], ['wager', SERVICE_ENV]])]
  it.each(modes)('home screen, %s %o', async (mode, services) => {
    await build(chainId, services)
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => [] }))
    vi.stubGlobal('fetch', fetchMock)
    const { default: HomeScreen } = await import('../../components/fairwins/HomeScreen')
    render(<MemoryRouter initialEntries={[`/app?mode=${mode}`]}><HomeScreen /></MemoryRouter>)
    const text = spoken(document.body)
    if (mode === 'wager') {
      expect(text.includes('Arbitrator')).toBe(true)
      expect(text).not.toContain('Oracle Settles')
      // An edition that hides what it lacks does not mention the missing service either.
      expect(text).not.toContain('IPFS')
    }
    expect(foreignIn(text)).toEqual([])
    const asked = fetchMock.mock.calls.map(([url]) => String(url)).join(' ')
    expect(asked).not.toMatch(/polymarket|coingecko/i)
    vi.unstubAllGlobals()
  })
})

describe('network names come from the build', () => {
  it('the staging banner', async () => {
    for (const [mode, name] of [['mainnet', 'Ethereum Classic'], ['testnet', 'test network (Mordor)']]) {
      await build(mode === 'mainnet' ? 61 : 63)
      vi.stubEnv('VITE_STAGING_BANNER', mode)
      const { default: StagingBanner } = await import('../../components/ui/StagingBanner')
      render(<StagingBanner />)
      expect(document.body.textContent).toContain(name)
      expect(foreignIn(document.body.textContent)).toEqual([])
      cleanup()
      restoreBuild()
    }
  })

  it('and reads as before for the default tenant', async () => {
    for (const [mode, words] of [
      ['mainnet', 'on the live Polygon estate.'],
      ['testnet', 'on test networks (Amoy / Mordor).'],
    ]) {
      buildAs(readManifest('fairwins'), 137)
      vi.stubEnv('VITE_STAGING_BANNER', mode)
      const { default: StagingBanner } = await import('../../components/ui/StagingBanner')
      render(<StagingBanner />)
      expect(document.body.textContent).toContain(words)
      cleanup()
      restoreBuild()
    }
  })
})
