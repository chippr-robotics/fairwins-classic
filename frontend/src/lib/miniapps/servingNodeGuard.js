/**
 * A registry package is not launched in a page whose own origin answers operator methods
 * (spec 129, FR-019).
 *
 * WHY. A mini-app package is third-party code imported into this page (spec 073). The host
 * object bounds what it is GIVEN, but not what the page's origin will answer: a copy of the app
 * that a node serves shares its origin with that node's JSON-RPC listener, and the listener has
 * no credential of its own. If it serves `miner` or `admin`, any script in the page can move the
 * mining reward or drop the node's peers with one `fetch('/')`, and no wrapper on the host object
 * is in that path. Curation reviews what a package does with the host; it was never asked to
 * cover a listener that obeys whoever reaches it.
 *
 * So the two are kept apart at the only place this app controls: the launch. A package is started
 * only where every namespace the serving node answers is one known to change nothing
 * (`PACKAGE_SAFE_NAMESPACES`, an allow list: a namespace nobody here has heard of keeps packages
 * off). The refusal names the namespaces and the two ways out. Unreadable is not "none": an
 * unanswered question about what the origin will obey starts nothing.
 *
 * WHAT THIS IS NOT. It is a check at launch, not isolation. A package that has already run stays
 * in the page until the tab is reloaded, and shares the origin's storage; enabling operator
 * namespaces on a node whose page has run packages calls for a reload, and for clearing the
 * site's data if the package is not trusted. And "a different listener" keeps the two apart only
 * if that listener refuses this page's origin (host contract, section 5).
 *
 * A copy hosted anywhere else (every build of the default tenant) has no such origin, so this
 * answers `null` without a request.
 */
import { getCurrentChainId } from '../../config/networks'
import { isSameOriginDefault } from '../../config/sameOriginRpc'
import { PACKAGE_SAFE_NAMESPACES } from '../node/methods'
import { readModules } from '../node/nodeReads'
import { isRead } from '../node/reading'

export const SERVING_NODE_REFUSAL = Object.freeze({
  OPERATOR: 'serving-node-operator',
  UNREAD: 'serving-node-unread',
})

/** The refusal for a launch in this page, or `null` where a package may be started. */
export async function servingNodeRefusal(read = readModules) {
  const chainId = getCurrentChainId()
  if (!isSameOriginDefault(chainId)) return null
  const reading = await read(chainId)
  if (!isRead(reading)) {
    return {
      code: SERVING_NODE_REFUSAL.UNREAD,
      title: 'This app was not started',
      message:
        'This copy of the app is served by a node, and the node did not say which of its methods this page ' +
        'can call. Apps are started only once that is known, so nothing from the package was run.',
      retryable: true,
    }
  }
  const operator = reading.value.filter((namespace) => !PACKAGE_SAFE_NAMESPACES.includes(namespace))
  if (operator.length === 0) return null
  return {
    code: SERVING_NODE_REFUSAL.OPERATOR,
    title: 'Apps are off while this node takes operator commands here',
    message:
      `The node that serves this page answers ${operator.map((name) => `"${name}"`).join(', ')} methods on the same address, ` +
      'with no credential. An app runs inside this page, so it could send those commands too. Nothing from the ' +
      'package was run. To use apps, serve this page from a listener without those namespaces (and keep them on ' +
      'one that refuses requests from this page), or open a copy of the app that is not served by this node.',
    retryable: false,
  }
}
