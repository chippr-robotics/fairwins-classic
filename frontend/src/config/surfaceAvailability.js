/**
 * Surface availability (spec 128, FR-007 to FR-009): does a feature exist on a network?
 *
 * ONE table. The menu, the drawer's search index, the router and deep-link handling ask it, and
 * nothing else decides. A surface exists when three things hold:
 *
 *   1. the tenant enables its feature (the manifest),
 *   2. what it needs is RECORDED on the network (a deployed contract, a network capability),
 *   3. where it needs FairWins' gateway, or IPFS reading or uploading, this deployment has it
 *      (config/externalServices.js).
 *
 * A need is met by the deployment record and by nothing else. A capability flag that disagrees
 * with the record is a bug in the flag, not a second opinion.
 *
 * AVAILABLE IS NOT REACHABLE. This answers "is there something here to offer", from configuration
 * alone, synchronously, with no network read. An available surface whose read then fails shows its
 * own unreadable state; it does not disappear, and an RPC timeout never removes a menu item.
 *
 * Sub-surfaces (`funding-pools`, `membership`, `wrap`, `backup`, `passkey-signup`,
 * `passkey-recovery`) are rows of their own, because a parent that is available does not imply
 * them: Ethereum Classic has the Recovery section and no backup registry.
 */
import { NETWORKS, cohortChainIds, getCurrentChainId, membershipChainId, miniAppChainId } from './networks'
import { getContractAddressForChain } from './contracts'
import { getActiveTenant, isFeatureEnabled } from './tenant'
import { hasWrappedNative } from './wrappedNative'
import { isPasskeySupported } from './passkeySupport'
import { hashPerpAvailableFor } from './hashPerp'
import { perpsCohortSupported } from './perps'
import { isBackupAvailable } from '../lib/backup/backupRegistry'
import { ipfsReadGateway, ipfsReadsOff, ipfsUploadEndpoint, wagerTermsStorage } from './externalServices'
import { isSameOriginDefault } from './sameOriginRpc'

/** Why a surface is absent. `null` from `whyAbsent` means it is available. */
export const ABSENT = Object.freeze({
  NOT_IN_EDITION: 'not-in-edition',
  NOT_ON_NETWORK: 'not-on-network',
  NO_GATEWAY: 'no-gateway',
  NO_SERVICE: 'no-service',
})

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

function recorded(key, chainId) {
  const address = getContractAddressForChain(key, chainId)
  return typeof address === 'string' && ADDRESS_RE.test(address) && address !== ZERO_ADDRESS
}

/** Whether this deployment was built with a FairWins gateway. The RPC-only edition has none. */
export function gatewayConfigured() {
  return (import.meta.env?.VITE_RELAYER_URL || '').trim() !== ''
}

// Each need answers `null` when met, or the reason it is not.
const contract = (key) => (chainId) => (recorded(key, chainId) ? null : ABSENT.NOT_ON_NETWORK)
const contractOn = (key, chain) => () => (recorded(key, chain()) ? null : ABSENT.NOT_ON_NETWORK)
const capability = (name) => (chainId) =>
  NETWORKS[chainId]?.capabilities?.[name] ? null : ABSENT.NOT_ON_NETWORK
const when = (predicate) => (chainId) => (predicate(chainId) ? null : ABSENT.NOT_ON_NETWORK)
const gateway = () => (gatewayConfigured() ? null : ABSENT.NO_GATEWAY)
const service = (configured) => () => (configured() ? null : ABSENT.NO_SERVICE)
const ipfsRead = service(() => ipfsReadGateway() !== null)
const ipfsUpload = service(() => ipfsUploadEndpoint() !== null)
const termsStorage = service(() => wagerTermsStorage() !== null)
const surface = (id) => (chainId) => whyAbsent(id, chainId)
const feature = (id) => () => (isFeatureEnabled(id) ? null : ABSENT.NOT_IN_EDITION)
const anyOf = (...needs) => (chainId) => {
  const reasons = needs.map((need) => need(chainId))
  return reasons.includes(null) ? null : reasons[0]
}

/**
 * `feature` is the tenant feature id that switches the surface (null: no switch, every tenant).
 * `needs` are checked in order; the first one not met is the reason.
 */
export const SURFACE_NEEDS = Object.freeze({
  wagers: { feature: 'wagers', needs: [contract('wagerRegistry')] },
  // A 1v1 wager or an open challenge needs somewhere to put its encrypted terms: IPFS, or the
  // on-chain reference itself. Accepting, resolving and claiming do not, so they stay with `wagers`.
  'wager-create': { feature: 'wagers', needs: [termsStorage, contract('wagerRegistry')] },
  pools: { feature: 'pools', needs: [contract('wagerPoolFactory')] },
  'funding-pools': { feature: 'pools', needs: [contract('fundingPoolFactory')] },
  // Membership lives on ONE network per cohort (spec 071), so the question is asked of that
  // network whatever chain the wallet is on.
  membership: { feature: null, needs: [contractOn('membershipManager', membershipChainId)] },
  swap: { feature: 'swap', needs: [capability('dex')] },
  wrap: { feature: null, needs: [when(hasWrappedNative)] },
  bridge: { feature: 'bridge', needs: [capability('bridge'), contract('bridgeRouter')] },
  earn: { feature: 'earn', needs: [capability('earn')] },
  staking: { feature: 'staking', needs: [capability('staking')] },
  protect: { feature: 'protect', needs: [contract('safeProposalHub')] },
  // The catalog has one home per cohort too (spec 073), and decides which packages run.
  miniapps: { feature: 'miniapps', needs: [ipfsRead, contractOn('miniAppRegistry', miniAppChainId)] },
  'token-mint': { feature: 'token-mint', needs: [surface('miniapps'), contract('tokenFactory')] },
  clearpath: { feature: 'clearpath', needs: [surface('miniapps'), capability('clearpath')] },
  // Reached through Trade, so it needs `swap` enabled as well (tenants/features.json). The
  // predicate is the one the Hashprice tab itself uses, so the two cannot disagree.
  hashperp: { feature: 'hashperp', needs: [feature('swap'), when(hashPerpAvailableFor)] },
  callsigns: { feature: 'callsigns', needs: [contract('callsignRegistry')] },
  predict: { feature: 'predict', needs: [capability('predict'), gateway] },
  collect: { feature: 'collect', needs: [capability('collectibles'), gateway] },
  perps: { feature: 'perps', needs: [gateway, when(perpsCohortSupported)] },
  bitcoin: { feature: 'bitcoin', needs: [gateway] },
  'cross-chain-recovery': { feature: 'cross-chain-recovery', needs: [] },
  recovery: { feature: 'recovery', needs: [] },
  // The copy is pinned to IPFS and read back to check or restore it; the chain holds the pointer.
  backup: { feature: 'recovery', needs: [ipfsRead, ipfsUpload, when(isBackupAvailable)] },
  // The membership rail needs the gateway; the bring-your-own-key rail calls its provider from
  // the browser and needs nothing of ours. Either is enough for the tab to exist.
  assistant: { feature: 'assistant', needs: [anyOf(gateway, feature('assistant-byok'))] },
  'assistant-byok': { feature: 'assistant-byok', needs: [feature('assistant')] },
  news: { feature: 'news', needs: [gateway] },
  // The node console (spec 129) operates the node that SERVED this copy of the app, so it exists
  // only where a node did: a build whose default endpoint is the serving origin. Whether that
  // node serves the operator methods is the node's to say, per request; it is not asked here.
  'node-console': { feature: 'node-console', needs: [when(isSameOriginDefault)] },
  // A passkey can always SIGN IN. Creating an account needs a bundler on the network.
  'passkey-signup': { feature: null, needs: [when(isPasskeySupported)] },
  // Adding a passkey as an owner is only worth its fee where that passkey can then send.
  'passkey-recovery': { feature: 'recovery', needs: [when(isPasskeySupported)] },
})

/** Mini-app packages are IPFS content, and these are mini-apps. */
const SWITCHED_OFF_WITH_IPFS = Object.freeze(['miniapps', 'token-mint', 'clearpath'])

/**
 * Why `surfaceId` is absent on `chainId`, or `null` when it is available.
 * An id with no row is a programming error and throws: "unknown" must not read as "available".
 */
export function whyAbsent(surfaceId, chainId = getCurrentChainId()) {
  const row = SURFACE_NEEDS[surfaceId]
  if (!row) throw new Error(`[surface-availability] no row for "${surfaceId}"`)
  if (row.feature && !isFeatureEnabled(row.feature)) return ABSENT.NOT_IN_EDITION
  for (const need of row.needs) {
    const reason = need(chainId)
    if (reason) return reason
  }
  return null
}

export function isSurfaceAvailable(surfaceId, chainId = getCurrentChainId()) {
  return whyAbsent(surfaceId, chainId) === null
}

/**
 * What this tenant's build does with a surface that exists on none of its networks.
 *
 * `disclose` (the default, and the default tenant): the surface stays and says in place where it
 * is not available. That is what the product has always done, and with eleven networks it is
 * right: the member can usually reach a network that has it.
 *
 * `hide` (an edition bounded to a few networks): the surface is absent. There is nowhere in the
 * build the member could go to use it, so an entry that leads to "not available here" is an entry
 * to nothing.
 */
export function unavailableSurfacePolicy() {
  return getActiveTenant().settings.unavailableSurfaces === 'hide' ? 'hide' : 'disclose'
}

/**
 * Why this BUILD does not offer `surfaceId` at all, or `null` when it does. This is the question
 * the menu, the search index, the router and deep-link handling ask. It is not about the chain
 * the wallet happens to be on:
 *
 * - a feature the tenant has not enabled is never offered;
 * - what is read from IPFS is not offered where the deployment turned IPFS reading off, whatever
 *   the tenant's policy: it is a switch, not something another network could supply;
 * - under `hide`, a surface available on NO network of the build's cohort is not offered, and the
 *   reason is the first one the table gives;
 * - under `disclose`, every enabled surface is offered, and says for itself where it is missing.
 *
 * The cohort, not the whole bound: a mainnet build cannot reach its tenant's test network, so a
 * contract that exists only there is not something this build can offer.
 */
export function whyNotOffered(surfaceId) {
  const row = SURFACE_NEEDS[surfaceId]
  if (!row) throw new Error(`[surface-availability] no row for "${surfaceId}"`)
  if (row.feature && !isFeatureEnabled(row.feature)) return ABSENT.NOT_IN_EDITION
  if (ipfsReadsOff() && SWITCHED_OFF_WITH_IPFS.includes(surfaceId)) return ABSENT.NO_SERVICE
  if (unavailableSurfacePolicy() === 'disclose') return null
  const reasons = cohortChainIds().map((chainId) => whyAbsent(surfaceId, chainId))
  return reasons.includes(null) ? null : reasons[0] ?? ABSENT.NOT_ON_NETWORK
}

export function isSurfaceOffered(surfaceId) {
  return whyNotOffered(surfaceId) === null
}

/** Every surface id, for tests and for the admin view of what a build offers. */
export function surfaceIds() {
  return Object.keys(SURFACE_NEEDS)
}
