// Spec 128 — what one Ethereum Classic bundle writes, read by the other: a vault creation record
// replays to the same address, an approval does not carry over, and a screen says what it asked.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const ME = '0x9999999999999999999999999999999999999999'
const OTHER = '0x2222222222222222222222222222222222222222'
const VAULT = '0x1111111111111111111111111111111111111111'
const SALT = 1700000000000
// Any bytes: the factory's creation code is the same on both networks.
const CREATION_CODE = '0x6080604052'

afterEach(restoreBuild)

async function planIn(chainId, { owners, threshold, saltNonce }) {
  buildAs(CLASSIC, chainId)
  const { buildDeploymentPlan } = await import('../../lib/custody/vaultDeployment')
  const plan = buildDeploymentPlan({ owners, threshold, saltNonce, chainIds: [chainId] })
  return { initializer: plan.initializer, address: plan.predictedAddressOf(CREATION_CODE) }
}

describe.each([[61, 63], [63, 61]])('a vault created in the %i bundle', (made, other) => {
  it('has a record that the other bundle replays to the same address', async () => {
    const first = await planIn(made, { owners: [ME, OTHER], threshold: 2, saltNonce: SALT })
    const { sanitizeCreationRecord } = await import('../../lib/custody/vaultCreationRecords')
    const record = JSON.parse(
      JSON.stringify(sanitizeCreationRecord({ address: first.address, owners: [ME, OTHER], threshold: 2, saltNonce: SALT })),
    )
    expect(record).not.toHaveProperty('chainId')
    expect(await planIn(other, record)).toEqual(first)
  })
})

it('a Safe transaction has a different hash on each network, so an approval is for one', async () => {
  const { buildSafeTx, computeSafeTxHash } = await import('../../lib/custody/vaultTransaction')
  const tx = buildSafeTx({ to: OTHER, value: 1n, data: '0x', nonce: 0n })
  expect(computeSafeTxHash(VAULT, 61, tx)).not.toBe(computeSafeTxHash(VAULT, 63, tx))
})

describe('an address screen', () => {
  const screen = async (chainId, readContract) => {
    buildAs(CLASSIC, chainId)
    vi.doMock('../../lib/chains/readContract', async (importOriginal) => ({ ...(await importOriginal()), readContract }))
    const { screenAddressAcrossEstate } = await import('../../lib/screening/screenEstate')
    const { describeVerdict } = await import('../../lib/screening/verdict')
    const { NETWORKS } = await import('../../config/networks')
    const result = await screenAddressAcrossEstate(OTHER, { providerFor: () => ({}) })
    vi.doUnmock('../../lib/chains/readContract')
    return { result, text: describeVerdict(result, (id) => NETWORKS[id]?.name ?? `chain ${id}`) }
  }

  it('on 61 asks nothing, because nothing covers it, and never reads clear', async () => {
    const read = vi.fn(async () => true)
    const { result, text } = await screen(61, read)
    expect(read).not.toHaveBeenCalled()
    expect(result).toMatchObject({ verdict: 'unscreened', uncovered: [61], readings: [] })
    expect(text).toBe('No screening source covers Ethereum Classic. This address could not be checked.')
  })

  it('on 63 asks the one guard, and a clear answer names it', async () => {
    const { result, text } = await screen(63, async () => true)
    expect(result.readings.map((r) => [r.kind, r.chainId])).toEqual([['fairwins-guard', 63]])
    expect(result.verdict).toBe('screened')
    expect(text).toBe('Only one list was asked: the FairWins sanctions guard on Ethereum Classic Mordor. It answered clear.')
  })

  it('on 63 is not clear when the guard does not answer', async () => {
    const { result } = await screen(63, async () => {
      throw new Error('timeout')
    })
    expect(result.verdict).toBe('unscreened')
  })
})
