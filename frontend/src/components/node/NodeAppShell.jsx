/**
 * The chrome every node-console app renders inside (spec 129): the header with its way back to
 * the launcher, the view rail, and `?view=` resolution. It mirrors the admin shell (spec 093)
 * and leaves out the one thing that shell exists for, the role gate: nothing in this app grants
 * the right to operate a node. The node decides, per request, and each view shows its answer.
 *
 * The URL is the only view state, so a view can be linked and reloaded. An unknown view shows
 * the dashboard: the address bar does not decide what exists.
 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import PropTypes from 'prop-types'
import PortalNav from '../ui/PortalNav'
import NavIcon from '../nav/NavIcon'
import { useIsMobile } from '../../hooks/useMediaQuery'
import { NETWORKS } from '../../config/networks'
import { readModules } from '../../lib/node/nodeReads'
import { DASHBOARD_VIEW_ID, NODE_CONSOLE_PATH } from './nodeApps'
import ActionDialogHost from './parts/ActionDialogHost'
import { ExposureNotice } from './parts/ConsoleChrome'
import { useConsoleReadOnly } from './parts/useConsolePrefs'
import { useNodeReadings } from './useNodeReadings'
import '../AdminPanel.css'
import '../admin/charts/adminCharts.css'
import './NodeConsole.css'

const SHELL_READERS = Object.freeze({ modules: readModules })

export default function NodeAppShell({ app, chainId, renderView, dashboard }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const isMobile = useIsMobile()
  const [sidebarOpen, setSidebarOpen] = useState(!isMobile)
  const readOnly = useConsoleReadOnly()
  const { readings } = useNodeReadings(chainId, SHELL_READERS, { intervalMs: 30000 })

  const requested = searchParams.get('view') ?? DASHBOARD_VIEW_ID
  const activeView = app.views.some((v) => v.id === requested) ? requested : DASHBOARD_VIEW_ID

  const selectView = useCallback(
    (id) => {
      setSearchParams((params) => {
        const next = new URLSearchParams(params)
        if (id === DASHBOARD_VIEW_ID) next.delete('view')
        else next.set('view', id)
        return next
      })
      if (isMobile) setSidebarOpen(false)
    },
    [setSearchParams, isMobile],
  )

  useEffect(() => {
    if (!sidebarOpen || !isMobile) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sidebarOpen, isMobile])

  const railItems = [
    { id: DASHBOARD_VIEW_ID, label: 'Dashboard', icon: 'grid' },
    ...app.views.map(({ id, label, icon }) => ({ id, label, icon })),
  ]
  const networkName = NETWORKS[chainId]?.name ?? `chain ${chainId}`

  return (
    <div className="admin-panel node-console">
      <header className="admin-panel-header">
        <div className="admin-panel-header-content">
          <div className="admin-panel-title-section">
            <nav aria-label="Node console breadcrumb" className="admin-app-breadcrumb">
              <button type="button" className="admin-app-back" onClick={() => navigate(NODE_CONSOLE_PATH)}>
                <NavIcon name="grid" size={16} />
                <span>Node console</span>
              </button>
            </nav>
            <h1>
              <span className="admin-app-title-icon" aria-hidden="true">
                <NavIcon name={app.icon} size={22} />
              </span>
              {app.name}
            </h1>
            <span className="admin-badge">{networkName}</span>
            {readOnly ? <span className="admin-badge node-badge-readonly">Read-only</span> : null}
          </div>
          <p className="admin-panel-subtitle">{app.blurb}</p>
        </div>
      </header>

      <ExposureNotice modules={readings.modules} />

      <div className={`portal-shell admin-portal-shell ${sidebarOpen ? '' : 'portal-collapsed'}`}>
        {isMobile && sidebarOpen && (
          <button
            type="button"
            className="portal-sidebar-backdrop"
            aria-label="Close sections menu"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <aside className="portal-sidebar admin-portal-sidebar">
          <div className="portal-sidebar-header">
            <button
              type="button"
              className="portal-sidebar-toggle"
              aria-expanded={sidebarOpen}
              aria-controls="node-app-nav"
              aria-label={sidebarOpen ? 'Collapse sections menu' : 'Expand sections menu'}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              <NavIcon name="menu" size={20} />
            </button>
            {sidebarOpen && <span className="portal-sidebar-title">Sections</span>}
          </div>
          <PortalNav
            id="node-app-nav"
            items={railItems}
            activeId={activeView}
            onSelect={selectView}
            ariaLabel={`${app.name} sections`}
            collapsed={!sidebarOpen}
          />
        </aside>
        <div className="portal-main">
          <main className="admin-panel-content">
            {/* Above the polled views, so a redraw cannot change or close an open dialog. */}
            <ActionDialogHost>
              <div className="admin-tab-content" role="tabpanel">
                {activeView === DASHBOARD_VIEW_ID ? dashboard : renderView(activeView)}
              </div>
            </ActionDialogHost>
          </main>
        </div>
      </div>
    </div>
  )
}

NodeAppShell.propTypes = {
  app: PropTypes.object.isRequired,
  chainId: PropTypes.number.isRequired,
  renderView: PropTypes.func.isRequired,
  dashboard: PropTypes.node.isRequired,
}
