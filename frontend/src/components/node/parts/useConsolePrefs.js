import { useSyncExternalStore } from 'react'
import { actionLog, subscribeActionLog } from '../../../lib/node/actionLog'
import { isConsoleReadOnly, subscribeConsolePrefs } from '../../../lib/node/consolePrefs'

/** Whether this device's console sends nothing that changes the node. */
export function useConsoleReadOnly() {
  return useSyncExternalStore(subscribeConsolePrefs, isConsoleReadOnly, () => false)
}

/** What this page has asked the node to change since it loaded, newest first. */
export function useActionLog() {
  return useSyncExternalStore(subscribeActionLog, actionLog, actionLog)
}
