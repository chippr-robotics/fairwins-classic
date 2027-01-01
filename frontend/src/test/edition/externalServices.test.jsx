// Spec 128 (FR-017) — an edition that configured no service asks no default host for one. Every
// case asserts on the request itself: `fetch` is a spy, and connector creation is counted.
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

describe('classic with no service configured', () => {
  it('reads nothing from IPFS, and says why', async () => {
    build(CLASSIC)
    const ipfs = await import('../../utils/ipfsService')
    const { resolveMiniAppGateways } = await import('../../lib/miniapps/loader')
    await expect(ipfs.fetchByCid(CID)).rejects.toThrow(/no IPFS gateway/)
    await expect(ipfs.fetchEncryptedEnvelope(CID)).rejects.toThrow(/no IPFS gateway/)
    await expect(ipfs.resolveUri(`ipfs://${CID}`)).rejects.toThrow(/no IPFS gateway/)
    await expect(ipfs.checkGatewayHealth()).resolves.toBe(false)
    expect(resolveMiniAppGateways()).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('uploads nothing, not even to its own origin, whatever credential was compiled in', async () => {
    build(CLASSIC, 63, { VITE_PINATA_JWT: 'published-secret' })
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
})

describe('classic with each service configured', () => {
  it('asks the configured gateway', async () => {
    build(CLASSIC, 63, { VITE_IPFS_GATEWAY: 'https://ipfs.example/' })
    const { fetchByCid } = await import('../../utils/ipfsService')
    const { resolveMiniAppGateways } = await import('../../lib/miniapps/loader')
    await fetchByCid(CID)
    expect(requested()).toEqual([`https://ipfs.example/ipfs/${CID}`])
    expect(resolveMiniAppGateways()).toEqual(['https://ipfs.example'])
  })

  it.each(['/api/pinata', 'https://pin.example/pinning'])('uploads to the configured %s, with no credential', async (base) => {
    build(CLASSIC, 63, { VITE_IPFS_UPLOAD_API: base, VITE_PINATA_JWT: 'published-secret' })
    const { uploadJson } = await import('../../utils/ipfsService')
    await uploadJson({ a: 1 })
    expect(requested()).toEqual([`${base}/pinJSONToIPFS`])
    expect(fetchSpy.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' })
  })

  it.each(['//evil.example', 'http://pin.example', 'pinata'])('does not take %s for an upload endpoint', async (base) => {
    build(CLASSIC, 63, { VITE_IPFS_UPLOAD_API: base })
    const { uploadJson } = await import('../../utils/ipfsService')
    await expect(uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('registers WalletConnect with the deployment project id', async () => {
    build(CLASSIC, 63, { VITE_WALLETCONNECT_PROJECT_ID: 'ours' })
    const { config } = await import('../../wagmi')
    expect(created.walletConnect.map((o) => o.projectId)).toEqual(['ours'])
    expect(config.connectors.map((c) => c.id)).toEqual(['injected', 'walletConnect', 'fairwinsPasskey'])
  })
})

describe('the default tenant with nothing set, as before', () => {
  it('reads from the public Pinata gateway', async () => {
    build(FAIRWINS, 137)
    const { fetchByCid } = await import('../../utils/ipfsService')
    await fetchByCid(CID)
    expect(requested()).toEqual([`https://gateway.pinata.cloud/ipfs/${CID}`])
  })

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
