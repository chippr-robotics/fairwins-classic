/**
 * The network bound and the edition home (spec 128).
 *
 * A tenant manifest's `settings.chains` is the list of networks that tenant's build may use. This
 * module turns that list into the two things the rest of the app needs: the set of chain ids that
 * survive, and the one chain per cohort that holds membership, the apps catalog and backup
 * pointers.
 *
 * PURE ON PURPOSE. It takes the manifest and the network map as arguments and imports neither
 * `./tenant` nor `./networks`. The rules can then be tested against any manifest without building
 * the app under another tenant, and `config/networks.js` can call it while its own module is still
 * being evaluated.
 *
 * A tenant whose manifest says `settings.bundle: "per-network"` ships one build per network, and
 * each build is bound to its own network alone: the same narrowing, by the same function, so no
 * consumer can tell a sibling network from one the product never declared.
 *
 * Spec 072 specified this intersection and left it to each caller ("callers must still intersect
 * with the build cohort rules"). No caller ever did. So the bound is applied ONCE, to the map
 * every roster is derived from, and not at the call sites.
 */

const COHORTS = ['mainnet', 'testnet']

function chainLists(manifest) {
  const chains = manifest?.settings?.chains
  if (!chains || !Array.isArray(chains.mainnet) || !Array.isArray(chains.testnet)) {
    throw new Error(
      '[network-bound] the tenant manifest must state settings.chains.mainnet and ' +
        'settings.chains.testnet. Run `npm run tenants:validate`.',
    )
  }
  return chains
}

/** Every chain id the tenant lists, across both cohorts. */
export function boundChainIds(manifest) {
  const chains = chainLists(manifest)
  return new Set([...chains.mainnet, ...chains.testnet].map(Number))
}

/**
 * The one network this build is bound to, or `null` for a tenant whose build carries all of its
 * networks. `buildValue` is `VITE_NETWORK_ID`; unset, it is the tenant's primary network, which is
 * what `config/networks.js#getCurrentChainId` answers too.
 */
export function bundleChainId(manifest, buildValue) {
  if (manifest?.settings?.bundle !== 'per-network') return null
  return buildValue ? parseInt(buildValue, 10) : (homeChainId(manifest, 'mainnet') ?? 137)
}

/** Names of the networks declared before the bound, so a refusal can name one the build lacks. */
const declaredNames = new Map()

export function declaredNetworkName(chainId) {
  return declaredNames.get(Number(chainId)) ?? `chain ${Number(chainId)}`
}

/**
 * Remove from `networks` every entry the tenant does not list, or, with `onlyChainId`, every entry
 * but that one (which the tenant must list).
 *
 * MUTATES AND RETURNS THE SAME OBJECT. `config/networks.js` declares its map as the literal
 * `const NETWORKS = { … }`, and two gates read that literal as text
 * (`scripts/release/check-promotion-config.js`, `scripts/finops/check-finops-coverage.js`). Both
 * fail closed on a file they cannot parse, so the literal keeps its name and its shape, and the
 * bound is applied to it afterwards.
 *
 * A chain that is removed is then indistinguishable from one the product never declared:
 * `isSupportedChainId` is false and a direct lookup is `undefined`. That is the path an unknown
 * network already takes, which is why no consumer has to change to respect the bound.
 */
export function applyNetworkBound(networks, manifest, onlyChainId = null) {
  const bound =
    onlyChainId === null ? boundChainIds(manifest) : new Set([assertChainInBound(onlyChainId, manifest)])
  for (const key of Object.keys(networks)) {
    if (networks[key]?.name) declaredNames.set(Number(key), networks[key].name)
    if (!bound.has(Number(key))) delete networks[key]
  }
  if (Object.keys(networks).length === 0) {
    throw new Error(
      `[network-bound] tenant "${manifest?.id}" lists no network this build declares ` +
        `(listed: ${[...bound].join(', ') || 'none'}). A build with no network has no product.`,
    )
  }
  return networks
}

/**
 * The tenant's stated home for a cohort, or `undefined` when it states none.
 *
 * `undefined` is the answer for the default tenant, and the caller then uses its own literal
 * (Polygon, Amoy). It is NOT a fallback for a tenant that forgot: the validator refuses a manifest
 * whose list lacks the default home and states no home of its own.
 */
export function homeChainId(manifest, cohort) {
  if (!COHORTS.includes(cohort)) {
    throw new Error(`[network-bound] unknown cohort "${cohort}" — use 'mainnet' or 'testnet'`)
  }
  const stated = chainLists(manifest).home?.[cohort]
  return Number.isInteger(stated) ? stated : undefined
}

/**
 * Refuse a build whose own chain is outside its tenant's bound.
 *
 * `VITE_NETWORK_ID=137` under a tenant that lists only Ethereum Classic would otherwise resolve
 * every "current network" lookup to `undefined` and fall through to whatever default each caller
 * has. A wrong build must stop here and say which networks the tenant has.
 */
export function assertChainInBound(chainId, manifest) {
  const bound = boundChainIds(manifest)
  if (!bound.has(Number(chainId))) {
    throw new Error(
      `[network-bound] this build is for chain ${chainId}, which tenant "${manifest?.id}" does not ` +
        `list. Its networks are: ${[...bound].join(', ')}. Set VITE_NETWORK_ID to one of them.`,
    )
  }
  return Number(chainId)
}
