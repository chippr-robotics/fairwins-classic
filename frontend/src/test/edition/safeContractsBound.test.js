/**
 * The Safe address set is bounded once, where it is declared (spec 128).
 *
 * It lists chains without deriving from `NETWORKS`, so it has to be filtered through the build's
 * bound like the contract maps. Left whole, a bundle for one network still counted the others as
 * places to look for a vault and to deploy one.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

afterEach(restoreBuild)

async function custodyChains(tenant, networkId) {
  buildAs(readManifest(tenant), networkId)
  const safe = await import('../../config/safeContracts')
  return {
    ids: [...safe.CUSTODY_SUPPORTED_CHAIN_IDS].sort((a, b) => a - b),
    supports: (id) => safe.isCustodySupported(id),
  }
}

describe('the Safe address set follows the build', () => {
  it.each([
    [61, 63],
    [63, 61],
  ])('a bundle for %i holds that network and not %i', async (own, other) => {
    const { ids, supports } = await custodyChains('classic', own)
    expect(ids).toEqual([own])
    expect(supports(own)).toBe(true)
    expect(supports(other)).toBe(false)
  })

  it('the default tenant keeps every network it had', async () => {
    const { ids } = await custodyChains('fairwins', 137)
    expect(ids).toEqual([10, 61, 63, 137, 8453, 42161])
  })
})
