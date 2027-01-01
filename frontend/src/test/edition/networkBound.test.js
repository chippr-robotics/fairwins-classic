// Spec 128 — the network bound and the edition home, as pure rules over injected manifests.
//
// These tests build no app under another tenant. `classicResolution.test.js` does that; this file
// pins the rules themselves, so a failure here says which rule broke.
import { describe, it, expect } from 'vitest'
import {
  applyNetworkBound,
  assertChainInBound,
  boundChainIds,
  homeChainId,
} from '../../config/networkBound'

const manifest = (chains, id = 'fixture') => ({ id, settings: { chains } })

const CLASSIC = manifest({ mainnet: [61], testnet: [63], home: { mainnet: 61, testnet: 63 } }, 'classic')
const DEFAULT = manifest({ mainnet: [137, 1, 61], testnet: [80002, 63, 1337] }, 'fairwins')

const declared = () => ({
  1: { chainId: 1, isTestnet: false },
  61: { chainId: 61, isTestnet: false },
  63: { chainId: 63, isTestnet: true },
  137: { chainId: 137, isTestnet: false },
  1337: { chainId: 1337, isTestnet: true },
  80002: { chainId: 80002, isTestnet: true },
})

describe('boundChainIds', () => {
  it('is the union of both cohort lists', () => {
    expect([...boundChainIds(CLASSIC)].sort()).toEqual([61, 63])
    expect(boundChainIds(DEFAULT).size).toBe(6)
  })

  it('refuses a manifest with no chain lists, and does not read that as "every network"', () => {
    expect(() => boundChainIds({ id: 'x', settings: {} })).toThrow(/settings\.chains/)
    expect(() => boundChainIds(manifest({ mainnet: [61] }))).toThrow(/settings\.chains/)
  })
})

describe('applyNetworkBound', () => {
  it('keeps the listed networks and deletes the rest', () => {
    const networks = applyNetworkBound(declared(), CLASSIC)
    expect(Object.keys(networks)).toEqual(['61', '63'])
    expect(networks[137]).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(networks, 137)).toBe(false)
  })

  it('returns the same object, so the declared map keeps its identity', () => {
    const networks = declared()
    expect(applyNetworkBound(networks, CLASSIC)).toBe(networks)
  })

  it('leaves a tenant that lists everything untouched', () => {
    const networks = declared()
    applyNetworkBound(networks, DEFAULT)
    expect(Object.keys(networks)).toEqual(Object.keys(declared()))
  })

  it('ignores a listed chain the build does not declare', () => {
    const networks = applyNetworkBound(declared(), manifest({ mainnet: [61, 42161], testnet: [] }))
    expect(Object.keys(networks)).toEqual(['61'])
  })

  it('throws when nothing is left, naming the tenant and what it listed', () => {
    expect(() => applyNetworkBound(declared(), manifest({ mainnet: [42161], testnet: [] }, 'nowhere')))
      .toThrow(/tenant "nowhere" lists no network this build declares \(listed: 42161\)/)
  })
})

describe('homeChainId', () => {
  it('is the stated home per cohort', () => {
    expect(homeChainId(CLASSIC, 'mainnet')).toBe(61)
    expect(homeChainId(CLASSIC, 'testnet')).toBe(63)
  })

  it('is undefined for a tenant that states none, so the caller keeps its own default', () => {
    expect(homeChainId(DEFAULT, 'mainnet')).toBeUndefined()
    expect(homeChainId(DEFAULT, 'testnet')).toBeUndefined()
  })

  it('is undefined for one cohort when only the other is stated', () => {
    const testnetOnly = manifest({ mainnet: [], testnet: [63], home: { testnet: 63 } })
    expect(homeChainId(testnetOnly, 'testnet')).toBe(63)
    expect(homeChainId(testnetOnly, 'mainnet')).toBeUndefined()
  })

  it('does not accept a home that is not an integer', () => {
    expect(homeChainId(manifest({ mainnet: [61], testnet: [], home: { mainnet: '61' } }), 'mainnet')).toBeUndefined()
  })

  it('refuses an unknown cohort', () => {
    expect(() => homeChainId(CLASSIC, 'devnet')).toThrow(/unknown cohort/)
  })
})

describe('assertChainInBound', () => {
  it('returns the chain when the tenant lists it', () => {
    expect(assertChainInBound(61, CLASSIC)).toBe(61)
    expect(assertChainInBound('63', CLASSIC)).toBe(63)
  })

  it('refuses a build chain the tenant does not list, and names the ones it does', () => {
    expect(() => assertChainInBound(137, CLASSIC)).toThrow(
      /chain 137, which tenant "classic" does not list\. Its networks are: 61, 63/,
    )
  })
})
