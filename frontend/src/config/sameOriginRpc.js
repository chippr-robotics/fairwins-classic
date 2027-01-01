/**
 * The `same-origin` build default (spec 128, host contract §2 and §5).
 *
 * The edition is served by a node on the same listener as its JSON-RPC (`GET` serves the app,
 * `POST /` is JSON-RPC), so the endpoint is the origin that served the page and is not known when
 * the bundle is built. A build states that with the literal `same-origin` in `VITE_RPC_URL_*`.
 *
 * This is the ONE place the literal is understood. `config/networks.js` applies it to `NETWORKS`
 * straight after the literal, so every reader of `rpcUrl` sees a real URL or `null`, never the
 * sentinel. It is a BUILD value only: a member types a real URL (`endpointStore#validateRpcUrl`
 * refuses this one, as it is not a URL).
 *
 * Where the BUILD network's default is the serving origin, no other network has a build default at
 * all: this copy is served by one node, and a public host nobody named must not answer for the rest.
 * A member's own endpoint still applies to them (spec 069).
 *
 * No imports, so a suite that replaces `config/networks` does not replace this.
 */
export const SAME_ORIGIN = 'same-origin'

/** chainId -> the origin, or `null` where there is no page. Holds only `same-origin` chains. */
const sameOriginChains = new Map()

/** Chains whose build default was removed because the build network is served by a node. */
const withheldChains = new Set()

/**
 * The http(s) origin that served the page, else `null`: no `window` (node tooling), or a scheme
 * that cannot be an endpoint (`file:`, a native shell). Never a guessed host.
 */
export function pageOrigin() {
  const location = typeof window === 'undefined' ? null : window.location
  if (!location || (location.protocol !== 'http:' && location.protocol !== 'https:')) return null
  return location.origin
}

/** A build-default value as a URL. Anything but the sentinel is returned untouched. */
export function resolveBuildRpcUrl(value) {
  if (value !== SAME_ORIGIN) return value
  // The edition's bundle check looks for this literal in the built files: it shows that the app
  // carries the code that understands the sentinel. Keep it here and nowhere else.
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.fwRpcResolver = 'fairwins:same-origin-rpc:v1'
  }
  return pageOrigin()
}

/** chainId -> the host a wallet is given for it, where that is not the node serving this app. */
const walletHosts = new Map()

/** A URL a wallet will take from `wallet_addEthereumChain`: https, or http on this machine. */
function walletUsable(url) {
  const { protocol, hostname } = new URL(url)
  return protocol === 'https:' || hostname === 'localhost' || hostname === '127.0.0.1'
}

/**
 * The RPC URL to put in a chain definition, which is what a wallet is handed when it does not
 * know the chain. `publicUrl` is returned untouched in every build but a `same-origin` one. There
 * the build network's wallet gets the serving node, if a wallet can use that URL; otherwise, and
 * for the other network, the public URL stays and its host is kept so the app can say so.
 */
export function walletRpcUrl(chainId, publicUrl) {
  const id = Number(chainId)
  walletHosts.delete(id)
  if (!isSameOriginDefault(id) && !hasNoBuildEndpoint(id)) return publicUrl
  const origin = sameOriginDefaultUrl(id)
  if (origin !== null && walletUsable(origin)) return origin
  walletHosts.set(id, new URL(publicUrl).host)
  return publicUrl
}

/** The host to name beside an offer to switch to this chain, or `null` where there is none. */
export function walletHostFor(chainId) {
  return walletHosts.get(Number(chainId)) ?? null
}

// The switch being asked of the wallet right now, for offers that have no room to say it inline.
let pendingSwitch = null
const switchListeners = new Set()

export function setPendingSwitch(chainId) {
  pendingSwitch = walletHostFor(chainId) === null ? null : Number(chainId)
  for (const listener of switchListeners) listener()
}

export function getPendingSwitch() {
  return pendingSwitch
}

export function subscribePendingSwitch(listener) {
  switchListeners.add(listener)
  return () => switchListeners.delete(listener)
}

/**
 * Resolve the sentinel in the network map, in place, and remember which chains carried it. When
 * `buildChainId`'s default carried it, every other network's build default is removed.
 */
export function applySameOriginRpc(networks, buildChainId) {
  sameOriginChains.clear()
  withheldChains.clear()
  const all = Object.values(networks)
  const isBuild = (network) => Number(network.chainId) === Number(buildChainId)
  const nodeServed = all.some((network) => isBuild(network) && network.rpcUrl === SAME_ORIGIN)
  for (const network of all) {
    if (nodeServed && !isBuild(network)) {
      network.rpcUrl = null
      network.rpcFailoverUrl = null
      withheldChains.add(Number(network.chainId))
      continue
    }
    if (network.rpcUrl === SAME_ORIGIN) {
      network.rpcUrl = resolveBuildRpcUrl(network.rpcUrl)
      sameOriginChains.set(Number(network.chainId), network.rpcUrl)
      // Nothing stands behind the serving node: a second host would answer for it unchecked.
      network.rpcFailoverUrl = null
    }
    if (network.rpcFailoverUrl === SAME_ORIGIN) {
      network.rpcFailoverUrl = resolveBuildRpcUrl(network.rpcFailoverUrl)
    }
  }
}

/** Whether this build has no default endpoint for the chain, on purpose. */
export function hasNoBuildEndpoint(chainId) {
  return withheldChains.has(Number(chainId))
}

/** Whether this chain's build default is the serving origin (even if there is no page). */
export function isSameOriginDefault(chainId) {
  return sameOriginChains.has(Number(chainId))
}

/** The resolved same-origin default for a chain, or `null`. */
export function sameOriginDefaultUrl(chainId) {
  return sameOriginChains.get(Number(chainId)) ?? null
}
