/**
 * Services outside the RPC endpoint (spec 128, FR-017): the ONE place that answers which IPFS
 * gateway reads go to, which endpoint uploads go to, and which WalletConnect project id is used.
 *
 * `settings.externalServices` in the tenant manifest says what happens when the deployment sets
 * nothing:
 *
 *   'defaults' (absent, the default tenant): the product's own third-party defaults, as always.
 *   'configured' (an edition): there are no defaults. A service exists only when the deployment set
 *   its variable; otherwise the answer is `null`, and nothing is asked of any host.
 *
 * `null` is a fact about the build, never a failed read.
 */
import { getActiveTenant } from './tenant'

export const PUBLIC_IPFS_GATEWAY = 'https://gateway.pinata.cloud'
const FALLBACK_WALLETCONNECT_PROJECT_ID = 'e7a122e5963ecec9bb2ab09e08bca54f'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const env = (name) => String(import.meta.env?.[name] || '').trim()

/** Whether this tenant's build uses only the services its deployment configures. */
export function onlyConfiguredServices() {
  return getActiveTenant().settings.externalServices === 'configured'
}

/** An https URL, or http on this machine; with `sameOrigin`, also a path on the app's own origin. */
function usable(value, { sameOrigin = false } = {}) {
  if (!value) return null
  const trimmed = value.replace(/\/+$/, '')
  if (sameOrigin && /^\/(?!\/)/.test(trimmed)) return trimmed
  try {
    const url = new URL(trimmed)
    if (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))) {
      return trimmed
    }
  } catch {
    // not a URL
  }
  return null
}

/** The gateway encrypted terms, token metadata and backups are read from, or `null`. */
export function ipfsReadGateway() {
  const set = env('VITE_IPFS_GATEWAY') || env('VITE_PINATA_GATEWAY')
  if (!onlyConfiguredServices()) return set || PUBLIC_IPFS_GATEWAY
  return usable(set)
}

/** Whether mini-app packages have somewhere to come from (spec 073's own list, plus the gateway). */
export function hasMiniAppGateway() {
  if (!onlyConfiguredServices()) return true
  const own = env('VITE_MINIAPP_GATEWAY').split(',').some((url) => usable(url.trim()) !== null)
  return own || ipfsReadGateway() !== null
}

/**
 * The base URL of the pinning API uploads are posted to, or `null`.
 *
 * In 'configured' mode this is `VITE_IPFS_UPLOAD_API` and nothing else: a path on the app's own
 * origin (a server-side proxy such as `/api/pinata`, which a static bundle does not have unless
 * its operator adds it) or an https URL. A Pinata credential compiled into the bundle does not
 * configure uploads: it would be a published secret.
 */
export function ipfsUploadEndpoint() {
  if (onlyConfiguredServices()) return usable(env('VITE_IPFS_UPLOAD_API'), { sameOrigin: true })
  return import.meta.env.PROD && !env('VITE_PINATA_JWT') ? '/api/pinata' : 'https://api.pinata.cloud/pinning'
}

/** Whether content can be both published to IPFS and read back: what a private wager or a backup needs. */
export function hasIpfsStorage() {
  return ipfsReadGateway() !== null && ipfsUploadEndpoint() !== null
}

/** The sentence a surface that discloses states in place of a control that needs that storage. */
export const NO_IPFS_STORAGE_TEXT =
  'This deployment has no IPFS storage service, so this cannot be done here.'

/** The WalletConnect (Reown) project id, or `null`, in which case the connector does not exist. */
export function walletConnectProjectId() {
  const set = env('VITE_WALLETCONNECT_PROJECT_ID')
  if (!onlyConfiguredServices()) return set || FALLBACK_WALLETCONNECT_PROJECT_ID
  return set || null
}
