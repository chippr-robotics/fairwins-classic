// Spec 128, member IPFS settings: the member's choice comes before the build's, every existing
// reader follows it without a reload, and what is asked of which address is asserted on `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readManifest, restoreBuild, stubServices } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'
const NODE = 'http://127.0.0.1:5001'

let fetchSpy
beforeEach(() => {
  localStorage.clear()
  fetchSpy = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ Hash: CID, IpfsHash: CID }) }))
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  restoreBuild()
})

async function load(manifest = CLASSIC, env = {}, chainId = 63) {
  buildAs(manifest, chainId)
  stubServices(env)
  vi.stubEnv('VITE_IPFS_UPLOAD_API', env.VITE_IPFS_UPLOAD_API ?? '')
  return {
    store: await import('../../lib/network/ipfsSettingsStore'),
    services: await import('../../config/externalServices'),
    constants: await import('../../constants/ipfs'),
    ipfs: await import('../../utils/ipfsService'),
    loader: await import('../../lib/miniapps/loader'),
    surfaces: await import('../../config/surfaceAvailability'),
  }
}
const urls = () => fetchSpy.mock.calls.map(([url]) => String(url))

describe('reading: member, then build, then the public gateway', () => {
  it('follows a change with the modules already loaded', async () => {
    const m = await load(CLASSIC, { VITE_IPFS_GATEWAY: 'https://build.example', VITE_MINIAPP_GATEWAY: 'https://apps.example' })
    expect(m.constants.IPFS_GATEWAY).toBe('https://build.example')
    m.store.saveIpfsGateway({ mode: 'member', url: 'http://127.0.0.1:8080/' })
    expect(m.constants.IPFS_GATEWAY).toBe('http://127.0.0.1:8080')
    expect(m.constants.PINATA_CONFIG.GATEWAY).toBe('http://127.0.0.1:8080')
    expect(m.loader.resolveMiniAppGateways()).toEqual(['http://127.0.0.1:8080'])
    await m.ipfs.fetchByCid(CID)
    expect(urls()).toEqual([`http://127.0.0.1:8080/ipfs/${CID}`])
    m.store.saveIpfsGateway({ mode: 'default' })
    expect(m.constants.IPFS_GATEWAY).toBe('https://build.example')
  })

  it('off: nothing is read or uploaded, and it says the member turned it off', async () => {
    const m = await load(CLASSIC, { VITE_IPFS_UPLOAD_API: 'https://pin.example' })
    m.store.saveIpfsGateway({ mode: 'off' })
    expect(m.constants.IPFS_GATEWAY).toBeNull()
    expect(m.loader.resolveMiniAppGateways()).toEqual([])
    expect(m.services.ipfsUploadEndpoint()).toBeNull()
    expect(m.services.wagerTermsStorage()).toBe('inline')
    expect(m.services.NO_IPFS_STORAGE_TEXT).toMatch(/Network settings/)
    expect(m.surfaces.whyNotOffered('miniapps')).toBe('no-service')
    await expect(m.ipfs.fetchByCid(CID)).rejects.toThrow(/turned off in your Network settings/)
    await expect(m.ipfs.uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a member can name a gateway where the build turned reading off', async () => {
    const m = await load(CLASSIC, { VITE_IPFS_GATEWAY: 'off' })
    expect(m.services.ipfsReadGateway()).toBeNull()
    m.store.saveIpfsGateway({ mode: 'member', url: 'https://mine.example' })
    expect(m.services.ipfsReadGateway()).toBe('https://mine.example')
  })

  it('is read from storage at load, with no wallet', async () => {
    localStorage.setItem('fw_global_prefs', JSON.stringify({ ipfs_services: { gateway: { mode: 'off' } } }))
    const m = await load()
    expect(m.constants.IPFS_GATEWAY).toBeNull()
  })

  it('does not apply to a tenant with its own accounts', async () => {
    localStorage.setItem('fw_global_prefs', JSON.stringify({ ipfs_services: { gateway: { mode: 'off' } } }))
    const m = await load(FAIRWINS, {}, 137)
    expect(m.services.memberIpfsSettingsOffered()).toBe(false)
    expect(m.constants.IPFS_GATEWAY).toBe('https://gateway.pinata.cloud')
  })

  it.each(['http://gateway.example', 'http://[::1]:8080', 'https://g.example/?key=1', 'https://u:p@g.example', 'ipfs'])(
    'does not keep %s',
    async (url) => {
      const m = await load()
      expect(m.store.validateGatewayEntry({ mode: 'member', url }).ok).toBe(false)
      m.store.saveIpfsGateway({ mode: 'member', url })
      expect(m.services.ipfsReadGateway()).toBe('https://gateway.pinata.cloud')
    },
  )
})

describe('uploading to the member’s endpoint', () => {
  it('a node: multipart add, credential in a header and not in the URL', async () => {
    const m = await load()
    expect(m.services.ipfsUploadEndpoint()).toBeNull()
    m.store.saveIpfsUpload({ mode: 'member', apiType: 'node', url: `${NODE}/api/v0`, authMode: 'bearer', authToken: 'sekret' })
    // Terms stay in the wager: the other party could not count on reading this member's node.
    expect(m.services.wagerTermsStorage()).toBe('inline')
    await expect(m.ipfs.uploadJson({ a: 1 })).resolves.toMatchObject({ cid: CID })
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe(`${NODE}/api/v0/add?cid-version=1&pin=true`)
    expect(init.headers).toEqual({ Authorization: 'Bearer sekret' })
    expect(init.redirect).toBe('error')
    expect(init.body).toBeInstanceOf(FormData)
    expect(await init.body.get('file').text()).toBe('{"a":1}')
  })

  it('a pinning service: pinJSONToIPFS with the named header, instead of the build endpoint', async () => {
    const m = await load(CLASSIC, { VITE_IPFS_UPLOAD_API: 'https://build.example/pinning' })
    m.store.saveIpfsUpload({ mode: 'member', apiType: 'pinning', url: 'https://pin.example/p', authMode: 'header', authHeaderName: 'x-api-key', authToken: 'sekret' })
    await m.ipfs.uploadJson({ a: 1 })
    expect(urls()).toEqual(['https://pin.example/p/pinJSONToIPFS'])
    expect(fetchSpy.mock.calls[0][1].headers).toEqual({ 'x-api-key': 'sekret', 'Content-Type': 'application/json' })
  })

  it.each([
    ['a refusal', async () => ({ ok: false, status: 401, text: async () => 'sekret' }), /HTTP 401/],
    ['no network', async () => Promise.reject(new Error('sekret https://pin.example/k')), /could not reach https:\/\/pin\.example\/…/],
    ['no content identifier', async () => ({ ok: true, json: async () => ({ Hash: 'sekret', IpfsHash: 'sekret' }) }), /content identifier/],
  ])('%s: the error says so and quotes neither the key nor the answer', async (_label, answer, expected) => {
    const m = await load()
    m.store.saveIpfsUpload({ mode: 'member', url: 'https://pin.example/k', authMode: 'bearer', authToken: 'sekret' })
    fetchSpy.mockImplementation(answer)
    const error = await m.ipfs.uploadJson({ a: 1 }).catch((e) => e)
    expect(error.message).toMatch(expected)
    expect(error.message).not.toContain('sekret')
  })

  it('off beats a build endpoint', async () => {
    const m = await load(CLASSIC, { VITE_IPFS_UPLOAD_API: 'https://build.example' })
    m.store.saveIpfsUpload({ mode: 'off' })
    expect(m.services.ipfsUploadEndpoint()).toBeNull()
    await expect(m.ipfs.uploadJson({ a: 1 })).rejects.toThrow(/no IPFS upload service/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
