/**
 * Ask the serving node a set of questions, and ask again while the page is in view (spec 129).
 *
 * `readers` is `{ key: (chainId) => Promise<reading> }`, defined once at module level: a new
 * object on every render would start a new round of requests on every render. The
 * result holds one reading per key, or `null` for a key not yet answered. A refresh replaces the
 * readings together; between refreshes the last ones stay on screen with their time.
 *
 * Rounds never overlap. A refresh asked for while a round is in flight is not dropped: it runs
 * as soon as that round ends. The round in flight may have been asked before a change took
 * effect, so its answers cannot stand for "after"; a view refreshed on an action's outcome must
 * show what the node says after it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { UNREADABLE_REASON, unreadable } from '../../lib/node/reading'

export const NODE_POLL_MS = 5000

export function useNodeReadings(chainId, readers, { intervalMs = NODE_POLL_MS } = {}) {
  const [readings, setReadings] = useState({})
  const [refreshing, setRefreshing] = useState(false)
  const inflight = useRef(false)
  const again = useRef(false)
  const alive = useRef(true)

  const refresh = useCallback(async () => {
    if (inflight.current) {
      again.current = true
      return
    }
    inflight.current = true
    setRefreshing(true)
    const entries = Object.entries(readers)
    do {
      again.current = false
      const answers = await Promise.all(
        entries.map(([, ask]) =>
          Promise.resolve()
            .then(() => ask(chainId))
            .catch(() => unreadable(UNREADABLE_REASON.SHAPE)),
        ),
      )
      if (!alive.current) break
      setReadings(Object.fromEntries(entries.map(([key], index) => [key, answers[index]])))
    } while (again.current)
    inflight.current = false
    if (alive.current) setRefreshing(false)
  }, [chainId, readers])

  useEffect(() => {
    alive.current = true
    refresh()
    const whenVisible = () => {
      if (document.visibilityState !== 'hidden') refresh()
    }
    const timer = intervalMs ? setInterval(whenVisible, intervalMs) : null
    document.addEventListener('visibilitychange', whenVisible)
    return () => {
      alive.current = false
      if (timer) clearInterval(timer)
      document.removeEventListener('visibilitychange', whenVisible)
    }
  }, [refresh, intervalMs])

  return { readings, refresh, refreshing }
}
