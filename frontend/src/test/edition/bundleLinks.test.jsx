// Spec 128 (FR-002) — a link this build makes names its network, and a link naming another network
// is refused by name: a wager or pool id means something different there. The default tenant's
// links are unchanged, byte for byte.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const DEFAULT = readManifest('fairwins')
const REFUSAL =
  'This link is for Ethereum Classic Mordor. This app serves only Ethereum Classic. ' +
  'Use the app for Ethereum Classic Mordor.'
const MARKET = { id: '7', creator: '0xabc', stakeAmount: '5', stakeTokenSymbol: 'USC', acceptanceDeadline: 0 }
const CODE = 'able acid also apple'
const POOL = '0x1111111111111111111111111111111111111111'

afterEach(restoreBuild)

async function links(manifest, chainId) {
  buildAs(manifest, chainId)
  const { getMarketUrl } = await import('../../components/fairwins/marketHelpers')
  const claim = await import('../../utils/claimCode/deepLink')
  const funding = await import('../../lib/funding/deepLink')
  return {
    wager: getMarketUrl(MARKET),
    take: claim.buildTakeChallengeUrl(CODE),
    fund: funding.buildFundingPoolUrl({ address: POOL }),
    strip: claim.stripTakeChallengeParams,
    parseFunding: funding.parseFundingRef,
  }
}

const origin = () => window.location.origin

describe('links this build makes', () => {
  it('name their network in a single-network bundle', async () => {
    const made = await links(CLASSIC, 63)
    expect(made.wager).toBe(`${origin()}/friend-market/accept?marketId=7&creator=0xabc&stake=5&token=USC&deadline=&chain=63`)
    expect(made.take).toBe(`${origin()}/app?oc=take&code=able%20acid%20also%20apple&chain=63`)
    expect(made.fund).toBe(`${origin()}/fund/${POOL}?chain=63`)
    expect(made.parseFunding(made.fund)).toEqual({ address: POOL })
    expect(made.strip('?oc=take&code=x&chain=63&mode=wager')).toBe('?mode=wager')
  })

  it('are byte for byte what they were in the default tenant', async () => {
    const made = await links(DEFAULT, 137)
    expect(made.wager).toBe(`${origin()}/friend-market/accept?marketId=7&creator=0xabc&stake=5&token=USC&deadline=`)
    expect(made.take).toBe(`${origin()}/app?oc=take&code=able%20acid%20also%20apple`)
    expect(made.fund).toBe(`${origin()}/fund/${POOL}`)
    expect(made.strip('?oc=take&code=x&chain=63&mode=wager')).toBe('?chain=63&mode=wager')
  })
})

function Home() {
  const { state } = useLocation()
  return <div data-testid="home">{state?.surfaceNotice?.message ?? 'no-notice'}</div>
}

async function openGuarded(path, pattern, surface, { manifest = CLASSIC, chainId = 61 } = {}) {
  buildAs(manifest, chainId)
  const { default: SurfaceRoute } = await import('../../components/routing/SurfaceRoute')
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app" element={<Home />} />
        <Route path={pattern} element={<SurfaceRoute surface={surface}><div data-testid="page">page</div></SurfaceRoute>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('opening a link made on another network', () => {
  it.each([
    ['/friend-market/accept?marketId=7&chain=63', '/friend-market/accept', 'wagers'],
    [`/pools/${POOL}?chain=63`, '/pools/:address', 'pools'],
    [`/fund/${POOL}?chain=63`, '/fund/:ref', 'funding-pools'],
  ])('%s is refused by name', async (path, pattern, surface) => {
    await openGuarded(path, pattern, surface)
    expect(screen.getByTestId('home')).toHaveTextContent(REFUSAL)
    expect(screen.queryByTestId('page')).not.toBeInTheDocument()
  })

  it('is refused even where this network offers the surface', async () => {
    await openGuarded('/friend-market/accept?marketId=7&chain=61', '/friend-market/accept', 'wagers', { chainId: 63 })
    expect(screen.getByTestId('home')).toHaveTextContent('This link is for Ethereum Classic.')
  })

  it.each(['', '&chain=63'])('a wager link with "%s" opens on its own network', async (chain) => {
    await openGuarded(`/friend-market/accept?marketId=7${chain}`, '/friend-market/accept', 'wagers', { chainId: 63 })
    expect(screen.getByTestId('page')).toBeInTheDocument()
  })

  it('the default tenant ignores the parameter', async () => {
    await openGuarded('/friend-market/accept?marketId=7&chain=63', '/friend-market/accept', 'wagers', {
      manifest: DEFAULT,
      chainId: 137,
    })
    expect(screen.getByTestId('page')).toBeInTheDocument()
  })
})

const h = vi.hoisted(() => ({ payload: '', notify: null, lookup: [] }))

describe('an open-challenge link and a scanned one', () => {
  async function home(path, chainId) {
    buildAs(CLASSIC, chainId)
    vi.doMock('../../hooks', () => ({
      useWallet: () => ({ isConnected: false }),
      useWalletConnection: () => ({ connectWallet: vi.fn() }),
    }))
    vi.doMock('../../hooks/useUI', () => ({
      useModal: () => ({ showModal: vi.fn(), hideModal: vi.fn() }),
      useNotification: () => ({ showNotification: h.notify }),
    }))
    vi.doMock('../../contexts/FriendMarketsContext.js', () => ({ useFriendMarkets: () => ({ friendMarkets: [] }) }))
    vi.doMock('../../hooks/useMediaQuery', () => ({ useIsMobile: () => false }))
    vi.doMock('../../components/fairwins/UnifiedLookupModal', () => ({
      default: ({ isOpen, initialPhrase }) => (isOpen ? <div data-testid="lookup">{initialPhrase}</div> : null),
    }))
    for (const path of [
      '../../components/fairwins/PayPanel',
      '../../components/fairwins/RequestPanel',
      '../../components/fairwins/CreateChallengePanel',
      '../../components/fairwins/MyMarketsModal',
      '../../components/wallet/DeviceLossWarning',
      '../../components/fairwins/WagerActions',
      '../../components/fairwins/MembershipBanner',
      '../../components/fairwins/PolymarketTickerCrawler',
      '../../components/ui/PremiumPurchaseModal',
      '../../components/nav/SectionIconNav',
    ]) vi.doMock(path, () => ({ default: () => null }))
    const { default: HomeScreen } = await import('../../components/fairwins/HomeScreen')
    function Where() {
      return <div data-testid="where">{useLocation().search}</div>
    }
    render(
      <MemoryRouter initialEntries={[path]}>
        <HomeScreen />
        <Where />
      </MemoryRouter>,
    )
  }

  const take = (chain) => `/app?oc=take&code=${encodeURIComponent(CODE)}&chain=${chain}`

  it('on the other network is refused by name, and its words are never looked up', async () => {
    await home(take(61), 63)
    expect(
      await screen.findByText(/This link is for Ethereum Classic\. This app serves only Ethereum Classic Mordor\./),
    ).toBeInTheDocument()
    expect(screen.queryByTestId('lookup')).not.toBeInTheDocument()
    expect(screen.getByTestId('where').textContent).not.toMatch(/code=|chain=/)
  })

  it('on its own network opens the lookup and drops the parameters', async () => {
    await home(take(63), 63)
    expect(await screen.findByTestId('lookup')).toHaveTextContent(CODE)
    expect(screen.getByTestId('where').textContent).not.toMatch(/code=|chain=/)
  })

  it('scanned under the wager form, another network is refused by name and nothing opens', async () => {
    buildAs(CLASSIC, 63)
    vi.doUnmock('../../components/fairwins/WagerActions')
    vi.doMock('../../components/fairwins/FriendMarketsModal', () => ({ default: () => null }))
    vi.doMock('../../components/fairwins/GroupPoolModal', () => ({ default: () => null }))
    vi.doMock('../../hooks/useWagerActivity', () => ({ useWagerActivityOptional: () => null }))
    h.notify = vi.fn()
    const navigate = vi.fn()
    vi.doMock('react-router-dom', async (importOriginal) => ({
      ...(await importOriginal()),
      useNavigate: () => navigate,
    }))
    vi.doMock('../../hooks/useUI', () => ({ useNotification: () => ({ showNotification: h.notify }) }))
    vi.doMock('../../components/ui/QRScanner', () => ({
      default: ({ isOpen, onScanSuccess }) =>
        isOpen ? <button type="button" onClick={() => onScanSuccess(h.payload)}>simulate scan</button> : null,
    }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { default: WagerActions } = await import('../../components/fairwins/WagerActions')
    render(
      <MemoryRouter>
        <WagerActions />
      </MemoryRouter>,
    )
    h.payload = `${origin()}/friend-market/accept?marketId=7&chain=61`
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /scan/i }))
    await user.click(screen.getByRole('button', { name: 'simulate scan' }))
    expect(h.notify).toHaveBeenCalledWith(expect.stringContaining('This link is for Ethereum Classic.'), 'info')
    expect(navigate).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
    vi.doUnmock('react-router-dom')
  })
})
