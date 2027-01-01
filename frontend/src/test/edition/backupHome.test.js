// Spec 128 — where a member's backup pointer lives, per tenant and cohort.
//
// The pointer has ONE network. It was the literal 137. A tenant that states its own home keeps
// the pointer on that home; the default tenant keeps it on Polygon, where every pointer already is.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

async function backupOn(manifest, chainId, override) {
  buildAs(manifest, chainId)
  vi.stubEnv('VITE_BACKUP_CANONICAL_CHAIN_ID', override ? String(override) : '')
  const registry = await import('../../lib/backup/backupRegistry')
  const contracts = await import('../../config/contracts')
  return { registry, contracts }
}

afterEach(restoreBuild)

describe('backup pointer network', () => {
  it.each([137, 80002, 63])('default tenant: Polygon, on a chain %i build', async (chainId) => {
    const { registry } = await backupOn(FAIRWINS, chainId)
    expect(registry.CANONICAL_CHAIN_ID).toBe(137)
    expect(registry.isBackupAvailable()).toBe(true)
  })

  it('classic testnet build: Mordor, where a registry is recorded', async () => {
    const { registry, contracts } = await backupOn(CLASSIC, 63)
    expect(registry.CANONICAL_CHAIN_ID).toBe(63)
    expect(registry.isBackupAvailable()).toBe(true)
    const call = registry.buildSetPointerCall('bafy-test')
    expect(call.target).toBe(contracts.getContractAddressForChain('backupPointerRegistry', 63))
  })

  it('classic mainnet build: Ethereum Classic, where none is recorded, so backup is unavailable', async () => {
    const { registry } = await backupOn(CLASSIC, 61)
    expect(registry.CANONICAL_CHAIN_ID).toBe(61)
    expect(registry.isBackupAvailable()).toBe(false)
    // No registry means no read is attempted and no call can be built. It does not mean the
    // pointer is looked up on Polygon.
    await expect(registry.readPointer('0x1234567890123456789012345678901234567890')).resolves.toBe('')
    expect(() => registry.buildSetPointerCall('bafy-test')).toThrow()
  })

  it('the build override still wins', async () => {
    const { registry } = await backupOn(FAIRWINS, 80002, 80002)
    expect(registry.CANONICAL_CHAIN_ID).toBe(80002)
  })

  it('an override outside the tenant’s networks reads as unavailable, not as another network', async () => {
    const { registry } = await backupOn(CLASSIC, 63, 137)
    expect(registry.CANONICAL_CHAIN_ID).toBe(137)
    expect(registry.isBackupAvailable()).toBe(false)
  })
})
