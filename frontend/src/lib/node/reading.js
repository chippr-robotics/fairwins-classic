/**
 * What one question to the serving node came to (spec 129).
 *
 * Four outcomes, and only one of them holds a value:
 *
 *   read        the node answered. `value` is what it said.
 *   not-served  the node does not serve this method (JSON-RPC -32601): the namespace is not in
 *               its `apis` list, or this build of the node has no such method. A definite answer
 *               about the node's configuration, and not a failure.
 *   refused     the node understood and said no, in its own words (`code`, `message`, `data`):
 *               stratum is disabled, a parameter is wrong, a ban table is full.
 *   unreadable  no usable answer: unreachable, timed out, another chain, not JSON, or a shape
 *               this app does not recognise. It says nothing about the node's state.
 *
 * Three of the four constructors take no value, so "zero because the read failed" has nowhere to
 * be written (the spec-089 `reading.js` device). A consumer that wants a number must first ask
 * `isRead`.
 */
export const READING = Object.freeze({
  READ: 'read',
  NOT_SERVED: 'not-served',
  REFUSED: 'refused',
  UNREADABLE: 'unreadable',
})

/** Why a reading is unreadable. Shown as a sentence by `describeReading`. */
export const UNREADABLE_REASON = Object.freeze({
  NO_NODE: 'no-node',
  WRONG_CHAIN: 'wrong-chain',
  NOT_RPC: 'not-rpc',
  UNREACHABLE: 'unreachable',
  TIMEOUT: 'timeout',
  ORIGIN_REFUSED: 'origin-refused',
  BUSY: 'busy',
  NOT_JSON: 'not-json',
  SHAPE: 'unexpected-shape',
  NOT_LISTED: 'not-listed',
})

export function read(value, at = Date.now()) {
  return Object.freeze({ state: READING.READ, value, at })
}

export function notServed(method) {
  return Object.freeze({ state: READING.NOT_SERVED, method: String(method) })
}

export function refused({ code = null, message = '', data = null } = {}) {
  return Object.freeze({
    state: READING.REFUSED,
    code: Number.isInteger(code) ? code : null,
    message: typeof message === 'string' ? message : '',
    data: data ?? null,
  })
}

export function unreadable(reason, detail = null) {
  return Object.freeze({ state: READING.UNREADABLE, reason: String(reason), detail })
}

export const isRead = (reading) => reading?.state === READING.READ
export const isNotServed = (reading) => reading?.state === READING.NOT_SERVED
export const isRefused = (reading) => reading?.state === READING.REFUSED
export const isUnreadable = (reading) => reading?.state === READING.UNREADABLE

/** Thrown by a shape reader: the node answered, and not in a form this app knows. */
export class ShapeError extends Error {
  constructor(what) {
    super(`unexpected shape: ${what}`)
    this.name = 'ShapeError'
  }
}

/**
 * Apply `shape` to a `read` reading's value. Any other reading passes through untouched, and a
 * value `shape` cannot read becomes `unreadable`, never a half-filled object.
 */
export function mapReading(reading, shape) {
  if (!isRead(reading)) return reading
  try {
    return read(shape(reading.value), reading.at)
  } catch (error) {
    if (error instanceof ShapeError) return unreadable(UNREADABLE_REASON.SHAPE, error.message)
    throw error
  }
}

const UNREADABLE_SENTENCES = Object.freeze({
  [UNREADABLE_REASON.NO_NODE]: 'This copy of the app is not served by a node.',
  [UNREADABLE_REASON.WRONG_CHAIN]: 'The node serving this app is on another network, so nothing is read from it.',
  [UNREADABLE_REASON.NOT_RPC]: 'The host serving this app does not answer node requests.',
  [UNREADABLE_REASON.UNREACHABLE]: 'The node did not answer.',
  [UNREADABLE_REASON.TIMEOUT]: 'The node did not answer in time.',
  [UNREADABLE_REASON.ORIGIN_REFUSED]:
    'The node refused the request from this page. Its allowed origins do not include the address this app is served from.',
  [UNREADABLE_REASON.BUSY]: 'The node is busy or failing: it answered with a server error.',
  [UNREADABLE_REASON.NOT_JSON]: 'The node answered with something that is not a node response.',
  [UNREADABLE_REASON.SHAPE]: 'The node answered in a form this version of the app does not read.',
  [UNREADABLE_REASON.NOT_LISTED]: 'This app does not send that request.',
})

/** One sentence for a reading that holds no value. `null` for a `read` one. */
export function describeReading(reading) {
  if (!reading || isRead(reading)) return null
  if (isNotServed(reading)) {
    const namespace = reading.method.includes('_') ? reading.method.split('_')[0] : reading.method
    return `Not served by this node: the "${namespace}" methods are not enabled on its listener.`
  }
  if (isRefused(reading)) {
    return reading.message ? `The node refused: ${reading.message}` : 'The node refused the request.'
  }
  return UNREADABLE_SENTENCES[reading.reason] ?? 'The node could not be read.'
}
