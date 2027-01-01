// Spec 128 (T043) — a classic build sends a member nowhere but a block explorer of its own
// networks, its own legal pages, its docs and its own support channels. The components are the real
// ones; every anchor on screen and every `window.open` is held to that list.
//
// The same renders on the default tenant must still find the venue links, which is what shows the
// render reaches them.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const ACCOUNT = '0x1111111111111111111111111111111111111111'
const chain = vi.hoisted(() => ({ id: 63 }))
const notify = vi.hoisted(() => vi.fn())
const scanned = vi.hoisted(() => ({ text: '' }))

const wallet = () => ({
  address: ACCOUNT, account: ACCOUNT, chainId: chain.id, isConnected: true, provider: null,
  signer: null, loginMethod: 'injected', balances: {}, connectors: [],
  isConnectModalOpen: true, openConnectModal: () => {}, closeConnectModal: () => {}, connectWallet: () => {},
})
vi.mock('../../hooks', () => ({ useWallet: () => wallet(), useWeb3: () => wallet() }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => wallet() }))
vi.mock('../../hooks/useWeb3', () => ({ useWeb3: () => wallet() }))
vi.mock('../../hooks/useUI', () => ({ useNotification: () => ({ showNotification: notify }) }))
vi.mock('../../hooks/useConnectorAvailability', () => ({ useConnectorAvailability: () => ({}) }))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => chain.id }))
vi.mock('../../hooks/usePolymarketMarket', () => ({
  usePolymarketMarket: () => ({ market: { slug: 'will-it', question: 'Will it?', outcomes: [{ name: 'Yes' }, { name: 'No' }] }, isLoading: false }),
}))
vi.mock('../../components/fairwins/FriendMarketsModal', () => ({ default: () => null }))
vi.mock('../../components/fairwins/GroupPoolModal', () => ({ default: () => null }))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ identity: { mode: 'personal' }, isVault: false, isLegacy: false }),
}))
vi.mock('../../hooks/useSwapBalances', () => ({ useSwapBalances: () => ({ balances: {}, refresh: () => {} }) }))
vi.mock('../../hooks/useDex', () => ({
  useDex: () => ({
    loading: false, quotingPrice: false, swap: () => {}, getBestQuoteOn: async () => null,
    slippage: 50, setSlippage: () => {}, dexProvider: null, network: null, tradingAddress: ACCOUNT,
  }),
}))
vi.mock('wagmi', async (importOriginal) => ({
  ...(await importOriginal()),
  useAccount: () => ({}),
  useSwitchChain: () => ({ switchChain: () => {}, switchChainAsync: async () => {}, isPending: false }),
}))
vi.mock('../../hooks/useOpenChallengeAccept', () => ({ useOpenChallengeAccept: () => ({ accept: () => {}, busy: false }) }))
vi.mock('../../hooks/useOpenChallengeCodeVault', () => ({ useOpenChallengeCodeVault: () => ({ canUse: false }) }))
vi.mock('../../components/ui/QRScanner', () => ({
  default: ({ isOpen, onScanSuccess }) =>
    isOpen ? <button onClick={() => onScanSuccess(scanned.text)}>scan it</button> : null,
}))

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

async function build(manifest, chainId) {
  chain.id = chainId
  buildAs(manifest, chainId)
  // A deployment may set both; each brings links of its own.
  vi.stubEnv('VITE_MORDOR_FAUCET', 'https://faucet.example')
  vi.stubEnv('VITE_ORACLE_MODELS', 'all')
}

afterEach(() => {
  cleanup()
  notify.mockClear()
  localStorage.clear()
  restoreBuild()
  vi.restoreAllMocks()
})

const SURFACES = {
  'landing page': async () => {
    const { default: LandingPage } = await import('../../components/LandingPage')
    return <LandingPage />
  },
  'network settings': async () => {
    const { default: NetworkPanel } = await import('../../components/account/NetworkPanel')
    return <NetworkPanel />
  },
  'swap ticket': async () => {
    const { default: TradePanel } = await import('../../components/fairwins/TradePanel')
    return <TradePanel />
  },
  'connect modal': async () => {
    const { default: ConnectModal } = await import('../../components/wallet/ConnectModal')
    return <ConnectModal />
  },
  'development banner': async () => {
    const { default: Banner } = await import('../../components/ui/DevelopmentWarningBanner')
    return <Banner />
  },
  'oracle challenge': async () => {
    const { default: TakeChallengePanel } = await import('../../components/fairwins/TakeChallengePanel')
    const { WalletContext } = await import('../../contexts/WalletContext')
    const { ResolutionType } = await import('../../constants/wagerDefaults')
    const match = {
      wagerId: 4n,
      wager: { resolutionType: ResolutionType.Polymarket, polymarketConditionId: `0x${'ab'.repeat(32)}` },
      terms: { marketSlug: 'will-it', question: 'Will it?', sideLabels: ['Yes', 'No'] },
      termsUnavailable: false,
      needsMembership: false,
    }
    return (
      <WalletContext.Provider value={wallet()}>
        <TakeChallengePanel code="river tiger kite zoo" match={match} onClose={() => {}} />
      </WalletContext.Provider>
    )
  },
  ...Object.fromEntries(
    ['/terms', '/risk', '/privacy'].map((path) => [
      `legal document ${path}`,
      async () => {
        const { default: LegalDocPage } = await import('../../pages/legal/LegalDocPage')
        return <LegalDocPage docId={path.slice(1)} />
      },
    ]),
  ),
}

/** Every off-app address on screen, with every disclosure opened. */
async function linksOn(surface) {
  render(<MemoryRouter>{await SURFACES[surface]()}</MemoryRouter>)
  const found = new Set()
  const read = () => {
    for (const a of document.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href')
      if (/^https?:\/\//i.test(href)) found.add(href)
    }
  }
  read()
  for (const header of document.querySelectorAll('button[aria-expanded="false"]')) {
    fireEvent.click(header)
    read()
  }
  return [...found]
}

async function allowedHosts() {
  const { NETWORKS } = await import('../../config/networks')
  const { identity } = CLASSIC
  return new Set(
    [
      NETWORKS[61].explorer.baseUrl,
      NETWORKS[63].explorer.baseUrl,
      identity.docsUrl,
      identity.appUrl,
      ...Object.values(identity.social ?? {}),
    ].map((url) => new URL(url).host.toLowerCase()),
  )
}

describe.each([61, 63])('classic on chain %i', (chainId) => {
  it.each(Object.keys(SURFACES))('%s links only to its explorers, legal pages, docs and support', async (surface) => {
    await build(CLASSIC, chainId)
    const links = await linksOn(surface)
    const allowed = await allowedHosts()
    expect(links.filter((href) => !allowed.has(new URL(href).host.toLowerCase()))).toEqual([])
  })
})

describe('the default tenant keeps its links, on the same renders', () => {
  it.each([
    ['network settings', 63, 'etcswap'],
    ['swap ticket', 61, 'etcswap'],
    ['connect modal', 63, 'ethereum.org'],
    ['network settings', 63, 'faucet.example'],
    ['landing page', 137, 'chain.link'],
    ['development banner', 63, 'chipprbots.com'],
    ['oracle challenge', 137, 'polymarket.com'],
  ])('%s', async (surface, chainId, host) => {
    await build(FAIRWINS, chainId)
    const links = await linksOn(surface)
    expect(links.map((href) => new URL(href).host).join(' ')).toContain(host)
  })
})

describe('a scanned code that is not a link to this app', () => {
  async function scan(manifest, chainId) {
    await build(manifest, chainId)
    scanned.text = 'https://somewhere.example/pay'
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { default: WagerActions } = await import('../../components/fairwins/WagerActions')
    const view = render(<MemoryRouter><WagerActions /></MemoryRouter>)
    fireEvent.click(view.getByRole('button', { name: /scan/i }))
    fireEvent.click(view.getByRole('button', { name: 'scan it' }))
    return { open, confirm }
  }

  it('is not opened by classic, and the member is told', async () => {
    const { open, confirm } = await scan(CLASSIC, 63)
    expect(open).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('nothing was opened'), 'info')
  })

  it('is still offered by the default tenant', async () => {
    const { open } = await scan(FAIRWINS, 137)
    expect(open).toHaveBeenCalledWith('https://somewhere.example/pay', '_blank', 'noopener,noreferrer')
  })
})

describe('the link kinds', () => {
  it('only venue links are withheld', async () => {
    await build(CLASSIC, 61)
    const { linkOutAllowed } = await import('../../config/externalServices')
    expect(['explorer', 'legal', 'support', 'venue'].map(linkOutAllowed)).toEqual([true, true, true, false])
    expect(() => linkOutAllowed('other')).toThrow(/Unknown link kind/)
  })
})
