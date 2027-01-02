// Spec 102 — chain naming helpers for the Protect vault surfaces, re-exported from the grouping
// module so there is ONE strict lookup (`vaultChainName`, never `getNetwork()`, which would relabel
// an unknown chain as the default network — exactly the confusion Protect exists to prevent).

import { NETWORKS } from '../../config/networks'
import { bundleNetworkId } from '../../config/bundle'

export { vaultChainName as chainDisplayName, listChainNames } from './vaultGroups'

/**
 * The name of the one network a single-network bundle serves, or `null` in any other build
 * (spec 128). Copy that says "every network" is only true in the other builds: a vault may also
 * live on a network this bundle does not read.
 */
export function soleNetworkName() {
  const own = bundleNetworkId()
  return own === null ? null : NETWORKS[own]?.name || `Chain ${own}`
}

export function isTestnetChain(chainId) {
  return Boolean(NETWORKS[Number(chainId)]?.isTestnet)
}
