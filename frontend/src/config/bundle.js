/**
 * Spec 128 — what a single-network bundle answers about a chain that came from DATA: a link, a
 * scanned code, a pasted address, a saved record. Rosters need none of this (the bound already
 * removed the other network from every map); a chain id that arrives from outside does.
 *
 * Every answer is "no" for a tenant whose build carries all of its networks, the default tenant
 * included. Reads `virtual:tenant` directly, so a suite that replaces `config/networks` or
 * `config/tenant` does not have to replace this.
 */
import { activeTenantManifest } from 'virtual:tenant'
import { boundChainIds, bundleChainId, declaredNetworkName } from './networkBound'

/** The one network this build reads and signs for, or `null`. */
export function bundleNetworkId() {
  return bundleChainId(activeTenantManifest, import.meta.env?.VITE_NETWORK_ID)
}

/** Whether `chainId` is an EVM chain this single-network build is not for. */
export function isOutsideBundle(chainId) {
  const own = bundleNetworkId()
  if (own === null || chainId === null || chainId === undefined || chainId === '') return false
  const id = Number(chainId)
  return Number.isInteger(id) && id !== own
}

/**
 * The network to file a record under that the member makes now (an address-book row). A
 * single-network bundle files it under its own network, whatever the wallet is on: a row tagged
 * with the wallet's network would be hidden as soon as it was saved. Otherwise the wallet's.
 */
export function recordChainId(walletChainId) {
  return bundleNetworkId() ?? walletChainId
}

/**
 * The query string of a link this app MAKES, naming its network (`chain=`, the payment-link
 * parameter) in a single-network bundle. Unchanged in every other build.
 */
export function withBundleChain(url) {
  const own = bundleNetworkId()
  if (own === null) return url
  return `${url}${url.includes('?') ? '&' : '?'}chain=${own}`
}

/** The sentence that refuses a link naming another network (its `chain=`), or `null`. */
export function linkRefusal(search) {
  const chain = new URLSearchParams(search || '').get('chain')
  // A Bitcoin network's string id is not this rule's to refuse.
  return /^\d+$/.test(chain ?? '') ? otherNetworkRefusal(chain, 'This link') : null
}

/** "Use the app for X." only where this edition has one: a network the tenant lists. */
function elsewhere(chainId) {
  return boundChainIds(activeTenantManifest).has(Number(chainId))
    ? ` Use the app for ${declaredNetworkName(chainId)}.`
    : ''
}

/** The sentence that refuses a request made for another network, or `null`. */
export function otherNetworkRefusal(chainId, subject = 'This request') {
  if (!isOutsideBundle(chainId)) return null
  return (
    `${subject} is for ${declaredNetworkName(chainId)}. This app serves only ` +
    `${declaredNetworkName(bundleNetworkId())}.${elsewhere(chainId)}`
  )
}

/**
 * Why a transaction that names `chainId` is not sent here, or `null`.
 *
 * A named network is never re-aimed, and that includes a name nobody here can read: an id that is
 * present and is not the bundle's is refused, whether it names a network or is not a number at all.
 */
export function namedNetworkRefusal(chainId, subject = 'This transaction') {
  const own = bundleNetworkId()
  if (own === null || chainId == null || Number(chainId) === own) return null
  return (
    otherNetworkRefusal(chainId, subject) ??
    `${subject} names a network this app cannot read, so nothing has been sent.`
  )
}

/** The same for a wallet that is connected on another network, or `null`. */
export function otherWalletNetworkRefusal(chainId) {
  if (!isOutsideBundle(chainId)) return null
  const own = declaredNetworkName(bundleNetworkId())
  return (
    `Your wallet is on ${declaredNetworkName(chainId)}. This app serves only ${own}, so nothing has ` +
    `been signed. Switch your wallet to ${own}.`
  )
}

/**
 * The host that served this page, or `null` outside a single-network bundle. A node serves the
 * bundle from its own address, so the manifest's `appUrl` is not where this copy of the app is.
 */
export function servedHost() {
  return bundleNetworkId() === null ? null : window.location.host
}
