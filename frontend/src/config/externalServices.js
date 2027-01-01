/**
 * Services outside the RPC endpoint (spec 128, FR-017): the ONE place that answers which IPFS
 * gateway reads go to, which endpoint uploads go to, and which WalletConnect project id is used.
 *
 * IPFS READS are a deployment choice, the same for every tenant:
 *
 *   VITE_IPFS_GATEWAY unset  the public gateway.
 *   VITE_IPFS_GATEWAY=<url>  that gateway (a local node, say), and the public one is not asked.
 *   VITE_IPFS_GATEWAY=off    no IPFS read is made anywhere, and no upload either.
 *
 * UPLOADS and WALLETCONNECT run on an account somebody holds, so `settings.serviceAccounts` in the
 * tenant manifest says whose: 'built-in' (absent, the default tenant) is the product's own pinning
 * proxy and fallback project id; 'deployment' (an edition) has none of its own, so each exists only
 * when the deployment set its variable.
 *
 * `null` is a fact about the build, never a failed read.
 */
import { getActiveTenant } from './tenant'

const PUBLIC_IPFS_GATEWAY = 'https://gateway.pinata.cloud'
const FALLBACK_WALLETCONNECT_PROJECT_ID = 'e7a122e5963ecec9bb2ab09e08bca54f'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const env = (name) => String(import.meta.env?.[name] || '').trim()

/** Whether uploads and WalletConnect use only accounts the deployment configured. */
export function deploymentServiceAccountsOnly() {
  return getActiveTenant().settings.serviceAccounts === 'deployment'
}

/** Whether the deployment turned IPFS reading off (`VITE_IPFS_GATEWAY=off`). */
export function ipfsReadsOff() {
  return env('VITE_IPFS_GATEWAY').toLowerCase() === 'off'
}

/** The gateway the deployment named, or `''`. */
export function namedIpfsGateway() {
  return ipfsReadsOff() ? '' : env('VITE_IPFS_GATEWAY') || env('VITE_PINATA_GATEWAY')
}

/** The gateway encrypted terms, token metadata and backups are read from, or `null` when off. */
export function ipfsReadGateway() {
  return ipfsReadsOff() ? null : namedIpfsGateway() || PUBLIC_IPFS_GATEWAY
}

/** An https URL, http on this machine, or a path on the app's own origin. */
function usableEndpoint(value) {
  const trimmed = value.replace(/\/+$/, '')
  if (/^\/(?!\/)/.test(trimmed)) return trimmed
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

/**
 * The base URL of the pinning API uploads are posted to, or `null`.
 *
 * With 'deployment' accounts this is `VITE_IPFS_UPLOAD_API` and nothing else: a path on the app's own
 * origin (a server-side proxy such as `/api/pinata`, which a static bundle does not have unless
 * its operator adds it) or an https URL. A Pinata credential compiled into the bundle does not
 * configure uploads: it would be a published secret. It must speak Pinata's `pinJSONToIPFS`.
 * Nothing is uploaded where reading is off: nothing could be read back.
 */
export function ipfsUploadEndpoint() {
  if (ipfsReadsOff()) return null
  if (deploymentServiceAccountsOnly()) return usableEndpoint(env('VITE_IPFS_UPLOAD_API'))
  return import.meta.env.PROD && !env('VITE_PINATA_JWT') ? '/api/pinata' : 'https://api.pinata.cloud/pinning'
}

/** Whether content can be both published to IPFS and read back: what a backup needs. */
export function hasIpfsStorage() {
  return ipfsReadGateway() !== null && ipfsUploadEndpoint() !== null
}

/**
 * Where a new wager's encrypted terms are put, or `null` when there is nowhere: 'ipfs', or 'inline'
 * (inside the on-chain reference, utils/crypto/inlineEnvelope.js) for a deployment that brings its
 * own accounts and configured no upload endpoint. A tenant with the built-in accounts never writes
 * inline: with reading turned off it has nowhere. Reading inline terms is not conditional on this.
 */
export function wagerTermsStorage() {
  if (hasIpfsStorage()) return 'ipfs'
  return deploymentServiceAccountsOnly() ? 'inline' : null
}

/** The sentence a surface that discloses states in place of a control that needs that storage. */
export const NO_IPFS_STORAGE_TEXT =
  'This deployment has no IPFS storage service, so this cannot be done here.'

/** The WalletConnect (Reown) project id, or `null`, in which case the connector does not exist. */
export function walletConnectProjectId() {
  const set = env('VITE_WALLETCONNECT_PROJECT_ID')
  if (!deploymentServiceAccountsOnly()) return set || FALLBACK_WALLETCONNECT_PROJECT_ID
  return set || null
}

/** What a link out of the app can be for. `support` includes docs and the tenant's own channels. */
const LINK_KINDS = ['explorer', 'legal', 'support', 'venue']

/**
 * Whether a link of this kind may be offered (spec 128). Explorer, legal and support links always
 * are. A `venue` link sends a member to somebody else's app or site, which a tenant with
 * `settings.venueLinks: "hide"` does not do (absent: 'show').
 */
export function linkOutAllowed(kind) {
  if (!LINK_KINDS.includes(kind)) throw new Error(`Unknown link kind "${kind}".`)
  return kind !== 'venue' || getActiveTenant().settings.venueLinks !== 'hide'
}
