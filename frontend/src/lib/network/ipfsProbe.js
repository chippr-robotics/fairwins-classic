/**
 * Ask an IPFS gateway or upload endpoint whether it is there, before a member's setting is saved
 * (spec 128, following the spec-069 rule: a wrong answer is refused with the reason, no answer is
 * saved with the failure shown).
 *
 * Every request is bounded by a deadline. No message carries a credential, a response body or more
 * of a URL than `redactRpcUrl` leaves.
 */
import { redactRpcUrl } from './endpointStore'
import { UPLOAD_API_TYPES, uploadAuthHeaders } from './ipfsSettingsStore'

/**
 * An identity CID: the content ("hello", raw) is inside the CID itself, so a gateway answers it
 * from nothing, with no lookup on the network.
 */
export const PROBE_CID = 'bafkqablimvwgy3y'
export const PROBE_BODY = 'hello'
export const PROBE_TIMEOUT_MS = 8000

/** `ok` false and `refused` true means: do not save this. */
const result = (ok, code, message, refused = false) => ({ ok, code, message, refused })

async function request(url, init, { fetchImpl, timeoutMs = PROBE_TIMEOUT_MS }, read) {
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args))
  const controller = new AbortController()
  let timer
  // The deadline covers the body as well, and holds even where a fetch ignores its signal.
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('deadline'))
    }, timeoutMs)
  })
  try {
    return await Promise.race([
      (async () => read(await doFetch(url, { ...init, credentials: 'omit', signal: controller.signal })))(),
      deadline,
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function probeIpfsGateway(base, options = {}) {
  const where = redactRpcUrl(base)
  const unreachable = result(false, 'unreachable', `Could not reach ${where}.`)
  try {
    return await request(
      `${String(base).replace(/\/+$/, '')}/ipfs/${PROBE_CID}`,
      { method: 'GET', cache: 'no-store' },
      options,
      async (response) => {
        if (response.ok) {
          const body = await response.text()
          return body === PROBE_BODY
            ? result(true, 'ok', `${where} served the IPFS test file.`)
            : result(false, 'not-ipfs', `${where} answered, but not with the IPFS test file. It is not an IPFS gateway.`, true)
        }
        if (response.status === 404 || response.status === 405) {
          return result(false, 'not-ipfs', `${where} answered HTTP ${response.status} for the IPFS test file. It is not an IPFS gateway.`, true)
        }
        return result(false, 'unreachable', `${where} answered HTTP ${response.status} and did not serve the test file.`)
      },
    )
  } catch {
    return unreachable
  }
}

export async function probeIpfsUpload(entry, options = {}) {
  const base = String(entry.url).replace(/\/+$/, '').replace(/\/api\/v0$/, '')
  const where = redactRpcUrl(base)
  const node = entry.apiType === UPLOAD_API_TYPES.NODE
  const cors = node ? ' Check that the node is running and allows requests from this app (CORS).' : ''
  try {
    return await request(
      node ? `${base}/api/v0/version` : `${base}/pinJSONToIPFS`,
      // A redirect would carry the credential to another address.
      { method: node ? 'POST' : 'GET', headers: uploadAuthHeaders(entry), redirect: 'error', cache: 'no-store' },
      options,
      async (response) => {
        if (response.status === 401 || response.status === 403) {
          return result(false, 'denied', `${where} refused the request (HTTP ${response.status}). Check the key.`)
        }
        if (!node) {
          // A pinning service has nothing to ask that does not upload something.
          return response.status >= 500
            ? result(false, 'unreachable', `${where} answered HTTP ${response.status}.`)
            : result(true, 'unverified', `${where} answers. Whether it accepts uploads is not known until one is made.`)
        }
        if (response.ok) {
          const body = await response.json().catch(() => null)
          return typeof body?.Version === 'string'
            ? result(true, 'ok', `${where} is an IPFS node.`)
            : result(false, 'not-ipfs', `${where} answered, but not as an IPFS node API.`, true)
        }
        if (response.status === 404 || response.status === 405) {
          return result(false, 'not-ipfs', `${where} answered HTTP ${response.status}. It is not an IPFS node API.`, true)
        }
        return result(false, 'unreachable', `${where} answered HTTP ${response.status}.`)
      },
    )
  } catch {
    return result(false, 'unreachable', `Could not reach ${where}.${cors}`)
  }
}
