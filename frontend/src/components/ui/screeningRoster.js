/**
 * Spec 128 — what the screening words may name. A build whose roster holds no list, or one, must
 * not talk about lists it never asks. The roster is read from `lib/screening/sources.js`, so no
 * network or tenant is named here.
 */
import { screeningChainIds, screeningSourcesFor } from '../../lib/screening/sources'

/** The roster when it holds at most one source, else `null` (the usual wording stands). */
export function smallScreeningRoster() {
  try {
    const sources = screeningChainIds().flatMap((id) => screeningSourcesFor(id))
    return sources.length <= 1 ? sources : null
  } catch {
    // A roster that cannot be worked out is not a short one.
    return null
  }
}

/** The line shown while a sweep runs. */
export function screeningProgressText() {
  const small = smallScreeningRoster()
  if (!small) return 'Checking the sanctions and issuer freeze lists…'
  return small.length ? `Checking the ${small[0].label}…` : 'Checking this address…'
}
