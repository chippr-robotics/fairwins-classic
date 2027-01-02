// Spec 128 — the one table that says whether a feature exists on a network.
//
// The expectations below are the deployment record read by a person, written out. If a contract
// is deployed to Ethereum Classic, or the `classic` manifest enables a feature, a row here
// changes, and it should: that is the moment the surface appears for members.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readFeatureCatalog, readManifest, restoreBuild, SERVICE_ENV, stubServices } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const HERE = dirname(fileURLToPath(import.meta.url))

const OK = null
const EDITION = 'not-in-edition'
const NETWORK = 'not-on-network'
const GATEWAY = 'no-gateway'
const SERVICE = 'no-service'

async function tableFor(manifest, chainId, { gateway = false, services = {} } = {}) {
  buildAs(manifest, chainId)
  stubServices(services)
  vi.stubEnv('VITE_RELAYER_URL', gateway ? 'https://gateway.example' : '')
  vi.stubEnv('VITE_BACKUP_CANONICAL_CHAIN_ID', '')
  const mod = await import('../../config/surfaceAvailability')
  const answers = Object.fromEntries(mod.surfaceIds().map((id) => [id, mod.whyAbsent(id, chainId)]))
  return { mod, answers }
}

afterEach(restoreBuild)

describe('classic on Mordor (63), no gateway', () => {
  it('offers what is deployed there, and says why the rest is absent', async () => {
    const { answers } = await tableFor(CLASSIC, 63)
    expect(answers).toEqual({
      wagers: OK,
      'wager-create': OK,
      pools: OK,
      'funding-pools': NETWORK,
      membership: OK,
      // The exchange's Mordor addresses are build variables and are unset (research R7).
      swap: NETWORK,
      // Wrapped ETC is resolvable on Mordor without the exchange, so wrap stands on its own.
      wrap: OK,
      bridge: EDITION,
      earn: EDITION,
      staking: EDITION,
      protect: OK,
      miniapps: OK,
      'token-mint': OK,
      clearpath: OK,
      hashperp: OK,
      callsigns: EDITION,
      predict: EDITION,
      collect: EDITION,
      perps: EDITION,
      bitcoin: EDITION,
      'cross-chain-recovery': EDITION,
      recovery: OK,
      backup: SERVICE,
      assistant: GATEWAY,
      'assistant-byok': EDITION,
      news: GATEWAY,
      // No node serves this copy: it reads a stated RPC URL. See "a copy that a node serves".
      'node-console': NETWORK,
      'passkey-signup': NETWORK,
      'passkey-recovery': NETWORK,
    })
  })
})

describe('classic on Ethereum Classic (61), no gateway', () => {
  it('offers the exchange, custody and recovery, and nothing that is not deployed', async () => {
    const { answers } = await tableFor(CLASSIC, 61)
    expect(answers).toEqual({
      wagers: NETWORK,
      'wager-create': NETWORK,
      pools: NETWORK,
      'funding-pools': NETWORK,
      membership: NETWORK,
      swap: OK,
      wrap: OK,
      bridge: EDITION,
      earn: EDITION,
      staking: EDITION,
      protect: OK,
      miniapps: NETWORK,
      'token-mint': NETWORK,
      clearpath: NETWORK,
      hashperp: NETWORK,
      callsigns: EDITION,
      predict: EDITION,
      collect: EDITION,
      perps: EDITION,
      bitcoin: EDITION,
      'cross-chain-recovery': EDITION,
      recovery: OK,
      backup: SERVICE,
      assistant: GATEWAY,
      'assistant-byok': EDITION,
      news: GATEWAY,
      // No node serves this copy: it reads a stated RPC URL. See "a copy that a node serves".
      'node-console': NETWORK,
      'passkey-signup': NETWORK,
      'passkey-recovery': NETWORK,
    })
  })

  it('a gateway brings the assistant and news, and nothing else', async () => {
    const without = (await tableFor(CLASSIC, 61)).answers
    const withGateway = (await tableFor(CLASSIC, 61, { gateway: true })).answers
    const changed = Object.keys(withGateway).filter((id) => withGateway[id] !== without[id])
    expect(changed.sort()).toEqual(['assistant', 'news'])
    expect(withGateway.assistant).toBe(OK)
    expect(withGateway.news).toBe(OK)
  })
})

describe('a copy that a node serves (spec 129)', () => {
  const served = async (manifest, chainId, variable) => {
    buildAs(manifest, chainId)
    stubServices()
    vi.stubEnv('VITE_RELAYER_URL', '')
    vi.stubEnv(variable, 'same-origin')
    return import('../../config/surfaceAvailability')
  }

  it.each([
    [63, 'VITE_RPC_URL_MORDOR'],
    [61, 'VITE_RPC_URL_ETC'],
  ])('classic on %i, read from the origin that served it, has the node console', async (chainId, variable) => {
    const mod = await served(CLASSIC, chainId, variable)
    expect(mod.whyAbsent('node-console', chainId)).toBe(OK)
    expect(mod.isSurfaceOffered('node-console')).toBe(true)
  })

  it('classic read from a stated RPC URL has none: there is no node to operate', async () => {
    const { mod } = await tableFor(CLASSIC, 63)
    expect(mod.whyAbsent('node-console', 63)).toBe(NETWORK)
    expect(mod.isSurfaceOffered('node-console')).toBe(false)
  })

  it('the default tenant has none, whatever serves it', async () => {
    const { mod, answers } = await tableFor(FAIRWINS, 137)
    expect(answers['node-console']).toBe(EDITION)
    expect(mod.isSurfaceOffered('node-console')).toBe(false)
  })
})

describe('classic with an upload endpoint configured', () => {
  // Creating a wager needs no endpoint: without one its terms ride in the on-chain reference.
  const STORAGE = ['backup']

  it.each([
    [63, { backup: OK }],
    [61, { backup: NETWORK }],
  ])('on %i the network decides, as before', async (chainId, expected) => {
    const unset = (await tableFor(CLASSIC, chainId)).answers
    const set = (await tableFor(CLASSIC, chainId, { services: SERVICE_ENV })).answers
    expect(Object.fromEntries(STORAGE.map((id) => [id, set[id]]))).toEqual(expected)
    expect(Object.keys(set).filter((id) => set[id] !== unset[id]).sort()).toEqual([...STORAGE].sort())
  })
})

describe('IPFS reading turned off', () => {
  const OFF = { ...SERVICE_ENV, VITE_IPFS_GATEWAY: 'off' }
  const DEPENDENT = ['backup', 'clearpath', 'miniapps', 'token-mint']

  it('takes away everything read from IPFS, and nothing else', async () => {
    const on = (await tableFor(CLASSIC, 63, { services: SERVICE_ENV })).answers
    const { answers, mod } = await tableFor(CLASSIC, 63, { services: OFF })
    expect(Object.keys(answers).filter((id) => answers[id] !== on[id]).sort()).toEqual(DEPENDENT)
    for (const id of DEPENDENT) expect(mod.isSurfaceOffered(id), id).toBe(false)
  })

  it('takes the mini-apps from a tenant that discloses, too', async () => {
    const { mod } = await tableFor(FAIRWINS, 137, { services: { VITE_IPFS_GATEWAY: 'off' } })
    for (const id of ['miniapps', 'token-mint', 'clearpath']) expect(mod.whyNotOffered(id), id).toBe(SERVICE)
    expect(mod.isSurfaceOffered('wagers')).toBe(true)
    // It uploads its terms, and never stores them on the network instead.
    expect(mod.whyAbsent('wager-create', 137)).toBe(SERVICE)
  })
})

describe('the membership and catalog questions are asked of their home, not of the wallet chain', () => {
  it('default tenant, Polygon build: membership is available whatever chain is asked about', async () => {
    const { mod } = await tableFor(FAIRWINS, 137, { gateway: true })
    for (const chainId of [137, 1, 8453, 61]) {
      expect(mod.isSurfaceAvailable('membership', chainId)).toBe(true)
      expect(mod.isSurfaceAvailable('miniapps', chainId)).toBe(true)
    }
  })

  it('default tenant: a per-network surface follows the network asked about', async () => {
    const { mod } = await tableFor(FAIRWINS, 137, { gateway: true })
    expect(mod.isSurfaceAvailable('wagers', 137)).toBe(true)
    expect(mod.whyAbsent('wagers', 61)).toBe(NETWORK)
    expect(mod.isSurfaceAvailable('protect', 61)).toBe(true)
    expect(mod.isSurfaceAvailable('predict', 137)).toBe(true)
    expect(mod.whyAbsent('predict', 8453)).toBe(NETWORK)
  })

  it('default tenant without a gateway: gateway surfaces say so, on-chain ones are unaffected', async () => {
    const { mod } = await tableFor(FAIRWINS, 137)
    expect(mod.whyAbsent('predict', 137)).toBe(GATEWAY)
    expect(mod.whyAbsent('news', 137)).toBe(GATEWAY)
    expect(mod.isSurfaceAvailable('wagers', 137)).toBe(true)
    // The default tenant offers the bring-your-own-key rail, which needs no gateway.
    expect(mod.isSurfaceAvailable('assistant', 137)).toBe(true)
  })
})

describe('what a build offers at all', () => {
  const offered = (mod) => mod.surfaceIds().filter((id) => mod.isSurfaceOffered(id)).sort()

  it('classic on Ethereum Classic offers only what exists there', async () => {
    const { mod } = await tableFor(CLASSIC, 61)
    expect(mod.unavailableSurfacePolicy()).toBe('hide')
    expect(offered(mod)).toEqual(['protect', 'recovery', 'swap', 'wrap'])
    expect(mod.whyNotOffered('wagers')).toBe(NETWORK)
    expect(mod.whyNotOffered('bridge')).toBe(EDITION)
    expect(mod.whyNotOffered('news')).toBe(GATEWAY)
  })

  it('classic on Mordor offers what exists there, and not what exists only on mainnet', async () => {
    const { mod } = await tableFor(CLASSIC, 63)
    expect(offered(mod)).toEqual(
      ['clearpath', 'hashperp', 'membership', 'miniapps', 'pools', 'protect', 'recovery', 'token-mint', 'wager-create', 'wagers', 'wrap'],
    )
    // The exchange is recorded on Ethereum Classic. A Mordor build cannot reach it.
    expect(mod.whyNotOffered('swap')).toBe(NETWORK)
  })

  it('classic with an upload endpoint configured', async () => {
    const mordor = await tableFor(CLASSIC, 63, { services: SERVICE_ENV })
    expect(offered(mordor.mod)).toEqual(
      ['backup', 'clearpath', 'hashperp', 'membership', 'miniapps', 'pools', 'protect', 'recovery', 'token-mint', 'wager-create', 'wagers', 'wrap'],
    )
    const etc = await tableFor(CLASSIC, 61, { services: SERVICE_ENV })
    expect(offered(etc.mod)).toEqual(['protect', 'recovery', 'swap', 'wrap'])
  })

  it.each([137, 80002, 63])('the default tenant offers every enabled surface on a chain %i build, as it always has', async (chainId) => {
    const { mod } = await tableFor(FAIRWINS, chainId)
    expect(mod.unavailableSurfacePolicy()).toBe('disclose')
    const enabled = new Set(FAIRWINS.settings.features)
    for (const [id, row] of Object.entries(mod.SURFACE_NEEDS)) {
      expect(mod.isSurfaceOffered(id), id).toBe(row.feature === null || enabled.has(row.feature))
    }
  })
})

describe('the table is complete', () => {
  it('every feature a tenant can enable has a row', async () => {
    const { mod } = await tableFor(FAIRWINS, 137)
    const rows = new Set(mod.surfaceIds())
    for (const id of readFeatureCatalog().features) {
      expect(rows.has(id), `tenants/features.json lists "${id}" but no row decides where it exists`).toBe(true)
    }
  })

  it('every row names a feature the catalog knows, or none', async () => {
    const { mod } = await tableFor(FAIRWINS, 137)
    const catalog = new Set(readFeatureCatalog().features)
    for (const [id, row] of Object.entries(mod.SURFACE_NEEDS)) {
      if (row.feature !== null) expect(catalog.has(row.feature), id).toBe(true)
    }
  })

  it('an unknown surface throws, and is never "available"', async () => {
    const { mod } = await tableFor(FAIRWINS, 137)
    expect(() => mod.isSurfaceAvailable('lending')).toThrow(/no row for "lending"/)
  })

  it('the contract document lists the same surfaces', async () => {
    const { mod } = await tableFor(FAIRWINS, 137)
    const doc = readFileSync(
      resolve(HERE, '..', '..', '..', '..', 'specs', '128-etc-network-edition', 'contracts', 'surface-availability.md'),
      'utf8',
    )
    for (const id of mod.surfaceIds()) {
      expect(doc.includes(`\`${id}\``), `surface-availability.md does not mention \`${id}\``).toBe(true)
    }
  })
})
