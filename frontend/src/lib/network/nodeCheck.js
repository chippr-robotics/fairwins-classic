/**
 * Is the node serving this app on this app's network? (spec 128, host contract §5)
 *
 * Applies ONLY to the `same-origin` build default. Spec 069 checks the chain id of an endpoint a
 * member saves; nothing checks a build default, and here the default is whatever host served the
 * page. One `eth_chainId` on first use, before any other request to that endpoint.
 *
 * Four answers, and only `ok` lets a request through:
 *   ok         the node answered this app's chain id (kept until revalidated)
 *   mismatch   it answered another chain id: nothing is read from it (kept until asked again)
 *   not-rpc    something answered, and it is not JSON-RPC (a static host: 404, 405, HTML)
 *   unreadable no usable answer: unreachable, timed out, 429 or a server error
 * The last two say nothing about the chain, so they are asked again after a short pause.
 * `again` is the member asking (mismatch included); `revalidate` also re-asks an `ok` one, and
 * keeps what is held if the node gives no usable answer.
 */
import { sameOriginDefaultUrl } from '../../config/sameOriginRpc'

export const NODE_STATES = Object.freeze({
  OK: 'ok',
  MISMATCH: 'mismatch',
  NOT_RPC: 'not-rpc',
  UNREADABLE: 'unreadable',
})

export const NODE_CHECK_TIMEOUT_MS = 8000
export const NODE_CHECK_RETRY_MS = 5000

const verdicts = new Map() // chainId -> { state, reportedChainId, at }
const inflight = new Map() // chainId -> Promise<verdict>
const listeners = new Set()

export class NodeCheckError extends Error {
  constructor(chainId, verdict) {
    super(
      verdict.state === NODE_STATES.MISMATCH
        ? `The node serving this app is on chain ${verdict.reportedChainId}, not chain ${chainId}.`
        : verdict.state === NODE_STATES.NOT_RPC
          ? 'The host serving this app does not answer chain requests.'
          : 'The node serving this app did not answer.',
    )
    this.name = 'NodeCheckError'
    this.nodeState = verdict.state
    this.reportedChainId = verdict.reportedChainId
  }
}

export function getNodeVerdict(chainId) {
  return verdicts.get(Number(chainId)) ?? null
}

export function subscribeNodeVerdicts(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function normalized(url) {
  try {
    return new URL(url).href
  } catch {
    return null
  }
}

/** Whether a request to `url` for `chainId` is a request to the same-origin build default. */
export function isNodeLeg(chainId, url) {
  const origin = sameOriginDefaultUrl(chainId)
  return origin !== null && normalized(url) === normalized(origin)
}

async function ask(url, chainId, signal) {
  const unread = (state) => ({ state, reportedChainId: null })
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal,
    })
  } catch {
    return unread(NODE_STATES.UNREADABLE)
  }
  // 501 is "this server does not do POST", which a plain file server answers.
  if (response.status === 429 || (response.status >= 500 && response.status !== 501)) {
    return unread(NODE_STATES.UNREADABLE)
  }
  if (!response.ok) return unread(NODE_STATES.NOT_RPC)
  let body
  try {
    body = await response.json()
  } catch {
    return unread(signal?.aborted ? NODE_STATES.UNREADABLE : NODE_STATES.NOT_RPC)
  }
  // A hex quantity and nothing else: `Number('')` is 0, which is not a chain anybody answered.
  const result = body?.result
  const reported =
    typeof result === 'string' && /^0x[0-9a-f]{1,13}$/i.test(result) ? Number(result) : 0
  if (reported === 0) {
    return unread(body?.error ? NODE_STATES.UNREADABLE : NODE_STATES.NOT_RPC)
  }
  return {
    state: reported === Number(chainId) ? NODE_STATES.OK : NODE_STATES.MISMATCH,
    reportedChainId: reported,
  }
}

async function askWithDeadline(url, chainId) {
  const controller = new AbortController()
  let timer
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve({ state: NODE_STATES.UNREADABLE, reportedChainId: null })
    }, NODE_CHECK_TIMEOUT_MS)
  })
  try {
    return await Promise.race([ask(url, chainId, controller.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The verdict for a same-origin chain, asking the node when there is none to reuse.
 *
 * @param {number} chainId
 * @param {{ again?: boolean, revalidate?: boolean }} [opts] `again` re-asks now unless the
 *   verdict is `ok`; `revalidate` re-asks now whatever is held
 * @returns {Promise<{state: string, reportedChainId: number|null}|null>} null for any other chain
 */
export function checkNode(chainId, { again = false, revalidate = false } = {}) {
  const id = Number(chainId)
  const url = sameOriginDefaultUrl(id)
  if (url === null) return Promise.resolve(null)
  const held = verdicts.get(id)
  if (held && !revalidate) {
    const keep =
      held.state === NODE_STATES.OK ||
      (!again &&
        (held.state === NODE_STATES.MISMATCH || Date.now() - held.at < NODE_CHECK_RETRY_MS))
    if (keep) return Promise.resolve(held)
  }
  if (inflight.has(id)) return inflight.get(id)
  const attempt = askWithDeadline(url, id).then((answer) => {
    const keepHeld =
      revalidate &&
      answer.state === NODE_STATES.UNREADABLE &&
      (held?.state === NODE_STATES.OK || held?.state === NODE_STATES.MISMATCH)
    const verdict = keepHeld ? held : { ...answer, at: Date.now() }
    verdicts.set(id, verdict)
    inflight.delete(id)
    for (const listener of listeners) listener()
    return verdict
  })
  inflight.set(id, attempt)
  return attempt
}

/** Resolve only when a request to `url` may be sent; throw `NodeCheckError` otherwise. */
export async function assertNode(chainId, url) {
  if (!isNodeLeg(chainId, url)) return
  // A re-ask under way holds requests until it settles, even while an `ok` is held: the tab has
  // just come back, which is when the node may have been repointed. It is bounded by the same
  // deadline, and an unanswered one leaves the held verdict as it was.
  const verdict = await (inflight.get(Number(chainId)) ?? checkNode(chainId))
  if (verdict.state !== NODE_STATES.OK) throw new NodeCheckError(Number(chainId), verdict)
}

/** `fetch` for a viem transport: a request to the same-origin default is checked first. */
export function nodeCheckedFetch(chainId, inner = (input, init) => fetch(input, init)) {
  return (input, init) => {
    const url = typeof input === 'string' ? input : (input?.url ?? String(input))
    if (!isNodeLeg(chainId, url)) return inner(input, init)
    return assertNode(chainId, url).then(() => inner(input, init))
  }
}

/** Test seam. */
export function __resetNodeCheckForTests() {
  verdicts.clear()
  inflight.clear()
  listeners.clear()
}
