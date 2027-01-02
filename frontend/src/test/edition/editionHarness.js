// Spec 128 — load the app's configuration as another tenant, on another network.
//
// A tenant is chosen at BUILD time: `virtual:tenant` injects exactly one manifest, and the build's
// network comes from VITE_NETWORK_ID. Both are read when `config/networks.js` is first evaluated.
// So an edition test replaces the injected manifest, sets the network, drops the module cache and
// imports the configuration fresh. That is the same thing a real `VITE_TENANT_ID=classic` build
// does, with the real manifest from disk.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, vi } from 'vitest'

// A component can start an import it never awaits (WalletContext loads the passkey modules that
// way). If one is still loading when the next test calls `buildAs`, the modules it has yet to
// evaluate land in the new module cache bound to the previous build, or to the default tenant the
// restore left behind, and the next test reads them as its own. So every test in a file that uses
// this harness starts only when nothing is loading. Registered here, at the file's top level, it
// runs before any `buildAs`.
//
// `restoreBuild` queues an unmock of the tenant module and `buildAs` a mock, and the runner applies
// the queue at the next import. A test that starts several imports at once has each of them apply
// both. When one import's unmock is answered after another's mock, the tenant module has no mock
// for a moment, and a module imported in that moment reads the default tenant inside a classic
// build. The import below applies the unmock alone, before a test can queue a mock behind it.
beforeEach(async () => {
  await vi.dynamicImportSettled()
  await import('virtual:tenant')
})

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')

export function readManifest(tenantId) {
  return JSON.parse(readFileSync(resolve(REPO, 'tenants', tenantId, 'manifest.json'), 'utf8'))
}

export function readFeatureCatalog() {
  return JSON.parse(readFileSync(resolve(REPO, 'tenants', 'features.json'), 'utf8'))
}

/**
 * Point the next imports at `manifest` on `chainId`. Call `importConfig()` afterwards.
 * `chainId: null` leaves VITE_NETWORK_ID unset, which is how a build falls back to its primary.
 */
export function buildAs(manifest, chainId) {
  vi.resetModules()
  vi.doMock('virtual:tenant', () => ({
    activeTenantManifest: manifest,
    featureCatalog: readFeatureCatalog(),
    tenantContractSets: {},
  }))
  vi.stubEnv('VITE_NETWORK_ID', chainId === null ? '' : String(chainId))
}

export async function importConfig() {
  const networks = await import('../../config/networks')
  const contracts = await import('../../config/contracts')
  const tenant = await import('../../config/tenant')
  return { networks, contracts, tenant }
}

export function restoreBuild() {
  vi.doUnmock('virtual:tenant')
  vi.unstubAllEnvs()
  vi.resetModules()
}

// Spec 128 (FR-017): the variables for services beyond the RPC endpoint. `classic` needs the last
// two set before it has uploads or WalletConnect; IPFS reading has a public default.
export const SERVICE_ENV = Object.freeze({
  VITE_IPFS_GATEWAY: 'https://ipfs.example',
  VITE_IPFS_UPLOAD_API: '/api/pinata',
  VITE_WALLETCONNECT_PROJECT_ID: 'edition-project',
})
const OTHER_SERVICE_VARS = ['VITE_PINATA_GATEWAY', 'VITE_MINIAPP_GATEWAY', 'VITE_PINATA_JWT']

/** Every service variable unset, except those given. Call after `buildAs`. */
export function stubServices(set = {}) {
  for (const name of [...Object.keys(SERVICE_ENV), ...OTHER_SERVICE_VARS]) vi.stubEnv(name, set[name] ?? '')
}
