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
 * THE MEMBER'S OWN SETTING COMES FIRST, where the tenant has 'deployment' accounts: they may name a
 * gateway or an upload endpoint, or turn either off (Network settings, lib/network/ipfsSettingsStore).
 * Precedence, here and nowhere else: member setting, then build setting, then built-in default.
 * Every function reads it at call time.
 *
 * `null` is a fact about the configuration, never a failed read.
 */
import { getActiveTenant } from './tenant'
import {
  GATEWAY_MODES,
  UPLOAD_MODES,
  loadIpfsSettings,
  subscribeIpfsSettings,
} from '../lib/network/ipfsSettingsStore'

const PUBLIC_IPFS_GATEWAY = 'https://gateway.pinata.cloud'
const FALLBACK_WALLETCONNECT_PROJECT_ID = 'e7a122e5963ecec9bb2ab09e08bca54f'
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

// One literal read per variable. Indexing the env object by a name makes Vite compile EVERY
// `VITE_` value in the build environment into the bundle, read by the app or not.
const ENV = {
  VITE_IPFS_GATEWAY: () => import.meta.env.VITE_IPFS_GATEWAY,
  VITE_PINATA_GATEWAY: () => import.meta.env.VITE_PINATA_GATEWAY,
  VITE_IPFS_UPLOAD_API: () => import.meta.env.VITE_IPFS_UPLOAD_API,
  VITE_PINATA_JWT: () => import.meta.env.VITE_PINATA_JWT,
  VITE_WALLETCONNECT_PROJECT_ID: () => import.meta.env.VITE_WALLETCONNECT_PROJECT_ID,
}
const env = (name) => String(ENV[name]() || '').trim()

/** Whether uploads and WalletConnect use only accounts the deployment configured. */
export function deploymentServiceAccountsOnly() {
  return getActiveTenant().settings.serviceAccounts === 'deployment'
}

/** Whether this tenant's members may name their own IPFS services. */
export function memberIpfsSettingsOffered() {
  return deploymentServiceAccountsOnly()
}

// Storage is asked first: with nothing saved, no caller has to have a tenant.
function memberSetting(side) {
  const entry = loadIpfsSettings()[side]
  return entry && memberIpfsSettingsOffered() ? entry : null
}

const buildReadsOff = () => env('VITE_IPFS_GATEWAY').toLowerCase() === 'off'
const buildNamedGateway = () => (buildReadsOff() ? '' : env('VITE_IPFS_GATEWAY') || env('VITE_PINATA_GATEWAY'))

/** What the app does when the member chooses nothing: the gateway's URL, or `null` for off. */
export function appIpfsGateway() {
  return buildReadsOff() ? null : buildNamedGateway() || PUBLIC_IPFS_GATEWAY
}

/** Whether IPFS reading is turned off, by the member or by the deployment. */
export function ipfsReadsOff() {
  const mine = memberSetting('gateway')
  return mine ? mine.mode === GATEWAY_MODES.OFF : buildReadsOff()
}

/** Where a sentence about IPFS being off says it was turned off. */
export function ipfsOffWhere() {
  return memberSetting('gateway')?.mode === GATEWAY_MODES.OFF ? 'in your Network settings' : 'in this deployment'
}

/** The gateway the member named, or `''`. */
export function memberIpfsGateway() {
  const mine = memberSetting('gateway')
  return mine?.mode === GATEWAY_MODES.MEMBER ? mine.url : ''
}

/** The gateway the member or the deployment named, or `''`. */
export function namedIpfsGateway() {
  return ipfsReadsOff() ? '' : memberIpfsGateway() || buildNamedGateway()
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
  const mine = memberSetting('upload')
  if (mine) return mine.mode === UPLOAD_MODES.MEMBER ? mine.url : null
  return appIpfsUploadEndpoint()
}

/** What the app uploads to when the member chooses nothing, or `null`. */
export function appIpfsUploadEndpoint() {
  if (deploymentServiceAccountsOnly()) return usableEndpoint(env('VITE_IPFS_UPLOAD_API'))
  return import.meta.env.PROD && !env('VITE_PINATA_JWT') ? '/api/pinata' : 'https://api.pinata.cloud/pinning'
}

/** The member's own upload entry (URL, API type, credential) when uploads go to it, or `null`. */
export function memberIpfsUpload() {
  const mine = ipfsReadsOff() ? null : memberSetting('upload')
  return mine?.mode === UPLOAD_MODES.MEMBER ? mine : null
}

/** Whether content can be both published to IPFS and read back: what a backup needs. */
export function hasIpfsStorage() {
  return ipfsReadGateway() !== null && ipfsUploadEndpoint() !== null
}

/**
 * Where a new wager's encrypted terms are put, or `null` when there is nowhere.
 *
 * A deployment that brings its own accounts ALWAYS writes 'inline' (inside the on-chain reference,
 * utils/crypto/inlineEnvelope.js), whatever upload endpoint it or the member configured. Terms
 * belong to both parties, and the other party must be able to read them with nothing but an RPC
 * endpoint: an upload to one party's own node or pinning account cannot promise that. An upload
 * endpoint there serves what is the member's alone (a data backup).
 *
 * A tenant with the built-in accounts writes 'ipfs' and never inline: with reading turned off it
 * has nowhere. Reading inline terms is not conditional on this.
 */
export function wagerTermsStorage() {
  if (deploymentServiceAccountsOnly()) return 'inline'
  return hasIpfsStorage() ? 'ipfs' : null
}

/** The sentence a surface that discloses states in place of a control that needs that storage. */
// A live binding: it follows the member's settings without a caller asking again.
const storageText = () =>
  memberSetting('upload')?.mode === UPLOAD_MODES.OFF || ipfsOffWhere() !== 'in this deployment'
    ? 'IPFS storage is turned off in your Network settings, so this cannot be done here.'
    : 'This deployment has no IPFS storage service, so this cannot be done here.'
export let NO_IPFS_STORAGE_TEXT = 'This deployment has no IPFS storage service, so this cannot be done here.'
const refreshStorageText = () => {
  NO_IPFS_STORAGE_TEXT = storageText()
}
subscribeIpfsSettings(refreshStorageText)
if (loadIpfsSettings().gateway || loadIpfsSettings().upload) refreshStorageText()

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
