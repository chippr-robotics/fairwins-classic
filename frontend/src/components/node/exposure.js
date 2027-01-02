/**
 * Who else can send what this console sends (spec 129).
 *
 * The node asks for no sign-in on these methods: its protection is which namespaces its listener
 * serves and where the listener is bound. So the console says what that comes to for THIS
 * listener, from two facts it can see: the address the page was served from, and what
 * `rpc_modules` answered. It does not guess at firewalls or proxies in between.
 */
import { isLoopbackHost } from '../../lib/network/endpointStore'
import { OPERATOR_NAMESPACES } from '../../lib/node/methods'

export function pageHost() {
  return typeof window === 'undefined' ? null : window.location.hostname
}

/**
 * @param {string[]|null} served the namespaces `rpc_modules` listed, or null when unread
 * @param {string|null} host
 * @returns {{ level: 'unknown'|'local'|'reachable', operator: string[], host: string|null }}
 */
/** Was this page opened on the machine it was served from? Says nothing of where the listener is bound. */
export function isLoopbackPage(host = pageHost()) {
  return host !== null && isLoopbackHost(host)
}

/**
 * Is this page drawn inside another page? A framed console can be clicked through by the page
 * around it, and its requests carry this page's own origin, so no check on the node stops them.
 * The test runner draws the app in a frame of its own; a page from another origin cannot set
 * that marker on this window.
 */
export function isFramed(win = typeof window === 'undefined' ? null : window) {
  if (!win || win.Cypress) return false
  try {
    return win.top !== win.self
  } catch {
    return true
  }
}

export function assessExposure(served, host = pageHost()) {
  if (!Array.isArray(served)) return { level: 'unknown', operator: [], host }
  const operator = OPERATOR_NAMESPACES.filter((namespace) => served.includes(namespace))
  const local = isLoopbackPage(host)
  return { level: local || operator.length === 0 ? 'local' : 'reachable', operator, host }
}
