// Spec 128 (FR-017) — which host is asked for IPFS content, where uploads go, and whether
// WalletConnect exists. Every case asserts on the request itself: `fetch` is a spy, and connector
// creation is counted.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

// The real wagmi config, so the connector list is the app's own. Only WalletConnect is replaced:
// creating the real one opens its relay, and what is asked here is whether it is created at all.
const created = vi.hoisted(() => ({ walletConnect: [] }))
vi.mock('wagmi', async (importOriginal) => await importOriginal())
vi.mock('wagmi/connectors', async () => {
  const actual = await vi.importActual('wagmi/connectors')
  const { createConnector } = await vi.importActual('wagmi')
  const walletConnect = (options) => {
    created.walletConnect.push(options)
    return createConnector(() => ({
      id: 'walletConnect',
      name: 'WalletConnect',
      type: 'walletConnect',
      async setup() {},
      async getProvider() { return null },
    }))
  }
  walletConnect.type = 'walletConnect'
  return { ...actual, walletConnect }
})

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'
const SERVICE_VARS = [
  'VITE_PINATA_GATEWAY',
  'VITE_IPFS_GATEWAY',
  'VITE_MINIAPP_GATEWAY',
  'VITE_IPFS_UPLOAD_API',
  'VITE_PINATA_JWT',
  'VITE_PINATA_API_KEY',
  'VITE_PINATA_API_SECRET',
  'VITE_WALLETCONNECT_PROJECT_ID',
]

let fetchSpy
beforeEach(() => {
  created.walletConnect.length = 0
  fetchSpy = vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ IpfsHash: CID }),
    text: async () => '',
  }))
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  vi.unstubAllGlobals()
  restoreBuild()
})

function build(manifest, chainId = 63, env = {}) {
  buildAs(manifest, chainId)
  for (const name of SERVICE_VARS) vi.stubEnv(name, env[name] ?? '')
}
const requested = () => fetchSpy.mock.calls.map(([url]) => String(url))

const ipfsModules = async () => ({
  ipfs: await import('../../utils/ipfsService'),
  loader: await import('../../lib/miniapps/loader'),
})

// IPFS reading is the deployment's choice and the same for every tenant.
describe.each([
  ['classic', CLASSIC, 63],
  ['the default tenant', FAIRWINS, 137],
])('IPFS reads, %s', (_label, manifest, chainId) => {
  it('unset: the public gateway', async () => {
    build(manifest, chainId)
    const { ipfs, loader } = await ipfsModules()
    await ipfs.fetchByCid(CID)
    expect(requested()).toEqual([`https://gateway.pinata.cloud/ipfs/${CID}`])
    expect(loader.resolveMiniAppGateways()).toEqual(['https://gateway.pinata.cloud'])
  })

  it.each([
    ['VITE_IPFS_GATEWAY', 'http://127.0.0.1:8080'],
    ['VITE_PINATA_GATEWAY', 'https://ipfs.example'],
  ])('%s=%s: that gateway, and never the public one', async (name, url) => {
    build(manifest, chainId, { [name]: url })
    const { ipfs, loader } = await ipfsModules()
    await ipfs.fetchByCid(CID)
    expect(requested()).toEqual([`${url}/ipfs/${CID}`])
    expect(loader.resolveMiniAppGateways()).toEqual([url])
  })

  it('a mini-app gateway of its own: packages are not asked of the public one', async () => {
    build(manifest, chainId, { VITE_MINIAPP_GATEWAY: 'http://127.0.0.1:8080' })
    const { loader } = await ipfsModules()
    expect(loader.resolveMiniAppGateways()).toEqual(['http://127.0.0.1:8080'])
  })

  it('off: no read and no upload, whatever else is set, and it says why', async () => {
    build(manifest, chainId, {
      VITE_IPFS_GATEWAY: 'off',
      VITE_MINIAPP_GATEWAY: 'http://127.0.0.1:8080',
      VITE_PINATA_GATEWAY: 'https://ipfs.example',
      VITE_IPFS_UPLOAD_API: '/api/pinata',
      VITE_PINATA_JWT: 'dev',
    })
    const { ipfs, loader } = await ipfsModules()
    await expect(ipfs.fetchByCid(CID)).rejects.toThrow(/turned off/)
    await expect(ipfs.fetchEncryptedEnvelope(CID)).rejects.toThrow(/turned off/)
    await expect(ipfs.resolveUri(`ipfs://${CID}`)).rejects.toThrow(/turned off/)
    await expect(ipfs.checkGatewayHealth()).resolves.toBe(false)
    await expect(ipfs.uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(loader.resolveMiniAppGateways()).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('classic, which brings no service accounts', () => {
  it('uploads nothing, not even to its own origin, whatever credential was compiled in', async () => {
    build(CLASSIC, 63, { VITE_PINATA_JWT: 'published-secret' })
    const { uploadJson } = await import('../../utils/ipfsService')
    await expect(uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it.each(['/api/pinata', 'https://pin.example/pinning', 'http://127.0.0.1:9094'])(
    'uploads to the configured %s, with no credential',
    async (base) => {
      build(CLASSIC, 63, { VITE_IPFS_UPLOAD_API: base, VITE_PINATA_JWT: 'published-secret' })
      const { uploadJson } = await import('../../utils/ipfsService')
      await uploadJson({ a: 1 })
      expect(requested()).toEqual([`${base}/pinJSONToIPFS`])
      expect(fetchSpy.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' })
    },
  )

  it.each(['//evil.example', 'http://pin.example', 'pinata'])('does not take %s for an upload endpoint', async (base) => {
    build(CLASSIC, 63, { VITE_IPFS_UPLOAD_API: base })
    const { uploadJson } = await import('../../utils/ipfsService')
    await expect(uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('creates no WalletConnect connector, and keeps the others', async () => {
    build(CLASSIC)
    const { config } = await import('../../wagmi')
    expect(created.walletConnect).toEqual([])
    expect(config.connectors.map((c) => c.id)).toEqual(['injected', 'fairwinsPasskey'])
  })

  it('registers WalletConnect with the deployment project id', async () => {
    build(CLASSIC, 63, { VITE_WALLETCONNECT_PROJECT_ID: 'ours' })
    const { config } = await import('../../wagmi')
    expect(created.walletConnect.map((o) => o.projectId)).toEqual(['ours'])
    expect(config.connectors.map((c) => c.id)).toEqual(['injected', 'walletConnect', 'fairwinsPasskey'])
  })
})

describe('the default tenant with nothing set, as before', () => {
  it('uploads where it uploaded before', async () => {
    build(FAIRWINS, 137, { VITE_PINATA_JWT: 'dev', VITE_IPFS_UPLOAD_API: 'https://ignored.example' })
    const { uploadJson } = await import('../../utils/ipfsService')
    await uploadJson({ a: 1 })
    expect(requested()).toEqual(['https://api.pinata.cloud/pinning/pinJSONToIPFS'])
    expect(fetchSpy.mock.calls[0][1].headers.Authorization).toBe('Bearer dev')
  })

  it('posts to its same-origin proxy in a production build', async () => {
    build(FAIRWINS, 137)
    vi.stubEnv('PROD', true)
    const { uploadJson } = await import('../../utils/ipfsService')
    await uploadJson({ a: 1 })
    expect(requested()).toEqual(['/api/pinata/pinJSONToIPFS'])
  })

  it('keeps the fallback WalletConnect project id', async () => {
    build(FAIRWINS, 137)
    const { config } = await import('../../wagmi')
    expect(created.walletConnect.map((o) => o.projectId)).toEqual(['e7a122e5963ecec9bb2ab09e08bca54f'])
    expect(config.connectors.map((c) => c.id)).toEqual(['injected', 'walletConnect', 'fairwinsPasskey'])
  })
})
