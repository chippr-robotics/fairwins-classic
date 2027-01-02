// Spec 128 (FR-001) — a tenant that ships one bundle per network binds each bundle to its own
// network: one narrowing, in `config/networkBound.js`, that every roster and home derives from.
import { afterEach, describe, expect, it } from 'vitest'
import { applyNetworkBound, bundleChainId, declaredNetworkName } from '../../config/networkBound'
import { buildAs, importConfig, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const DEFAULT = readManifest('fairwins')
const map = () => ({ 61: { name: 'Ethereum Classic' }, 63: { name: 'Mordor' }, 137: { name: 'Polygon' } })

afterEach(restoreBuild)

describe('the narrowing', () => {
  it('takes the build network, or the primary one where the build states none', () => {
    expect(bundleChainId(CLASSIC, '63')).toBe(63)
    expect(bundleChainId(CLASSIC, '61')).toBe(61)
    expect(bundleChainId(CLASSIC, '')).toBe(61)
  })

  it('does nothing for a tenant whose build carries all of its networks', () => {
    expect(bundleChainId(DEFAULT, '63')).toBeNull()
  })

  it('leaves one network, and remembers the name of the ones it removed', () => {
    const networks = map()
    applyNetworkBound(networks, CLASSIC, 63)
    expect(Object.keys(networks)).toEqual(['63'])
    expect(declaredNetworkName(61)).toBe('Ethereum Classic')
    expect(declaredNetworkName(999)).toBe('chain 999')
  })

  it('refuses a build network the tenant does not list', () => {
    expect(() => applyNetworkBound(map(), CLASSIC, 137)).toThrow(/does not list/)
  })
})

describe.each([
  [61, 63],
  [63, 61],
])('classic built for %i', (own, other) => {
  it('has a cohort of one and every home on it', async () => {
    buildAs(CLASSIC, own)
    const { networks } = await importConfig()
    expect(networks.listSupportedChainIds()).toEqual([own])
    expect(networks.cohortChainIds()).toEqual([own])
    expect(networks.isInCohort(other)).toBe(false)
    expect(networks.getCurrentChainId()).toBe(own)
    expect(networks.PRIMARY_CHAIN_ID).toBe(own)
    expect(networks.membershipChainId()).toBe(own)
    expect(networks.miniAppChainId()).toBe(own)
    const { screeningChainIds } = await import('../../lib/screening/sources')
    expect(screeningChainIds()).toEqual([own])
    expect(networks.getSelectableNetworks().map((n) => n.chainId)).toEqual([own])
  })

  it('scans its own network with no "show testnet tokens" choice, test network or not', async () => {
    buildAs(CLASSIC, own)
    const { getPortfolioChainIds } = await import('../../config/assetTaxonomy')
    expect(getPortfolioChainIds({ includeTestnets: false })).toEqual([own])
  })

  it('refuses the other network by name, and nothing of its own', async () => {
    buildAs(CLASSIC, own)
    const { networks } = await importConfig()
    const bundle = await import('../../config/bundle')
    const names = { 61: 'Ethereum Classic', 63: 'Ethereum Classic Mordor' }
    expect(bundle.bundleNetworkId()).toBe(own)
    expect(networks.NETWORKS[own].name).toBe(names[own])
    for (const mine of [own, String(own), null, undefined, '', 'bitcoin']) {
      expect(bundle.otherNetworkRefusal(mine)).toBeNull()
    }
    expect(bundle.otherNetworkRefusal(other)).toBe(
      `This request is for ${names[other]}. This app serves only ${names[own]}. Use the app for ${names[other]}.`,
    )
    // A network the edition has no app for is not offered one.
    expect(bundle.otherNetworkRefusal(137)).toBe(`This request is for Polygon. This app serves only ${names[own]}.`)
  })
})

describe('the default tenant', () => {
  it('is bound to no single network and refuses nothing', async () => {
    buildAs(DEFAULT, 63)
    const { networks } = await importConfig()
    const bundle = await import('../../config/bundle')
    expect(bundle.bundleNetworkId()).toBeNull()
    expect(bundle.otherNetworkRefusal(137)).toBeNull()
    expect(bundle.otherWalletNetworkRefusal(1)).toBeNull()
    expect(networks.PRIMARY_CHAIN_ID).toBe(137)
    expect(networks.cohortChainIds().length).toBeGreaterThan(1)
    const { bundleSigner } = await import('../../lib/network/bundleSigner')
    const signer = {}
    expect(bundleSigner(signer, () => 1)).toBe(signer)
  })
})
