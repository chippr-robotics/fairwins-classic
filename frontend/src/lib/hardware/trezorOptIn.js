/**
 * Whether this device may use Trezor (spec 128, FR-010).
 *
 * Trezor signs through Trezor's own website (connect.trezor.io), a third party. A tenant with
 * `settings.trezor: "opt-in"` therefore offers it only after the member turns it on here. Absent
 * or "listed" (the default tenant): Trezor is always on and there is nothing to turn on.
 *
 * The choice is device-scoped (`fw_global_prefs.trezor_enabled`) and deliberately absent from
 * `lib/backup/syncedObjects.js`: agreeing on one device says nothing about another. Saved accounts
 * ARE backed up, so a saved Trezor account beside a switch that is off is an ordinary state. It is
 * never filtered out or removed: the address is the member's whatever this says.
 *
 * Storage is the only copy, so every read is current, including a change made in another tab.
 * This module loads no vendor code.
 */
import { getActiveTenant } from '../../config/tenant'
import { getGlobalPreference, saveGlobalPreference } from '../../utils/userStorage'

export const TREZOR_PREF_KEY = 'trezor_enabled'

export const TREZOR_OFF_TEXT = 'Trezor is turned off on this device. Turn it on to sign with this account.'

/** What turning it on means. Shown wherever it can be turned on. */
export const TREZOR_DISCLOSURE =
  'Trezor devices work through Trezor’s own website, connect.trezor.io, which opens in a window each time you '
  + 'connect or sign. Trezor receives this site’s address and support email, and can see your internet address '
  + 'and what you ask it to sign. Ledger and Sigil do not use a website.'

const listeners = new Set()
const emit = () => {
  for (const l of [...listeners]) l()
}
const onStorage = (e) => {
  if (e.key === null || e.key === 'fw_global_prefs') emit()
}

/** Be told when the choice may have changed, here or in another tab. Returns an unsubscribe. */
export function subscribeTrezor(listener) {
  if (listeners.size === 0) globalThis.window?.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) globalThis.window?.removeEventListener('storage', onStorage)
  }
}

/** Whether this tenant asks the member first. Fixed for a build. */
export function trezorNeedsOptIn() {
  return getActiveTenant().settings.trezor === 'opt-in'
}

export function isTrezorOn() {
  return !trezorNeedsOptIn() || getGlobalPreference(TREZOR_PREF_KEY, false) === true
}

/** Whether `vendor` is one this device has not turned on. */
export function vendorTurnedOff(vendor) {
  return vendor === 'trezor' && !isTrezorOn()
}

/**
 * Turn Trezor on or off on this device.
 * @returns {boolean} whether the browser kept the choice; when it did not, nothing changed.
 */
export function setTrezorOn(on) {
  saveGlobalPreference(TREZOR_PREF_KEY, on === true)
  emit()
  return getGlobalPreference(TREZOR_PREF_KEY, false) === (on === true)
}
