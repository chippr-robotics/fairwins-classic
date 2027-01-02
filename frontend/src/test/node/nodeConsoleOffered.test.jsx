// Spec 129 — where the node console exists: in a copy of the app that a node serves, and nowhere
// else. Menu, search and routes ask the one question (`isSurfaceOffered('node-console')`).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild, stubServices } from '../edition/editionHarness'

const wallet = vi.hoisted(() => ({ openConnectModal: null }))
vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ isConnected: false, connectionStatus: 'disconnected', isConnectModalOpen: false, openConnectModal: wallet.openConnectModal }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => undefined }))
vi.mock('../../hooks/useMediaQuery', () => ({ useIsMobile: () => false }))
vi.mock('../../hooks/useChainTokens', () => ({ useChainTokens: () => ({ capabilities: {} }) }))

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

afterEach(() => {
  cleanup()
  restoreBuild()
})

async function load(manifest, chainId, { served }) {
  buildAs(manifest, chainId)
  stubServices()
  vi.stubEnv('VITE_RELAYER_URL', '')
  if (served) vi.stubEnv(chainId === 61 ? 'VITE_RPC_URL_ETC' : 'VITE_RPC_URL_MORDOR', 'same-origin')
  // The first import goes alone. `restoreBuild` and `buildAs` leave an unmock and a mock of the
  // tenant module queued, and the runner applies the queue on the next import. Imports started
  // together each start their own pass over it, so one pass can remove the mock the other has
  // just set, and the configuration then loads as the default tenant (seen in CI, and one run in
  // three under load).
  const surfaces = await import('../../config/surfaceAvailability')
  const [nav, index, drawer, route, wallet, provider, drawerContext] = await Promise.all([
    import('../../config/appNav'),
    import('../../config/navSearchIndex'),
    import('../../components/nav/AppNavDrawer'),
    import('../../components/routing/SurfaceRoute'),
    import('../../contexts/WalletContext.js'),
    import('../../contexts/NavDrawerContext.jsx'),
    import('../../contexts/NavDrawerContext.js'),
  ])
  return {
    surfaces,
    nav,
    index,
    SurfaceRoute: route.default,
    Drawer: drawer.default,
    WalletContext: wallet.WalletContext,
    NavDrawerProvider: provider.NavDrawerProvider,
    useNavDrawer: drawerContext.useNavDrawer,
  }
}

const nodeDestinations = ({ index }) => index.NAV_DESTINATIONS.filter((d) => d.navId === 'node').map((d) => d.id)

/** The rows of the open drawer, by label, and where it says the member is. */
function drawerRows({ Drawer, WalletContext, NavDrawerProvider, useNavDrawer }, path = '/app') {
  function OpenOnMount() {
    const { open } = useNavDrawer()
    useEffect(() => { open() }, [open])
    return null
  }
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <WalletContext.Provider value={{ loginMethod: 'injected' }}>
        <NavDrawerProvider>
          <OpenOnMount />
          <Drawer />
        </NavDrawerProvider>
      </WalletContext.Provider>
    </MemoryRouter>,
  )
  const rows = Array.from(document.querySelectorAll('.portal-nav-item-label')).map((el) => el.textContent)
  const active = document.querySelector('.portal-nav-item.active .portal-nav-item-label')?.textContent ?? null
  view.unmount()
  return { rows, active }
}

function Where() {
  const location = useLocation()
  return <div data-testid="where">{location.pathname}</div>
}

function renderRoute(SurfaceRoute, path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/node" element={<SurfaceRoute surface="node-console"><div>console</div></SurfaceRoute>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe.each([63, 61])('classic on %i, served by a node', (chainId) => {
  it('has the row, its search entries and its route', async () => {
    const mods = await load(CLASSIC, chainId, { served: true })
    expect(mods.surfaces.isSurfaceOffered('node-console')).toBe(true)
    expect(mods.nav.isNavItemEnabledForTenant('node')).toBe(true)
    expect(mods.nav.pathForNavItem('node')).toBe('/node')
    expect(drawerRows(mods).rows).toContain('Node')
    // Inside the console and inside one of its apps, the row is the one marked current.
    expect(drawerRows(mods, '/node').active).toBe('Node')
    expect(drawerRows(mods, '/node/mining').active).toBe('Node')
    expect(drawerRows(mods, '/app').active).not.toBe('Node')
    expect(nodeDestinations(mods)).toEqual([
      'node-mining', 'node-mining-stratum', 'node-status', 'node-peers', 'node-mempool', 'node-logs',
    ])
    for (const id of nodeDestinations(mods)) {
      expect(mods.index.pathForDestination(id)).toMatch(/^\/node\/(mining|node)(\?view=[a-z]+&|\?)focus=/)
    }
    renderRoute(mods.SurfaceRoute, '/node')
    expect(screen.getByText('console')).toBeInTheDocument()
  })

  // The words the edition's own spec searches for to show a surface is ABSENT (spec 128,
  // `61-classic-edition-absent.cy.js`). "pool" is the wager-pool word on this platform: a node
  // entry that answered it would make an absent surface look present.
  it('no console entry answers a search for a surface this edition may not have', async () => {
    const mods = await load(CLASSIC, chainId, { served: true })
    const { matchesQuery } = await import('../../lib/nav/navSearch')
    const entries = [
      { label: mods.nav.NODE_ITEM.label, keywords: mods.index.NAV_ITEM_TERMS.node },
      ...mods.index.NAV_DESTINATIONS.filter((d) => d.navId === 'node'),
    ]
    const answered = (query) => entries.filter((entry) => matchesQuery(entry, query)).map((entry) => entry.label)
    for (const query of [
      'pool', 'funding', 'predict', 'polymarket', 'bitcoin', 'earn', 'morpho', 'bridge', 'perps', 'member',
      'token mint', 'opensea', 'stake', 'hashprice',
    ]) {
      expect(answered(query), query).toEqual([])
    }
    // The check is not vacuous: these entries do answer their own words.
    expect(answered('mining')).not.toEqual([])
    expect(answered('mempool')).toEqual(['Pending transactions'])
  })
})

describe.each([
  ['classic read from a stated RPC URL', CLASSIC, 63],
  ['the default tenant', FAIRWINS, 137],
  ['the default tenant on a Mordor build', FAIRWINS, 63],
])('%s', (_, manifest, chainId) => {
  it('has no row, no search entry and no route', async () => {
    const mods = await load(manifest, chainId, { served: false })
    expect(mods.surfaces.isSurfaceOffered('node-console')).toBe(false)
    expect(mods.nav.isNavItemEnabledForTenant('node')).toBe(false)
    expect(drawerRows(mods).rows).not.toContain('Node')
    expect(nodeDestinations(mods)).toEqual([])
    renderRoute(mods.SurfaceRoute, '/node')
    expect(screen.queryByText('console')).toBeNull()
  })
})

describe('entering the app on the console is not met with a connect dialog', () => {
  const enter = async (manifest, chainId, served, path) => {
    const mods = await load(manifest, chainId, { served })
    localStorage.setItem('fairwins.entryGate.ack.v1', JSON.stringify({ at: 'earlier' }))
    window.history.replaceState({}, '', path)
    wallet.openConnectModal = vi.fn()
    const { default: AutoConnectPrompt } = await import('../../components/wallet/AutoConnectPrompt')
    render(<AutoConnectPrompt />)
    return { mods, prompted: wallet.openConnectModal.mock.calls.length }
  }
  afterEach(() => {
    window.history.replaceState({}, '', '/')
    localStorage.clear()
  })

  it.each(['/node', '/node/mining', '/node/node'])('classic served by a node, entered at %s: no prompt', async (path) => {
    expect((await enter(CLASSIC, 63, true, path)).prompted).toBe(0)
  })

  it('classic served by a node, entered anywhere else: prompted, as always', async () => {
    expect((await enter(CLASSIC, 63, true, '/app')).prompted).toBe(1)
    expect((await enter(CLASSIC, 63, true, '/nodes')).prompted).toBe(1)
  })

  it('a build with no console, entered at /node: prompted, as always', async () => {
    expect((await enter(CLASSIC, 63, false, '/node')).prompted).toBe(1)
    expect((await enter(FAIRWINS, 137, false, '/node/mining')).prompted).toBe(1)
  })
})

describe('the default tenant served by a node', () => {
  // The default tenant ships several networks in one bundle, so it cannot be a `same-origin`
  // build at all; and it does not enable the feature. Either alone keeps the console out.
  it('does not enable the feature', () => {
    expect(FAIRWINS.settings.features).not.toContain('node-console')
    expect(CLASSIC.settings.features).toContain('node-console')
  })
})
