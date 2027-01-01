// @vitest-environment-options { "url": "http://localhost:8546/app" }
//
// Spec 128 (host contract §2, §5) — a bundle built with `--rpc same-origin` is served by the node
// it reads. Every assertion about routing is on the REQUEST that leaves: the fake below records the
// URL and method of everything sent through `fetch`, and ethers is pointed at that same `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { buildAs, importConfig, readManifest, restoreBuild } from './editionHarness'

vi.unmock('ethers')
vi.unmock('../../lib/chains/publicClient')
vi.unmock('wagmi')
vi.unmock('wagmi/connectors')

const CLASSIC = readManifest('classic')
const ORIGIN = 'http://localhost:8546'
const MEMBER = 'https://my-node.example'
// By origin, not by prefix: a prefix also matches https://my-node.example.other
const isMember = (url) => new URL(url).origin === MEMBER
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

async function load(
  chainId = ETC,
  { etc = 'same-origin', mordor = 'same-origin', manifest = CLASSIC, global = '', failover = '' } = {},
) {
  buildAs(manifest, chainId)
  vi.stubEnv('VITE_RPC_URL', global)
  vi.stubEnv('VITE_RPC_URL_ETC', etc)
  vi.stubEnv('VITE_RPC_URL_MORDOR', mordor)
  vi.stubEnv('VITE_RPC_URL_ETC_FAILOVER', failover)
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
    node = (url, method) => nodeOn(isMember(url) ? ETC : MORDOR)(url, method)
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
  node = (url, method) => (isMember(url) ? new Response('', { status: 500 }) : nodeOn(MORDOR)(url, method))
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

describe('an answer that is not a chain id', () => {
  it.each([
    ['empty', ''],
    ['a bare 0x', '0x'],
    ['zero', '0x0'],
    ['a decimal string', '61'],
    ['a number', 61],
    ['null', null],
    ['an object', { chainId: '0x3d' }],
    ['absurdly long', `0x${'f'.repeat(40)}`],
    ['padded', ' 0x3d'],
  ])('%s is not JSON-RPC, never a mismatch', async (_name, result) => {
    node = () => json(result)
    const app = await load(ETC)
    expect(await app.check.checkNode(ETC)).toMatchObject({ state: 'not-rpc', reportedChainId: null })
  })

  it('upper-case hex is read', async () => {
    node = () => json('0X3D')
    const app = await load(ETC)
    expect((await app.check.checkNode(ETC)).state).toBe('ok')
  })
})

describe('a node repointed while the app is open', () => {
  const show = (state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  afterEach(() => delete document.visibilityState)

  async function opened() {
    const app = await load(ETC)
    const { default: NodeCheckNotice } = await import('../../components/network/NodeCheckNotice')
    const { MemoryRouter } = await import('react-router-dom')
    render(
      <MemoryRouter>
        <NodeCheckNotice />
      </MemoryRouter>,
    )
    await waitFor(() => expect(app.check.getNodeVerdict(ETC)?.state).toBe('ok'))
    return app
  }

  it('is read as this network until the tab is hidden and shown, then refused', async () => {
    const app = await opened()
    node = nodeOn(MORDOR)
    // The limit of an `ok` verdict, stated in the notice's comment.
    await expect(RAILS.viem(app, ETC)).resolves.toBe('0x10')
    await expect(RAILS.ethers(app, ETC)).resolves.toBe(16)
    show('hidden')
    expect(methods().filter((m) => m === 'eth_chainId')).toHaveLength(1)
    show('visible')
    await waitFor(() => expect(app.check.getNodeVerdict(ETC)?.state).toBe('mismatch'))
    sent = []
    await expect(RAILS.viem(app, ETC)).rejects.toThrow()
    await expect(RAILS.wagmi(app, ETC)).rejects.toThrow()
    expect(sent).toEqual([])
  })

  /** A node whose next chain-id answer waits until `answer(response)`; other calls are instant. */
  function slowNode() {
    let answer
    const held = new Promise((resolve) => (answer = resolve))
    node = (url, method) => (method === 'eth_chainId' ? held : json('0x10'))
    return answer
  }

  it.each(['viem', 'wagmi', 'ethers', 'passkey'])(
    'holds %s requests while it is being asked again, so none reaches a repointed node',
    async (rail) => {
      const app = await opened()
      if (rail === 'wagmi') await import('../../wagmi')
      const answer = slowNode()
      show('visible')
      sent = []
      const call = RAILS[rail](app, ETC)
      const refused = expect(call).rejects.toThrow()
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(sent).toEqual([])
      answer(json('0x3f'))
      await refused
      expect(sent).toEqual([])
    },
  )

  it('lets a held request through when the second ask goes unanswered', async () => {
    const app = await opened()
    const answer = slowNode()
    show('visible')
    sent = []
    const call = RAILS.viem(app, ETC)
    answer(new Response('', { status: 503 }))
    await expect(call).resolves.toBe('0x10')
    expect(methods()).toEqual(['eth_blockNumber'])
  })

  it('is under way before anything else that listens for the tab coming back', async () => {
    const app = await load(ETC)
    const seen = []
    // Registered before the notice, as another library's focus refetch may be, and reaching the
    // check in the same tick (the rails reach it later, after the notice's listener has run).
    const read = () =>
      app.check.nodeCheckedFetch(ETC)(window.location.origin, {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber' }),
      })
    const other = () => {
      if (app.check.getNodeVerdict(ETC)) seen.push(read().then(() => 'sent', () => 'refused'))
    }
    document.addEventListener('visibilitychange', other)
    try {
      const { default: NodeCheckNotice } = await import('../../components/network/NodeCheckNotice')
      const { MemoryRouter } = await import('react-router-dom')
      render(
        <MemoryRouter>
          <NodeCheckNotice />
        </MemoryRouter>,
      )
      await waitFor(() => expect(app.check.getNodeVerdict(ETC)?.state).toBe('ok'))
      node = nodeOn(MORDOR)
      sent = []
      show('visible')
      await expect(seen[0]).resolves.toBe('refused')
      expect(methods()).toEqual(['eth_chainId'])
    } finally {
      document.removeEventListener('visibilitychange', other)
    }
  })

  it('a node that does not answer the second time keeps what it said the first', async () => {
    const app = await opened()
    node = () => new Response('', { status: 503 })
    show('visible')
    await waitFor(() => expect(methods()).toEqual(['eth_chainId', 'eth_chainId']))
    await app.check.checkNode(ETC, { revalidate: true })
    expect(app.check.getNodeVerdict(ETC).state).toBe('ok')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('no second host behind the serving node', () => {
  const STRAY = 'https://stray.example'

  it.each(Object.keys(RAILS))('an inherited failover is dropped, so the %s rail stays on the node', async (rail) => {
    node = () => new Response('', { status: 500 })
    const app = await load(ETC, { failover: STRAY })
    expect(app.networks.NETWORKS[ETC].rpcFailoverUrl).toBeNull()
    await expect(RAILS[rail](app, ETC)).rejects.toThrow()
    expect(urls()).toEqual([`${ORIGIN}/`])
  })

  it.each(Object.keys(RAILS))('VITE_RPC_URL does not replace the node on the %s rail', async (rail) => {
    const app = await load(ETC, { global: STRAY })
    expect(app.contracts.NETWORK_CONFIG.rpcUrl).toBe(ORIGIN)
    await RAILS[rail](app, ETC)
    expect(urls()).toEqual([`${ORIGIN}/`])
  })
})

it('VITE_RPC_URL does not stand behind a member endpoint either', async () => {
  // Every endpoint fails after the chain id, so the whole list of legs is walked.
  node = (url, method) => (method === 'eth_chainId' ? json('0x3d') : new Response('', { status: 500 }))
  const app = await load(ETC, { global: 'https://stray.example' })
  app.store.saveEndpointSettings(ETC, { url: MEMBER })
  await expect(RAILS.wagmi(app, ETC)).rejects.toThrow()
  expect(urls()).not.toContain('https://stray.example/')
  expect(urls()).toContain(`${ORIGIN}/`)
})

// `wallet_addEthereumChain` is what a wallet that does not know a chain is told to read.
describe('what a wallet is handed', () => {
  const ACCOUNT = '0x1234567890123456789012345678901234567890'

  function injectedWallet(startOn) {
    const asked = []
    let chainId = startOn
    window.ethereum = {
      on() {},
      removeListener() {},
      async request({ method, params }) {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ACCOUNT]
        if (method === 'eth_chainId') return `0x${chainId.toString(16)}`
        if (method === 'wallet_switchEthereumChain') {
          throw Object.assign(new Error('Unrecognized chain ID'), { code: 4902 })
        }
        if (method === 'wallet_addEthereumChain') {
          asked.push(params[0])
          chainId = Number(params[0].chainId)
          return null
        }
        throw Object.assign(new Error('unsupported'), { code: 4200 })
      },
    }
    return asked
  }
  afterEach(() => delete window.ethereum)

  async function addChain(from, to, options) {
    await load(ETC, options)
    const asked = injectedWallet(from)
    const { config } = await import('../../wagmi')
    const actions = await import('wagmi/actions')
    const injected = config.connectors.find((c) => c.id === 'injected')
    await actions.connect(config, { connector: injected })
    await actions.switchChain(config, { chainId: to })
    expect(asked).toHaveLength(1)
    return asked[0]
  }

  const NODE_BUILD = { mordor: '' }
  const DEFAULT_BUILD = { etc: '', mordor: '' }

  it('the build network in a same-origin build: the serving node', async () => {
    const params = await addChain(MORDOR, ETC, NODE_BUILD)
    expect(params).toMatchObject({ chainId: '0x3d', rpcUrls: [ORIGIN] })
    expect(JSON.stringify(params)).not.toContain('etcdesktop')
  })

  it('the other network in a same-origin build: the public host, which is the one disclosed', async () => {
    const params = await addChain(ETC, MORDOR, NODE_BUILD)
    expect(params).toMatchObject({ chainId: '0x3f', rpcUrls: [PUBLIC[MORDOR]] })
    const { walletHostFor } = await import('../../config/sameOriginRpc')
    expect(walletHostFor(MORDOR)).toBe(new URL(PUBLIC[MORDOR]).host)
    expect(walletHostFor(ETC)).toBeNull()
  })

  it.each([
    [MORDOR, ETC, '0x3d', 'Ethereum Classic', 'ETC', 'Ether', 'https://etc.blockscout.com'],
    [ETC, MORDOR, '0x3f', 'Mordor', 'METC', 'Mordor Ether', 'https://etc-mordor.blockscout.com'],
  ])('a default build, %i to %i: the params are today’s', async (from, to, hex, chainName, symbol, name, explorer) => {
    const params = await addChain(from, to, DEFAULT_BUILD)
    expect(params).toEqual({
      chainId: hex,
      chainName,
      nativeCurrency: { decimals: 18, name, symbol },
      rpcUrls: [PUBLIC[to]],
      blockExplorerUrls: [explorer],
    })
  })

  it.each([
    ['--rpc default', CLASSIC],
    ['the default tenant', readManifest('fairwins')],
  ])('%s leaves every chain definition as it was', async (_name, manifest) => {
    await load(ETC, { ...DEFAULT_BUILD, manifest })
    const { chains } = await import('../../wagmi')
    const { walletHostFor } = await import('../../config/sameOriginRpc')
    for (const chain of chains) {
      if (chain.rpcUrls.public) expect(chain.rpcUrls.public).toEqual(chain.rpcUrls.default)
      expect(walletHostFor(chain.id)).toBeNull()
    }
    expect(chains.find((c) => c.id === ETC).rpcUrls.default.http).toEqual([PUBLIC[ETC]])
    expect(chains.find((c) => c.id === MORDOR).rpcUrls.default.http).toEqual([PUBLIC[MORDOR]])
  })

  it.each([
    ['https://node.example', 'https://node.example', null],
    ['http://localhost:8546', 'http://localhost:8546', null],
    ['http://127.0.0.1:8546', 'http://127.0.0.1:8546', null],
    ['http://192.168.1.20:8546', PUBLIC[ETC], 'etc.etcdesktop.com'],
    ['http://localhost.example.org:8546', PUBLIC[ETC], 'etc.etcdesktop.com'],
  ])('served from %s, the wallet is given %s', async (origin, url, disclosed) => {
    vi.resetModules()
    vi.stubGlobal('window', { location: new URL(origin) })
    const pure = await import('../../config/sameOriginRpc')
    pure.applySameOriginRpc({ [ETC]: { chainId: ETC, rpcUrl: 'same-origin' } }, ETC)
    expect(pure.walletRpcUrl(ETC, PUBLIC[ETC])).toBe(url)
    expect(pure.walletHostFor(ETC)).toBe(disclosed)
  })
})

describe('a switch offer names the host the wallet will be given', () => {
  async function panel(options) {
    await load(ETC, options)
    const { default: NetworkPanel } = await import('../../components/account/NetworkPanel')
    const wagmi = await import('wagmi')
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
    const { MemoryRouter } = await import('react-router-dom')
    const { config } = await import('../../wagmi')
    render(
      <wagmi.WagmiProvider config={config} reconnectOnMount={false}>
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <NetworkPanel />
          </MemoryRouter>
        </QueryClientProvider>
      </wagmi.WagmiProvider>,
    )
  }

  it('on the Network panel, beside the other network only', async () => {
    await panel({ mordor: '' })
    expect(screen.getAllByText(/it will be given/).map((n) => n.textContent)).toEqual([
      'If your wallet does not already know Ethereum Classic Mordor, it will be given rpc.mordor.etccooperative.org to reach it.',
    ])
  })

  it('and not at all in a default build', async () => {
    await panel({ etc: '', mordor: '' })
    expect(screen.queryByText(/it will be given/)).toBeNull()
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
  async function notice(walletChainId) {
    const { default: NodeCheckNotice } = await import('../../components/network/NodeCheckNotice')
    const { MemoryRouter } = await import('react-router-dom')
    const { WalletContext } = await import('../../contexts/WalletContext.js')
    return render(
      <MemoryRouter>
        <WalletContext.Provider value={{ chainId: walletChainId }}>
          <NodeCheckNotice />
        </WalletContext.Provider>
      </MemoryRouter>,
    )
  }

  it('says this copy has no endpoint for the other network the wallet is on', async () => {
    await load(ETC, { mordor: '' })
    await notice(MORDOR)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This copy of the app has no endpoint for Ethereum Classic Mordor.',
    )
    expect(screen.getByRole('link', { name: 'Network settings' })).toHaveAttribute('href', '/wallet?tab=network')
  })

  it('says nothing about that network once the member has set an endpoint for it', async () => {
    const app = await load(ETC, { mordor: '' })
    app.store.saveEndpointSettings(MORDOR, { url: MEMBER })
    await notice(MORDOR)
    await waitFor(() => expect(app.check.getNodeVerdict(ETC)?.state).toBe('ok'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('the endpoint form says the other network has no default', async () => {
    const app = await load(ETC, { mordor: '' })
    const { default: NetworkEndpointForm } = await import('../../components/account/NetworkEndpointForm')
    render(<NetworkEndpointForm network={app.networks.NETWORKS[MORDOR]} />)
    expect(screen.getByText(/has no default endpoint for this network/)).toBeInTheDocument()
    expect(screen.queryByText(/Leave empty/)).toBeNull()
  })

  it('names both networks on a mismatch and offers Network settings', async () => {
    node = nodeOn(MORDOR)
    await load(ETC)
    await notice()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'This node is on Ethereum Classic Mordor, this app is built for Ethereum Classic. Nothing is read from it.',
    )
    expect(screen.getByRole('link', { name: 'Network settings' })).toHaveAttribute('href', '/wallet?tab=network')
  })

  it('asks again only when the member presses Try again, and drops the notice once the node is right', async () => {
    node = nodeOn(MORDOR)
    const app = await load(ETC)
    await notice()
    const again = await screen.findByRole('button', { name: 'Try again' })
    node = nodeOn(ETC)
    // Nothing polls: a repointed node is not noticed by itself, and a read does not re-ask.
    await expect(RAILS.viem(app, ETC)).rejects.toThrow()
    expect(methods()).toEqual(['eth_chainId'])
    fireEvent.click(again)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(methods()).toEqual(['eth_chainId', 'eth_chainId'])
    await expect(RAILS.viem(app, ETC)).resolves.toBe('0x10')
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
    // Ethereum Classic is this node. Mordor has no default in this copy.
    expect(screen.getAllByText('App default: the node serving this app')).toHaveLength(1)
    expect(screen.getAllByText(ORIGIN)).toHaveLength(1)
    expect(screen.getByText('No endpoint in this copy')).toBeInTheDocument()
    expect(screen.getByText('No endpoint configured')).toBeInTheDocument()
    // No wallet is connected, so no network may say it is.
    expect(screen.queryByText('Connected')).toBeNull()
    expect(app.sameOrigin.isSameOriginDefault(ETC)).toBe(true)
  })
})

const PUBLIC = { [ETC]: 'https://etc.etcdesktop.com', [MORDOR]: 'https://rpc.mordor.etccooperative.org' }

// What `build-edition` really does: only the build network's variable is set.
const nodeBuild = (id) => load(id, id === ETC ? { mordor: '' } : { etc: '' })

describe.each([
  [ETC, MORDOR],
  [MORDOR, ETC],
])('a same-origin build for %i has no default for %i', (build, other) => {
  it('in the network map', async () => {
    const app = await nodeBuild(build)
    expect(app.networks.NETWORKS[other]).toMatchObject({ rpcUrl: null, rpcFailoverUrl: null })
    expect(app.endpoints.getRpcUrlForChain(other)).toBeNull()
    expect(app.viemSeam.getPublicClient(other)).toBeNull()
    expect(app.rpc.getReadProvider(other)).toBeNull()
    // A URL a caller brought does not stand in for the default.
    expect(app.rpc.makeReadProvider(PUBLIC[other], other)).toBeNull()
  })

  it.each(Object.keys(RAILS))('the %s rail sends nothing', async (rail) => {
    const app = await nodeBuild(build)
    await expect(RAILS[rail](app, other)).rejects.toThrow()
    expect(sent).toEqual([])
  })

  it('the passkey client is still built, and refuses when used', async () => {
    await nodeBuild(build)
    const { defaultPublicClient } = await import('../../lib/passkey/smartAccount')
    expect(() => defaultPublicClient(other)).not.toThrow()
  })

  it('the legacy provider getter does not answer from the build network', async () => {
    await nodeBuild(build)
    const { getProvider } = await import('../../utils/blockchainService')
    expect(getProvider(other)).toBeNull()
  })

  it.each(Object.keys(RAILS))('a member endpoint for it still works on the %s rail', async (rail) => {
    node = nodeOn(other)
    const app = await nodeBuild(build)
    app.store.saveEndpointSettings(other, { url: MEMBER })
    await RAILS[rail](app, other)
    expect(urls()).toEqual([`${MEMBER}/`])
  })

  it('the legacy provider getter reads the member endpoint for it', async () => {
    node = nodeOn(other)
    const app = await nodeBuild(build)
    app.store.saveEndpointSettings(other, { url: MEMBER })
    const { getProvider } = await import('../../utils/blockchainService')
    await getProvider(other).getBlockNumber()
    expect(urls()).toEqual([`${MEMBER}/`])
  })
})

describe.each([
  ['a classic build with --rpc default', CLASSIC],
  ['the default tenant', readManifest('fairwins')],
])('%s keeps both public defaults', (_name, manifest) => {
  it.each([ETC, MORDOR])('built for %i', async (build) => {
    const app = await load(build, { etc: '', mordor: '', manifest })
    for (const id of [ETC, MORDOR]) {
      expect(app.networks.NETWORKS[id].rpcUrl).toBe(PUBLIC[id])
      expect(app.sameOrigin.hasNoBuildEndpoint(id)).toBe(false)
    }
    await RAILS.viem(app, ETC)
    await RAILS.wagmi(app, MORDOR)
    expect(urls()).toEqual([`${PUBLIC[ETC]}/`, `${PUBLIC[MORDOR]}/`])
  })
})

it('a URL for the build network leaves the other network its default', async () => {
  const app = await load(ETC, { etc: 'https://etc.example.org', mordor: '' })
  expect(app.networks.NETWORKS[MORDOR].rpcUrl).toBe(PUBLIC[MORDOR])
})

// The edition's bundle check reads this literal out of the built files. Joined here so that the
// one copy of it stays in `config/sameOriginRpc.js`.
describe('the resolver mark', () => {
  const MARK = ['fairwins', 'same-origin-rpc', 'v1'].join(':')
  const mark = () => document.documentElement.dataset.fwRpcResolver

  beforeEach(() => delete document.documentElement.dataset.fwRpcResolver)

  it('is set when the sentinel is resolved', async () => {
    await load(ETC)
    expect(mark()).toBe(MARK)
  })

  it('is not set when the default is unset or a URL', async () => {
    const app = await load(ETC, { etc: 'https://etc.example.org', mordor: '' })
    app.sameOrigin.resolveBuildRpcUrl(undefined)
    expect(mark()).toBeUndefined()
  })
})

// A reader that asks the seam only when `rpcUrl` is set would also skip a member's endpoint on a
// network with no build default. Bridge and Supply are left out: Ethereum Classic hosts neither.
it('no reader of a build default skips the seam for a network that has none', () => {
  const skip = new Set(['BridgeView.jsx', 'SupplySheet.jsx'])
  const gate = /\?\.rpcUrl\s+\?\s|rpcUrl \? makeReadProvider|!\w+\?\.rpcUrl|!rpcUrl \|\||!\(rpcUrl/
  const src = join(__dirname, '..', '..')
  const offenders = readdirSync(src, { recursive: true })
    .filter((file) => /\.jsx?$/.test(file) && !file.startsWith('test') && !file.includes('__tests__'))
    .filter((file) => !skip.has(file.split('/').pop()))
    .filter((file) => {
      const text = readFileSync(join(src, file), 'utf8')
      return gate.test(text) && !text.includes('hasNoBuildEndpoint(')
    })
  expect(offenders).toEqual([])
})
