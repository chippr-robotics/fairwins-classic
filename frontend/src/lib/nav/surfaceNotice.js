/**
 * What a member is told when they follow a link to something this build does not offer (spec 128,
 * FR-007). The reasons come from config/surfaceAvailability.js; the sentences live here once.
 */
import { ABSENT, unavailableSurfacePolicy, whyNotOffered } from '../../config/surfaceAvailability'
import { ipfsOffWhere } from '../../config/externalServices'

/** Router-state key the redirect to the home screen carries the reason in. */
export const SURFACE_NOTICE_STATE = 'surfaceNotice'

export const SURFACE_NOTICE_TEXT = Object.freeze({
  [ABSENT.NOT_IN_EDITION]: 'The page you asked for is not part of this edition.',
  [ABSENT.NOT_ON_NETWORK]: 'The page you asked for is not available on this network.',
  [ABSENT.NO_GATEWAY]: 'The page you asked for needs a service this deployment does not have.',
  // A getter: the member may have turned IPFS off themselves (spec 128).
  get [ABSENT.NO_SERVICE]() {
    return ipfsOffWhere() === 'in this deployment'
      ? 'The page you asked for needs a service this deployment does not have.'
      : 'The page you asked for needs IPFS, which is turned off in your Network settings.'
  },
})

/** The first reason any of `surfaceIds` is not offered by this build, or null. */
export function reasonNotOffered(...surfaceIds) {
  for (const id of surfaceIds) {
    const reason = whyNotOffered(id)
    if (reason) return reason
  }
  return null
}

/**
 * `reasonNotOffered`, for a tenant that HIDES what it lacks. A tenant that discloses keeps the
 * quiet fallback a section or view has always had (the default tab or view, no notice).
 */
export function hiddenReason(...surfaceIds) {
  return unavailableSurfacePolicy() === 'hide' ? reasonNotOffered(...surfaceIds) : null
}
