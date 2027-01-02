/**
 * What this page asked the node to change, since it was loaded (spec 129).
 *
 * The TUI writes an audit trail to the node's log (`fukuii.tui.ops`). A request sent from a
 * browser is not in that trail: the node logs an RPC call like any other. So the console keeps
 * its own list, in memory, for the session, and says that this is all it is. Nothing is stored,
 * and it is not evidence of what the node did, only of what was sent and what came back.
 */
export const ACTION_LOG_LIMIT = 50

let entries = []
const listeners = new Set()

export function recordAction(entry) {
  entries = [Object.freeze({ ...entry }), ...entries].slice(0, ACTION_LOG_LIMIT)
  for (const listener of listeners) listener()
}

/** Newest first. The same array until the next record, so it can be a store snapshot. */
export function actionLog() {
  return entries
}

export function subscribeActionLog(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function __resetActionLogForTests() {
  entries = []
  listeners.clear()
}
