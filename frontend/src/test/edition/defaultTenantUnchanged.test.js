// Spec 128 — the network bound applies to every tenant, and the default tenant must not notice.
//
// The bound deletes every network the manifest does not list. The default build stays what it was
// only because its manifest lists all of them. That is a fact about two files that can drift: add
// a network to `config/networks.js` without listing it in `tenants/fairwins/manifest.json` and it
// silently vanishes from the product. These tests fail on that.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { buildAs, importConfig, readManifest, restoreBuild } from './editionHarness'

const HERE = dirname(fileURLToPath(import.meta.url))
const NETWORKS_SOURCE = readFileSync(resolve(HERE, '..', '..', 'config', 'networks.js'), 'utf8')
const FAIRWINS = readManifest('fairwins')

/** Chain ids declared in the `const NETWORKS = { … }` literal, read from the source text. */
function declaredChainIds() {
  const start = NETWORKS_SOURCE.indexOf('const NETWORKS = {')
  const end = NETWORKS_SOURCE.indexOf('\n}\n', start)
  const literal = NETWORKS_SOURCE.slice(start, end)
  return [...literal.matchAll(/^ {2}(\d+): \{$/gm)].map((m) => Number(m[1])).sort((a, b) => a - b)
}

afterEach(restoreBuild)

describe('default tenant under the network bound', () => {
  it('the source declares the networks this test thinks it does', () => {
    expect(declaredChainIds()).toEqual([1, 10, 61, 63, 137, 1337, 8453, 42161, 80002, 560048, 11155111])
  })

  it('lists every network the product declares', () => {
    const { mainnet, testnet } = FAIRWINS.settings.chains
    const listed = [...mainnet, ...testnet].sort((a, b) => a - b)
    expect(listed).toEqual(declaredChainIds())
  })

  it('states no home, so it stays on Polygon and Amoy', () => {
    expect(FAIRWINS.settings.chains.home).toBeUndefined()
  })

  it.each([137, 80002, 63])('keeps every network and the Polygon/Amoy home on a chain %i build', async (chainId) => {
    buildAs(FAIRWINS, chainId)
    const { networks } = await importConfig()
    expect(networks.listSupportedChainIds().sort((a, b) => a - b)).toEqual(declaredChainIds())
    expect(networks.PRIMARY_CHAIN_ID).toBe(137)
    expect(networks.MAINNET_CHAIN_ID).toBe(137)
    expect(networks.TESTNET_CHAIN_ID).toBe(80002)
    expect(networks.membershipChainId()).toBe(networks.NETWORKS[chainId].isTestnet ? 80002 : 137)
  })

  it('registers every chain with the wallet layer, Polygon first', async () => {
    buildAs(FAIRWINS, 137)
    const { chains } = await import('../../wagmi')
    expect(chains.map((c) => c.id)).toEqual([137, 80002, 61, 63, 1, 11155111, 560048, 42161, 8453, 10, 1337])
  })

  it('with no network set, is the Polygon build', async () => {
    buildAs(FAIRWINS, null)
    const { networks, contracts } = await importConfig()
    expect(networks.getCurrentChainId()).toBe(137)
    expect(contracts.NETWORK_CONFIG).toMatchObject({ chainId: 137, name: 'Polygon' })
  })
})
