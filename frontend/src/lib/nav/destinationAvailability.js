/**
 * Whether a search destination's surface exists in this session.
 *
 * The drawer filters nav ITEMS for the tenant and the active chain before it consults the search
 * index, so an entry cannot resurrect a hidden item. A destination INSIDE a surviving item can still
 * be hidden: Trade always exists, but its Perps and Hashprice tabs do not. Each condition below is
 * the same predicate the tab itself uses, so a search result and the tab cannot disagree. A card
 * that renders for passkey sessions only says so on its index entry (`passkeyOnly`). A destination
 * with neither exists whenever its item does.
 */
import { isFeatureEnabled } from '../../config/tenant'
import { hashPerpAvailableFor } from '../../config/hashPerp'
import { perpsGatewayUrl } from '../../config/perps'
import { VIEW_SURFACES, isNavItemEnabledForTenant } from '../../config/appNav'
import { isSurfaceOffered } from '../../config/surfaceAvailability'

// Destinations that are a surface of their own inside an item that survives without them. The
// Trade and Earn views are read from the same map their tabs read; a view's destination id is
// `<tab>-<view>`. `earn-stake`, `trade-bridge` and so on.
const DESTINATION_SURFACES = Object.freeze({
  ...Object.fromEntries(
    Object.entries(VIEW_SURFACES).flatMap(([tab, views]) =>
      Object.entries(views).map(([view, surfaceId]) => [`${tab}-${view}`, surfaceId]),
    ),
  ),
  'home-request-pool': 'funding-pools',
  backup: 'backup',
  'recover-account': 'passkey-recovery',
  'guttertoken-key': 'assistant-byok',
  // The Settings card of Predict's market categories (spec 128).
  markets: 'predict',
})

// What a destination asks of the session, on top of the build offering it.
const SESSION_CONDITIONS = Object.freeze({
  'trade-perps': () => perpsGatewayUrl() !== '',
  'trade-hashprice': ({ chainId }) => isFeatureEnabled('hashperp') && hashPerpAvailableFor(chainId),
})

const CONDITIONS = Object.freeze(
  Object.fromEntries(
    Object.entries(DESTINATION_SURFACES).map(([id, surfaceId]) => [
      id,
      (session) => isSurfaceOffered(surfaceId) && (SESSION_CONDITIONS[id]?.(session) ?? true),
    ]),
  ),
)

/** Ids that carry a condition, for the test that ties each to a real destination. */
export const CONDITIONAL_DESTINATION_IDS = Object.freeze(Object.keys(CONDITIONS))

/**
 * @param {{id: string, passkeyOnly?: boolean}} destination
 * @param {{chainId?: number|null, isPasskey?: boolean}} [session]  the network the wallet is on, if
 *   any, and whether this is a passkey session
 */
export function destinationAvailable(destination, session = {}) {
  if (destination?.passkeyOnly && !session.isPasskey) return false
  // A card under a section the build does not offer. The drawer never asks (it drops the item
  // first); the assistant's `find_in_app` reads every destination and does.
  if (destination?.navId && !isNavItemEnabledForTenant(destination.navId)) return false
  const condition = CONDITIONS[destination?.id]
  return condition ? Boolean(condition(session)) : true
}
