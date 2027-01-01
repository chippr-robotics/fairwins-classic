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
 * No imports, so a suite that replaces `config/networks` does not replace this.
 */
export const SAME_ORIGIN = 'same-origin'

/** chainId -> the origin, or `null` where there is no page. Holds only `same-origin` chains. */
const sameOriginChains = new Map()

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
  return value === SAME_ORIGIN ? pageOrigin() : value
}

/** Resolve the sentinel in the network map, in place, and remember which chains carried it. */
export function applySameOriginRpc(networks) {
  sameOriginChains.clear()
  for (const network of Object.values(networks)) {
    if (network.rpcUrl === SAME_ORIGIN) {
      network.rpcUrl = pageOrigin()
      sameOriginChains.set(Number(network.chainId), network.rpcUrl)
    }
    if (network.rpcFailoverUrl === SAME_ORIGIN) network.rpcFailoverUrl = pageOrigin()
  }
}

/** Whether this chain's build default is the serving origin (even if there is no page). */
export function isSameOriginDefault(chainId) {
  return sameOriginChains.has(Number(chainId))
}

/** The resolved same-origin default for a chain, or `null`. */
export function sameOriginDefaultUrl(chainId) {
  return sameOriginChains.get(Number(chainId)) ?? null
}
