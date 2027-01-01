// @vitest-environment-options { "url": "http://localhost:8546/app" }
//
// Spec 128 (host contract §2, §5) — a bundle built with `--rpc same-origin` is served by the node
// it reads. Every assertion about routing is on the REQUEST that leaves: the fake below records the
// URL and method of everything sent through `fetch`, and ethers is pointed at that same `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { buildAs, importConfig, readManifest, restoreBuild } from './editionHarness'

vi.unmock('ethers')
vi.unmock('../../lib/chains/publicClient')
vi.unmock('wagmi')
vi.unmock('wagmi/connectors')

const CLASSIC = readManifest('classic')
const ORIGIN = 'http://localhost:8546'
const MEMBER = 'https://my-node.example'
const ETC = 61
const MORDOR = 63

let sent = [] // { url, method }
let node // (url, method) => Response | Promise

const json = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), {
  status: 200,
  headers: { 'content-type': 'application/json' },
})

/** A node on `chainId` at every URL. */
const nodeOn = (chainId) => (url, method) =>
  json(method === 'eth_chainId' ? `0x${chainId.toString(16)}` : '0x10')

const href = (url) => new URL(url).href
const urls = () => [...new Set(sent.map((r) => href(r.url)))]
const methods = () => sent.map((r) => r.method)

async function fakeFetch(input, init) {
  const url = typeof input === 'string' ? input : (input.url ?? String(input))
  const raw = init?.body ?? (typeof input === 'string' ? undefined : await input.clone().text())
  const body = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw))
  const calls = Array.isArray(body) ? body : [body]
  for (const call of calls) sent.push({ url, method: call.method })
  const response = await node(url, calls[0].method)
  if (response.status !== 200) return response
  // Echo the caller's id: ethers and viem match replies by it.
  const text = await response.text()
  let reply
  try {
    reply = JSON.parse(text)
  } catch {
    return new Response(text, { status: 200 })
  }
  const answered = calls.map((call) => ({ ...reply, id: call.id }))
  return new Response(JSON.stringify(Array.isArray(body) ? answered : answered[0]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

async function load(chainId = ETC, { etc = 'same-origin', mordor = 'same-origin' } = {}) {
  buildAs(CLASSIC, chainId)
  vi.stubEnv('VITE_RPC_URL', '')
  vi.stubEnv('VITE_RPC_URL_ETC', etc)
  vi.stubEnv('VITE_RPC_URL_MORDOR', mordor)
  vi.stubEnv('VITE_RPC_URL_ETC_FAILOVER', '')
  const config = await importConfig()
  const { ethers } = await import('ethers')
  ethers.FetchRequest.registerGetUrl(async (req) => {
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: new TextDecoder().decode(req.body),
    })
    return {
      statusCode: response.status,
      statusMessage: '',
      headers: Object.fromEntries(response.headers),
      body: new Uint8Array(await response.arrayBuffer()),
    }
  })
  return {
    ...config,
    sameOrigin: await import('../../config/sameOriginRpc'),
    endpoints: await import('../../lib/network/rpcEndpoints'),
    store: await import('../../lib/network/endpointStore'),
    rpc: await import('../../utils/rpcProvider'),
    viemSeam: await import('../../lib/chains/publicClient'),
    check: await import('../../lib/network/nodeCheck'),
  }
}

// The three rails every read and every self-signed write goes through.
const RAILS = {
  ethers: async (app, id) => app.rpc.getReadProvider(id).getBlockNumber(),
  viem: async (app, id) => app.viemSeam.getPublicClient(id).request({ method: 'eth_blockNumber' }),
  wagmi: async (app, id) => {
    const { config } = await import('../../wagmi')
    return config.getClient({ chainId: id }).request({ method: 'eth_blockNumber' }, { retryCount: 0 })
  },
  passkey: async (app, id) => {
    const { defaultPublicClient } = await import('../../lib/passkey/smartAccount')
    return defaultPublicClient(id).request({ method: 'eth_blockNumber' }, { retryCount: 0 })
  },
}

beforeEach(() => {
  localStorage.clear()
  sent = []
  node = nodeOn(ETC)
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  restoreBuild()
})

describe('resolution', () => {
  it.each([ETC, MORDOR])('network %i: the build default is the origin that served the page', async (id) => {
    const app = await load(id)
    expect(app.networks.NETWORKS[id].rpcUrl).toBe(ORIGIN)
    expect(app.endpoints.getRpcUrlForChain(id)).toBe(ORIGIN)
    expect(app.contracts.NETWORK_CONFIG.rpcUrl).toBe(ORIGIN)
  })

  it('with the variables unset, the defaults are the public hosts and nothing is checked', async () => {
    const app = await load(ETC, { etc: '', mordor: '' })
    expect(app.networks.NETWORKS[ETC].rpcUrl).toBe('https://etc.etcdesktop.com')
    expect(app.networks.NETWORKS[MORDOR].rpcUrl).toBe('https://rpc.mordor.etccooperative.org')
    expect(app.sameOrigin.isSameOriginDefault(ETC)).toBe(false)
    expect(await app.check.checkNode(ETC)).toBeNull()
    await RAILS.viem(app, ETC)
    expect(urls()).toEqual(['https://etc.etcdesktop.com/'])
    expect(methods()).toEqual(['eth_blockNumber'])
  })

  it('with a URL, that URL is used as written and nothing is checked', async () => {
    const app = await load(ETC, { etc: 'https://etc.example.org' })
    expect(app.contracts.NETWORK_CONFIG.rpcUrl).toBe('https://etc.example.org')
    await RAILS.wagmi(app, ETC)
    expect(urls()).toEqual(['https://etc.example.org/'])
    expect(methods()).toEqual(['eth_blockNumber'])
  })

  it('is a build value only: a member cannot enter it', async () => {
    const app = await load()
    expect(app.store.validateRpcUrl('same-origin').ok).toBe(false)
  })
})

describe.each(Object.keys(RAILS))('the %s rail', (rail) => {
  it.each([ETC, MORDOR])('network %i: sends to the origin, after asking it for its chain id', async (id) => {
    node = nodeOn(id)
    const app = await load(id)
    await RAILS[rail](app, id)
    expect(urls()).toEqual([`${ORIGIN}/`])
    expect(methods()).toEqual(['eth_chainId', 'eth_blockNumber'])
  })

  it('a member endpoint still wins', async () => {
    // The origin answers another chain: if anything were read from it the answer would show.
    node = (url, method) => nodeOn(url.startsWith(MEMBER) ? ETC : MORDOR)(url, method)
    const app = await load()
    app.store.saveEndpointSettings(ETC, { url: MEMBER })
    await RAILS[rail](app, ETC)
    expect(href(sent[0].url)).toBe(`${MEMBER}/`)
    // ethers' failover set starts every member, so the origin may be asked its chain id. No more.
    const toOrigin = sent.filter((r) => href(r.url) === `${ORIGIN}/`).map((r) => r.method)
    expect(toOrigin).toEqual(rail === 'ethers' ? ['eth_chainId'] : [])
  })

  it('a node on another chain is sent the chain id question and nothing else', async () => {
    node = nodeOn(MORDOR)
    const app = await load(ETC)
    await expect(RAILS[rail](app, ETC)).rejects.toThrow()
    await expect(RAILS[rail](app, ETC)).rejects.toThrow()
    expect(methods()).toEqual(['eth_chainId'])
    expect(app.check.getNodeVerdict(ETC)).toMatchObject({ state: 'mismatch', reportedChainId: MORDOR })
  })

  it('an unreachable node is unreadable, not a mismatch, and the call settles', async () => {
    node = () => Promise.reject(new TypeError('connection refused'))
    const app = await load(ETC)
    await expect(RAILS[rail](app, ETC)).rejects.toThrow()
    expect(app.check.getNodeVerdict(ETC)).toMatchObject({ state: 'unreadable', reportedChainId: null })
    expect(methods()).toEqual(['eth_chainId'])
  })
})

it('a member endpoint that fails falls back to the origin only through the same check', async () => {
  node = (url, method) => (url.startsWith(MEMBER) ? new Response('', { status: 500 }) : nodeOn(MORDOR)(url, method))
  const app = await load(ETC)
  app.store.saveEndpointSettings(ETC, { url: MEMBER })
  await expect(RAILS.viem(app, ETC)).rejects.toThrow()
  await expect(RAILS.wagmi(app, ETC)).rejects.toThrow()
  const toOrigin = sent.filter((r) => href(r.url) === `${ORIGIN}/`)
  expect(toOrigin.map((r) => r.method)).toEqual(['eth_chainId'])
})

it('a same-origin Mordor build keeps the public host out from behind a member endpoint', async () => {
  node = () => new Response('', { status: 500 })
  const app = await load(MORDOR)
  app.store.saveEndpointSettings(MORDOR, { url: MEMBER, failoverUrl: 'https://second.example' })
  await expect(RAILS.wagmi(app, MORDOR)).rejects.toThrow()
  expect(urls()).not.toContain('https://rpc.mordor.etccooperative.org/')
  expect(urls()).toContain(`${MEMBER}/`)
})

describe.each(['ethers', 'viem', 'passkey'])('a member who typed this origin themselves, with a key (%s)', (rail) => {
  it('is their own endpoint: it is not checked a second time', async () => {
    const app = await load(ETC)
    app.store.saveEndpointSettings(ETC, { url: ORIGIN, authMode: 'header', authHeaderName: 'x-api-key', authToken: 'k' })
    await RAILS[rail](app, ETC)
    expect(app.check.getNodeVerdict(ETC)).toBeNull()
  })
})

describe('what the serving host answered', () => {
  it.each([
    ['a static host refusing POST', () => new Response('<h1>no</h1>', { status: 405 }), 'not-rpc'],
    ['a static host with no POST at all', () => new Response('', { status: 501 }), 'not-rpc'],
    ['a static host with no such path', () => new Response('', { status: 404 }), 'not-rpc'],
    ['the app page returned for POST', () => new Response('<!doctype html>', { status: 200 }), 'not-rpc'],
    ['a server error', () => new Response('', { status: 503 }), 'unreadable'],
    ['a rate limit', () => new Response('', { status: 429 }), 'unreadable'],
  ])('%s is %s', async (_name, answer, state) => {
    node = answer
    const app = await load(ETC)
    expect((await app.check.checkNode(ETC)).state).toBe(state)
  })

  it('a node that never answers is unreadable after the deadline', async () => {
    node = () => new Promise(() => {})
    const app = await load(ETC)
    vi.useFakeTimers()
    const asked = app.check.checkNode(ETC)
    await vi.advanceTimersByTimeAsync(app.check.NODE_CHECK_TIMEOUT_MS)
    await expect(asked).resolves.toMatchObject({ state: 'unreadable' })
  })

  it('an unreadable node is asked again, and read once it answers', async () => {
    node = () => new Response('', { status: 503 })
    const app = await load(ETC)
    await expect(RAILS.viem(app, ETC)).rejects.toThrow()
    node = nodeOn(ETC)
    await app.check.checkNode(ETC, { again: true })
    await expect(RAILS.viem(app, ETC)).resolves.toBe('0x10')
  })
})

describe('with no page', () => {
  it('there is no endpoint, no guessed host, and loading does not throw', async () => {
    vi.stubGlobal('window', undefined)
    const app = await load(ETC)
    expect(app.networks.NETWORKS[ETC].rpcUrl).toBeNull()
    expect(app.contracts.NETWORK_CONFIG.rpcUrl).toBe('')
    expect(app.rpc.getReadProvider(ETC)).toBeNull()
    expect(app.rpc.makeReadProvider(app.networks.NETWORKS[ETC].rpcUrl, ETC)).toBeNull()
    expect(app.viemSeam.getPublicClient(ETC)).toBeNull()
    await expect(RAILS.wagmi(app, ETC)).rejects.toThrow(/No RPC endpoint is configured/)
    expect(sent).toEqual([])
  })
})

describe('what a member is told', () => {
  async function notice() {
    const { default: NodeCheckNotice } = await import('../../components/network/NodeCheckNotice')
    const { MemoryRouter } = await import('react-router-dom')
    return render(
      <MemoryRouter>
        <NodeCheckNotice />
      </MemoryRouter>,
    )
  }

  it('names both networks on a mismatch and offers Network settings', async () => {
    node = nodeOn(MORDOR)
    await load(ETC)
    await notice()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'This node is on Ethereum Classic Mordor, this app is built for Ethereum Classic. Nothing is read from it.',
    )
    expect(screen.getByRole('link', { name: 'Network settings' })).toHaveAttribute('href', '/wallet?tab=network')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
  })

  it('says a static host does not answer chain requests', async () => {
    node = () => new Response('', { status: 501 })
    await load(ETC)
    await notice()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'served by a host that does not answer chain requests',
    )
  })

  it('says nothing when the node is right', async () => {
    const app = await load(ETC)
    await notice()
    await waitFor(() => expect(app.check.getNodeVerdict(ETC)?.state).toBe('ok'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says nothing and asks nothing where the member set their own endpoint', async () => {
    node = nodeOn(MORDOR)
    const app = await load(ETC)
    app.store.saveEndpointSettings(ETC, { url: MEMBER })
    await notice()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(sent).toEqual([])
  })

  it('the endpoint form names the default as the node serving the app', async () => {
    const app = await load(ETC)
    const { default: NetworkEndpointForm } = await import('../../components/account/NetworkEndpointForm')
    render(<NetworkEndpointForm network={app.networks.NETWORKS[ETC]} />)
    expect(screen.getByLabelText('RPC URL')).toHaveAttribute('placeholder', ORIGIN)
    expect(screen.getByText(/Leave empty to use the app default/)).toHaveTextContent(
      `the node serving this app, ${ORIGIN}`,
    )
  })

  it('the Network panel names the default as the node serving the app', async () => {
    const app = await load(ETC)
    const { default: NetworkPanel } = await import('../../components/account/NetworkPanel')
    const wagmi = await import('wagmi')
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const { MemoryRouter } = await import('react-router-dom')
    const { config } = await import('../../wagmi')
    const { WalletContext } = await import('../../contexts/WalletContext.js')
    render(
      <wagmi.WagmiProvider config={config} reconnectOnMount={false}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <WalletContext.Provider value={{ isConnected: false }}>
              <NetworkPanel />
            </WalletContext.Provider>
          </MemoryRouter>
        </QueryClientProvider>
      </wagmi.WagmiProvider>,
    )
    // One card each for Ethereum Classic and Mordor, both same-origin in this build.
    expect(screen.getAllByText('App default: the node serving this app')).toHaveLength(2)
    expect(screen.getAllByText(ORIGIN)).toHaveLength(2)
    // No wallet is connected, so no network may say it is.
    expect(screen.queryByText('Connected')).toBeNull()
    expect(app.sameOrigin.isSameOriginDefault(ETC)).toBe(true)
  })
})
