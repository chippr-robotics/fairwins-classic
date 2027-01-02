/**
 * The member's IPFS settings (spec 128, FR-017, member half): which gateway reads go to, and which
 * endpoint uploads go to. Pure storage and validation. WHICH setting wins is decided in one place,
 * `config/externalServices.js`.
 *
 * The rules are the spec-069 ones for RPC endpoints:
 *   - device-scoped, in `fw_global_prefs` (usable with no wallet connected);
 *   - NEVER in a backup: the upload entry can carry a credential, so this is deliberately absent
 *     from `lib/backup/syncedObjects.js`. Do not add it there;
 *   - the credential travels in a request header only, never in a URL, and every URL shown or put
 *     in a message goes through `redactRpcUrl`.
 */
import { getGlobalPreference, saveGlobalPreference } from '../../utils/userStorage'
import { AUTH_MODES, validateRpcUrl } from './endpointStore'

export const IPFS_PREF_KEY = 'ipfs_services'

export const GATEWAY_MODES = Object.freeze({ DEFAULT: 'default', MEMBER: 'member', OFF: 'off' })
export const UPLOAD_MODES = Object.freeze({ DEFAULT: 'default', MEMBER: 'member', OFF: 'off' })
/** What the upload endpoint speaks. Chosen by the member, never detected. */
export const UPLOAD_API_TYPES = Object.freeze({ PINNING: 'pinning', NODE: 'node' })

const MAX_TOKEN_LENGTH = 2048
const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]{1,64}$/

const EMPTY = Object.freeze({ gateway: null, upload: null })

const trimUrl = (value) => String(value || '').trim().replace(/\/+$/, '')

/** A stored or typed URL, or `''` when the app will not use it. */
export function usableIpfsUrl(value) {
  const url = trimUrl(value)
  if (!url || url.includes('?') || url.includes('#')) return ''
  return validateRpcUrl(url).ok ? url : ''
}

function normalizeGateway(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (entry.mode === GATEWAY_MODES.OFF) return { mode: GATEWAY_MODES.OFF }
  if (entry.mode !== GATEWAY_MODES.MEMBER) return null
  const url = usableIpfsUrl(entry.url)
  return url ? { mode: GATEWAY_MODES.MEMBER, url } : null
}

function normalizeUpload(entry) {
  if (!entry || typeof entry !== 'object') return null
  if (entry.mode === UPLOAD_MODES.OFF) return { mode: UPLOAD_MODES.OFF }
  if (entry.mode !== UPLOAD_MODES.MEMBER) return null
  let url = usableIpfsUrl(entry.url)
  const apiType = entry.apiType === UPLOAD_API_TYPES.NODE ? UPLOAD_API_TYPES.NODE : UPLOAD_API_TYPES.PINNING
  // The app appends the node API path itself, so a pasted one is not doubled.
  if (apiType === UPLOAD_API_TYPES.NODE) url = url.replace(/\/api\/v0$/, '')
  if (!url) return null
  const out = { mode: UPLOAD_MODES.MEMBER, url, apiType }
  const token = String(entry.authToken || '').trim()
  if (token && entry.authMode === AUTH_MODES.BEARER) {
    Object.assign(out, { authMode: AUTH_MODES.BEARER, authToken: token })
  } else if (token && entry.authMode === AUTH_MODES.HEADER) {
    const authHeaderName = String(entry.authHeaderName || '').trim()
    if (HEADER_NAME_RE.test(authHeaderName)) {
      Object.assign(out, { authMode: AUTH_MODES.HEADER, authHeaderName, authToken: token })
    }
  }
  return out
}

/** The request headers a member's upload entry implies. `{}` when there is no credential. */
export function uploadAuthHeaders(entry) {
  if (!entry?.authToken) return {}
  if (entry.authMode === AUTH_MODES.BEARER) return { Authorization: `Bearer ${entry.authToken}` }
  if (entry.authMode === AUTH_MODES.HEADER && entry.authHeaderName) {
    return { [entry.authHeaderName]: entry.authToken }
  }
  return {}
}

/** @returns {{ ok: boolean, errors: Record<string,string> }} for a gateway as typed */
export function validateGatewayEntry(entry = {}) {
  const errors = {}
  if (entry.mode === GATEWAY_MODES.MEMBER) {
    const error = urlError(entry.url, 'Gateway address')
    if (error) errors.url = error
  }
  return { ok: Object.keys(errors).length === 0, errors }
}

/** @returns {{ ok: boolean, errors: Record<string,string> }} for an upload entry as typed */
export function validateUploadEntry(entry = {}) {
  const errors = {}
  if (entry.mode === UPLOAD_MODES.MEMBER) {
    const error = urlError(entry.url, 'Upload address')
    if (error) errors.url = error
    const authMode = entry.authMode || AUTH_MODES.NONE
    const token = String(entry.authToken || '').trim()
    if (authMode !== AUTH_MODES.NONE) {
      if (!token) errors.authToken = 'Enter the key or token, or set authentication to None.'
      else if (token.length > MAX_TOKEN_LENGTH) errors.authToken = 'The key is too long.'
      else if (/\s/.test(token)) errors.authToken = 'The key must not contain spaces.'
    }
    if (authMode === AUTH_MODES.HEADER && !HEADER_NAME_RE.test(String(entry.authHeaderName || '').trim())) {
      errors.authHeaderName = 'Enter the header name, using letters, numbers and - _ . characters.'
    }
  }
  return { ok: Object.keys(errors).length === 0, errors }
}

function urlError(value, label) {
  const url = trimUrl(value)
  if (!url) return `Enter the ${label.toLowerCase()}.`
  const checked = validateRpcUrl(url, { label })
  if (!checked.ok) return checked.error
  if (url.includes('?') || url.includes('#')) {
    return `${label} must not contain "?" or "#". A key goes in the authentication fields, not in the address.`
  }
  return ''
}

// ---------------------------------------------------------------------------
// Persistence + in-memory snapshot
// ---------------------------------------------------------------------------

let snapshot = null
let revision = 0
const listeners = new Set()

function readFromStorage() {
  try {
    const raw = getGlobalPreference(IPFS_PREF_KEY, null)
    if (!raw || typeof raw !== 'object') return EMPTY
    return { gateway: normalizeGateway(raw.gateway), upload: normalizeUpload(raw.upload) }
  } catch {
    return EMPTY
  }
}

/** `{ gateway, upload }`; `null` for a side the member has left on the app default. */
export function loadIpfsSettings() {
  if (snapshot === null) snapshot = readFromStorage()
  return snapshot
}

export function ipfsSettingsRevision() {
  return revision
}

export function subscribeIpfsSettings(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function commit(next) {
  snapshot = next
  revision += 1
  saveGlobalPreference(IPFS_PREF_KEY, next)
  for (const listener of listeners) {
    try {
      listener(revision)
    } catch {
      // A bad subscriber must not break the save.
    }
  }
}

export function saveIpfsGateway(entry) {
  commit({ ...loadIpfsSettings(), gateway: normalizeGateway(entry) })
}

export function saveIpfsUpload(entry) {
  commit({ ...loadIpfsSettings(), upload: normalizeUpload(entry) })
}

/** Test seam: drop the snapshot and tell subscribers, without forgetting them. */
export function __resetIpfsSettingsForTests() {
  snapshot = null
  revision += 1
  for (const listener of listeners) listener(revision)
}
