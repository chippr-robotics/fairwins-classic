/**
 * Upload JSON to the endpoint a member named (spec 128). Two APIs, by the member's explicit choice:
 * a pinning service speaking Pinata's `pinJSONToIPFS`, or an IPFS node's `/api/v0/add`.
 *
 * Only this member's credential goes to this member's endpoint, in a header, and a redirect is an
 * error so it cannot be carried elsewhere. The response body is never quoted in an error: a server
 * may echo the request.
 */
import { isValidCid } from '../../constants/ipfs'
import { redactRpcUrl } from './endpointStore'
import { UPLOAD_API_TYPES, uploadAuthHeaders } from './ipfsSettingsStore'

export async function uploadJsonToMemberEndpoint(entry, data, { name, timeoutMs }) {
  const node = entry.apiType === UPLOAD_API_TYPES.NODE
  const where = redactRpcUrl(entry.url)
  const json = JSON.stringify(data)
  let url = `${entry.url}/pinJSONToIPFS`
  let body = JSON.stringify({ pinataContent: data, pinataMetadata: { name }, pinataOptions: { cidVersion: 1 } })
  const headers = { ...uploadAuthHeaders(entry) }
  if (node) {
    url = `${entry.url}/api/v0/add?cid-version=1&pin=true`
    body = new FormData()
    body.append('file', new Blob([json], { type: 'application/json' }), name)
  } else {
    headers['Content-Type'] = 'application/json'
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers,
        body,
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      })
    } catch {
      throw new Error(
        controller.signal.aborted
          ? `Upload to ${where} timed out.`
          : `Upload failed: could not reach ${where}. Check Network settings, IPFS.`,
      )
    }
    if (!response.ok) throw new Error(`Upload failed: ${where} answered HTTP ${response.status}.`)
    const answer = await response.json().catch(() => null)
    const cid = node ? answer?.Hash : answer?.IpfsHash
    if (typeof cid !== 'string' || !isValidCid(cid)) {
      throw new Error(`Upload failed: ${where} did not return a content identifier.`)
    }
    return { cid, uri: `ipfs://${cid}`, size: new Blob([json]).size, timestamp: answer.Timestamp }
  } finally {
    clearTimeout(timer)
  }
}
