/**
 * Mounts the node console (spec 129): the launcher at /node, and the app named by /node/:appId.
 * Each is loaded on demand, so the console stays out of the bundle a member who never opens it
 * downloads. An unknown id goes to the launcher. Inside another page's frame it renders nothing
 * that reads or changes the node.
 */
import { lazy, Suspense } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { isFramed } from './exposure'
import { NODE_CONSOLE_PATH } from './nodeApps'

const Launcher = lazy(() => import('./NodeConsoleHome'))

const APP_SCREENS = {
  mining: lazy(() => import('./apps/MiningApp')),
  node: lazy(() => import('./apps/NodeApp')),
}

export default function NodeAppRoute() {
  const { appId } = useParams()
  const Screen = appId === undefined ? Launcher : Object.hasOwn(APP_SCREENS, appId) ? APP_SCREENS[appId] : null
  if (!Screen) return <Navigate to={NODE_CONSOLE_PATH} replace />
  // Before anything is read or offered: the page around a framed console can place its buttons
  // under a click meant for something else.
  if (isFramed()) {
    return (
      <div className="admin-panel">
        <p role="alert" data-testid="node-console-framed">
          The node console does not open inside another page. Open this address in its own tab.
        </p>
      </div>
    )
  }
  return (
    <Suspense
      fallback={
        <div className="admin-panel">
          <p role="status" className="admin-app-loading">
            Loading…
          </p>
        </div>
      }
    >
      <Screen />
    </Suspense>
  )
}
