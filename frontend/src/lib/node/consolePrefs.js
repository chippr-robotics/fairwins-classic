/**
 * The node console's settings on this device (spec 129).
 *
 * `readOnly` is the web form of the TUI's `fukuii.tui.read-only`: while it is on, the console
 * sends no request that changes the node. It is a guard against a slip, on THIS device, and not a
 * permission: the node decides what it accepts, and anything else that can reach its listener is
 * not bound by it.
 *
 * Device-scoped (`fw_global_prefs.node_console`), usable with no wallet, and deliberately absent
 * from `lib/backup/syncedObjects.js`: it describes one device's relationship to one node.
 */
import { getGlobalPreference, saveGlobalPreference } from '../../utils/userStorage'

export const NODE_CONSOLE_PREF_KEY = 'node_console'

const listeners = new Set()

function stored() {
  const value = getGlobalPreference(NODE_CONSOLE_PREF_KEY, null)
  return value !== null && typeof value === 'object' ? value : {}
}

export function isConsoleReadOnly() {
  return stored().readOnly === true
}

export function setConsoleReadOnly(readOnly) {
  saveGlobalPreference(NODE_CONSOLE_PREF_KEY, { ...stored(), readOnly: readOnly === true })
  for (const listener of listeners) listener()
}

export function subscribeConsolePrefs(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
