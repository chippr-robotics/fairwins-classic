/**
 * The one way the node console talks to a node (spec 129).
 *
 * It talks to the node that SERVED this page and to nothing else: the endpoint is
 * `sameOriginDefaultUrl(chainId)`, never a member's saved endpoint and never a public host. A
 * member's own endpoint is where their wallet reads the chain; these requests start and stop a
 * miner, so they must not follow a setting made for something else.
 *
 * Every request:
 *   - is on the closed list in `methods.js`, or it is not sent;
 *   - waits for the chain check (`nodeCheck`): a node on another network is asked nothing;
 *   - is ONE JSON-RPC request, never a batch (host contract §5);
 *   - has a deadline, and expires to `unreadable`.
 *
 * A write reports whether it was SENT, because "no answer" after sending is not "nothing
 * happened" (`actions.js` turns that into an outcome the operator must check, never a retry).
 */
import { isSameOriginDefault, sameOriginDefaultUrl } from '../../config/sameOriginRpc'
import { NODE_STATES, NodeCheckError, assertNode } from '../network/nodeCheck'
import { NODE_PATHS, NODE_RESOURCES, NODE_TOOLS, methodRow } from './methods'
import { UNREADABLE_REASON, notServed, read, refused, unreadable } from './reading'

export const READ_TIMEOUT_MS = 10000
export const WRITE_TIMEOUT_MS = 20000

const METHOD_NOT_FOUND = -32601

let nextId = 1

/** Whether this build has a node to talk to on `chainId`. Configuration only, no request. */
export function hasServingNode(chainId) {
  return isSameOriginDefault(chainId) && sameOriginDefaultUrl(chainId) !== null
}

function fromCheckError(error) {
  if (error.nodeState === NODE_STATES.MISMATCH) {
    return unreadable(UNREADABLE_REASON.WRONG_CHAIN, { reportedChainId: error.reportedChainId })
  }
  if (error.nodeState === NODE_STATES.NOT_RPC) return unreadable(UNREADABLE_REASON.NOT_RPC)
  return unreadable(UNREADABLE_REASON.UNREACHABLE)
}

/** Resolve to the origin once a request may be sent, or to an `unreadable` reading. */
async function gate(chainId) {
  const origin = hasServingNode(chainId) ? sameOriginDefaultUrl(chainId) : null
  if (origin === null) return { origin: null, blocked: unreadable(UNREADABLE_REASON.NO_NODE) }
  try {
    await assertNode(chainId, origin)
  } catch (error) {
    if (error instanceof NodeCheckError) return { origin: null, blocked: fromCheckError(error) }
    throw error
  }
  return { origin, blocked: null }
}

function fromStatus(status) {
  if (status === 403) return unreadable(UNREADABLE_REASON.ORIGIN_REFUSED, { status })
  if (status === 429 || status >= 500) return unreadable(UNREADABLE_REASON.BUSY, { status })
  return null
}

async function withDeadline(timeoutMs, run) {
  const controller = new AbortController()
  let timer
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(unreadable(UNREADABLE_REASON.TIMEOUT))
    }, timeoutMs)
  })
  try {
    return await Promise.race([run(controller.signal), deadline])
  } finally {
    clearTimeout(timer)
  }
}

async function postJsonRpc(origin, method, params, timeoutMs) {
  return withDeadline(timeoutMs, async (signal) => {
    let response
    try {
      response = await fetch(origin, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
        signal,
      })
    } catch {
      return unreadable(signal.aborted ? UNREADABLE_REASON.TIMEOUT : UNREADABLE_REASON.UNREACHABLE)
    }
    const byStatus = fromStatus(response.status)
    if (byStatus) return byStatus
    let body
    try {
      body = await response.json()
    } catch {
      if (signal.aborted) return unreadable(UNREADABLE_REASON.TIMEOUT)
      return unreadable(response.ok ? UNREADABLE_REASON.NOT_JSON : UNREADABLE_REASON.NOT_RPC, {
        status: response.status,
      })
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      return unreadable(UNREADABLE_REASON.NOT_JSON)
    }
    if (body.error !== undefined && body.error !== null) {
      const error = typeof body.error === 'object' ? body.error : {}
      if (error.code === METHOD_NOT_FOUND) return notServed(method)
      return refused(error)
    }
    if (!Object.hasOwn(body, 'result')) {
      return unreadable(response.ok ? UNREADABLE_REASON.NOT_JSON : UNREADABLE_REASON.NOT_RPC, { status: response.status })
    }
    return read(body.result)
  })
}

async function send(chainId, method, params, timeoutMs) {
  const { origin, blocked } = await gate(chainId)
  if (blocked) return { reading: blocked, sent: false }
  return { reading: await postJsonRpc(origin, method, params, timeoutMs), sent: true }
}

const notListed = (what) => unreadable(UNREADABLE_REASON.NOT_LISTED, { what })

/** A read. Resolves to a reading and never rejects. */
export async function nodeCall(chainId, method, params = []) {
  const row = methodRow(method)
  if (!row || row.write) return notListed(method)
  return (await send(chainId, method, params, READ_TIMEOUT_MS)).reading
}

/**
 * A write, sent once. Resolves to `{ reading, sent }` and never rejects. `sent: false` means the
 * request never left this page, so the node is as it was.
 */
export async function nodeWrite(chainId, method, params = []) {
  const row = methodRow(method)
  if (!row || !row.write) return { reading: notListed(method), sent: false }
  return send(chainId, method, params, WRITE_TIMEOUT_MS)
}

/** The node's text for a tool result: its `text` blocks, in order. */
function toolText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

/**
 * One of the node's own summaries (`tools/call`). `read` holds `{ text, structured }`: `text` is
 * the node's words, shown as text and never parsed for numbers; `structured` is the tool's
 * `structuredContent`, or `null` where the tool has none. A tool that answers `isError` is
 * `refused`, with the node's code in `data.code`.
 */
export async function nodeTool(chainId, name, args = {}) {
  if (!NODE_TOOLS.includes(name)) return notListed(name)
  const { reading } = await send(chainId, 'tools/call', { name, arguments: args }, READ_TIMEOUT_MS)
  if (reading.state === 'not-served') return notServed('mcp_tools')
  if (reading.state !== 'read') return reading
  const result = reading.value
  if (result === null || typeof result !== 'object') return unreadable(UNREADABLE_REASON.SHAPE)
  const text = toolText(result.content)
  const structured =
    result.structuredContent !== null && typeof result.structuredContent === 'object'
      ? result.structuredContent
      : null
  if (result.isError === true) {
    return refused({ message: structured?.message || text, data: structured })
  }
  return read({ text, structured }, reading.at)
}

/** One of the node's JSON resources (`resources/read`), parsed. */
export async function nodeResource(chainId, uri) {
  if (!NODE_RESOURCES.includes(uri)) return notListed(uri)
  const { reading } = await send(chainId, 'resources/read', { uri }, READ_TIMEOUT_MS)
  if (reading.state === 'not-served') return notServed('mcp_resources')
  if (reading.state !== 'read') return reading
  const text = reading.value?.contents?.[0]?.text
  if (typeof text !== 'string') return unreadable(UNREADABLE_REASON.SHAPE)
  try {
    return read(JSON.parse(text), reading.at)
  } catch {
    return unreadable(UNREADABLE_REASON.SHAPE)
  }
}

/**
 * A plain `GET` on the listener. The health paths answer 500 or 503 WITH a JSON body when a
 * check fails, and that body is the answer, so a JSON body is read whatever the status;
 * `read` holds `{ status, body }`.
 */
export async function nodeGet(chainId, path) {
  if (!NODE_PATHS.includes(path)) return notListed(path)
  const { origin, blocked } = await gate(chainId)
  if (blocked) return blocked
  return withDeadline(READ_TIMEOUT_MS, async (signal) => {
    let response
    try {
      response = await fetch(new URL(path, origin).href, { method: 'GET', signal })
    } catch {
      return unreadable(signal.aborted ? UNREADABLE_REASON.TIMEOUT : UNREADABLE_REASON.UNREACHABLE)
    }
    if (response.status === 403) return unreadable(UNREADABLE_REASON.ORIGIN_REFUSED, { status: 403 })
    let body
    try {
      body = await response.json()
    } catch {
      if (signal.aborted) return unreadable(UNREADABLE_REASON.TIMEOUT)
      return unreadable(response.ok ? UNREADABLE_REASON.NOT_JSON : UNREADABLE_REASON.NOT_RPC, {
        status: response.status,
      })
    }
    if (body === null || typeof body !== 'object') return unreadable(UNREADABLE_REASON.NOT_JSON)
    return read({ status: response.status, body })
  })
}
