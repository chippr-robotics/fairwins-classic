// Spec 128 — the `classic` tenant, loaded the way its build loads it.
//
// Every assertion here is about a resolver the rest of the app already calls. Nothing in the app
// asks "is this the classic tenant?"; the tenant's manifest narrows the network map and names the
// home, and these are the consequences.
import { afterEach, describe, expect, it } from 'vitest'
import { buildAs, importConfig, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const ETC = 61
const MORDOR = 63
const OTHERS = [1, 10, 137, 8453, 42161, 80002, 11155111, 560048, 1337]

afterEach(restoreBuild)

describe.each([
  { build: 'mainnet', chainId: ETC, other: MORDOR },
  { build: 'testnet', chainId: MORDOR, other: ETC },
])('classic $build build (chain $chainId)', ({ chainId, other }) => {
  async function load() {
    buildAs(CLASSIC, chainId)
    return importConfig()
  }

  it('declares Ethereum Classic and Mordor and no other network', async () => {
    const { networks } = await load()
    expect(networks.listSupportedChainIds().sort((a, b) => a - b)).toEqual([ETC, MORDOR])
    for (const id of OTHERS) {
      expect(networks.isSupportedChainId(id)).toBe(false)
      expect(networks.NETWORKS[id]).toBeUndefined()
    }
  })

  it('is on its own network, and that network is its cohort', async () => {
    const { networks } = await load()
    expect(networks.getCurrentChainId()).toBe(chainId)
    expect(networks.cohortChainIds()).toEqual([chainId])
    expect(networks.isInCohort(other)).toBe(false)
  })

  it('reads and sells membership on its own network, never on Polygon or Amoy', async () => {
    const { networks } = await load()
    expect(networks.membershipChainId()).toBe(chainId)
    expect(networks.MAINNET_CHAIN_ID).toBe(ETC)
    expect(networks.TESTNET_CHAIN_ID).toBe(MORDOR)
    expect(networks.PRIMARY_CHAIN_ID).toBe(ETC)
  })

  it('reads the apps catalog on its own network', async () => {
    const { networks } = await load()
    expect(networks.miniAppChainId()).toBe(chainId)
  })

  it('offers only its own networks in the network selector', async () => {
    const { networks } = await load()
    const offered = networks.getSelectableNetworks().map((n) => n.chainId)
    expect(offered.length).toBeGreaterThan(0)
    for (const id of offered) expect([ETC, MORDOR]).toContain(id)
  })

  it('has no contract address for any other network', async () => {
    const { contracts } = await load()
    for (const id of OTHERS) {
      expect(contracts.getContractAddressForChain('wagerRegistry', id)).toBeFalsy()
      expect(contracts.getContractAddressForChain('safeProposalHub', id)).toBeFalsy()
      expect(contracts.getContractAddressForChain('membershipManager', id)).toBeFalsy()
    }
    for (const net of contracts.getDeployedNetworks()) {
      expect([ETC, MORDOR]).toContain(net.chainId)
    }
  })

  it('names itself by its own network, with its own endpoint', async () => {
    const { contracts, networks } = await load()
    expect(contracts.NETWORK_CONFIG.chainId).toBe(chainId)
    expect(contracts.NETWORK_CONFIG.name).not.toMatch(/polygon|amoy/i)
    expect(contracts.NETWORK_CONFIG.rpcUrl).not.toMatch(/polygon|amoy/i)
    expect(networks.NETWORKS[chainId].name).toMatch(/Ethereum Classic/)
  })
})

describe('classic — what exists on each network', () => {
  it('Mordor carries the wager, membership and apps contracts', async () => {
    buildAs(CLASSIC, MORDOR)
    const { contracts } = await importConfig()
    for (const key of ['wagerRegistry', 'membershipManager', 'miniAppRegistry', 'feeRouter']) {
      expect(contracts.getContractAddressForChain(key, MORDOR), key).toMatch(/^0x[0-9a-fA-F]{40}$/)
    }
  })

  it('Ethereum Classic carries custody and accounts, and no membership contract', async () => {
    // FR-006: with no membership contract recorded on the home network, membership is not
    // offered there. It is never redirected to another network's contract.
    buildAs(CLASSIC, ETC)
    const { contracts } = await importConfig()
    expect(contracts.getContractAddressForChain('safeProposalHub', ETC)).toMatch(/^0x[0-9a-fA-F]{40}$/)
    expect(contracts.getContractAddressForChain('membershipManager', ETC)).toBeFalsy()
    expect(contracts.getContractAddressForChain('wagerRegistry', ETC)).toBeFalsy()
    expect(contracts.DEPLOYED_CONTRACTS.membershipManager).toBeFalsy()
  })
})

describe('classic — a build for a network it does not list', () => {
  it.each([137, 80002, 1])('refuses to load on chain %i', async (chainId) => {
    buildAs(CLASSIC, chainId)
    await expect(importConfig()).rejects.toThrow(
      new RegExp(`chain ${chainId}, which tenant "classic" does not list\\. Its networks are: 61, 63`),
    )
  })

  it('with no network set, is the Ethereum Classic build and not the Polygon one', async () => {
    buildAs(CLASSIC, null)
    const { networks, contracts } = await importConfig()
    expect(networks.getCurrentChainId()).toBe(ETC)
    expect(contracts.NETWORK_CONFIG.chainId).toBe(ETC)
  })
})

describe('classic — wallet layer', () => {
  it.each([ETC, MORDOR])('registers only its own chains, with the build chain %i first', async (chainId) => {
    buildAs(CLASSIC, chainId)
    const { chains } = await import('../../wagmi')
    expect(chains.map((c) => c.id).sort((a, b) => a - b)).toEqual([ETC, MORDOR])
    expect(chains[0].id).toBe(chainId)
  })
})
