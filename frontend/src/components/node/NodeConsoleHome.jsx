/**
 * The node console's launcher (spec 129): what the serving node says about itself in one
 * glance, and a tile per app. Usable with no wallet connected: operating a node is not a wallet
 * action.
 */
import { Link } from 'react-router-dom'
import NavIcon from '../nav/NavIcon'
import { NETWORKS, getCurrentChainId } from '../../config/networks'
import { readHashrate, readMinerOn, readPoolStatus } from '../../lib/node/miningReads'
import { readClientVersion, readHead, readModules, readNodeStatus, readPeerCount } from '../../lib/node/nodeReads'
import { CONSOLE_NAMESPACES } from '../../lib/node/methods'
import { formatCount, formatHashrate } from '../../lib/node/quantity'
import { isRead } from '../../lib/node/reading'
import { NODE_APPS, nodeAppPath } from './nodeApps'
import { ActionLogCard, ExposureNotice, ReadOnlySwitch } from './parts/ConsoleChrome'
import { NodeCard, NodeStat, ReadingNote } from './parts/ReadingParts'
import { useNodeReadings } from './useNodeReadings'
import '../AdminPanel.css'
import '../admin/charts/adminCharts.css'
import './NodeConsole.css'

const READERS = Object.freeze({
  modules: readModules,
  version: readClientVersion,
  status: readNodeStatus,
  head: readHead,
  peers: readPeerCount,
  minerOn: readMinerOn,
  hashrate: readHashrate,
  pool: readPoolStatus,
})

const verdictWord = (status) => (status.verdict === 'ok' ? 'Healthy' : 'Needs attention')

export default function NodeConsoleHome() {
  const chainId = getCurrentChainId()
  const { readings } = useNodeReadings(chainId, READERS)
  const networkName = NETWORKS[chainId]?.name ?? `chain ${chainId}`
  const served = isRead(readings.modules) ? readings.modules.value : null

  return (
    <div className="admin-panel node-console">
      <header className="admin-panel-header">
        <div className="admin-panel-header-content">
          <div className="admin-panel-title-section">
            <h1>
              <span className="admin-app-title-icon" aria-hidden="true">
                <NavIcon name="broadcast" size={22} />
              </span>
              Node console
            </h1>
            <span className="admin-badge">{networkName}</span>
          </div>
          <p className="admin-panel-subtitle">
            The node that serves this app, operated from the browser. Everything here is asked of that node and of
            nothing else.
          </p>
        </div>
      </header>

      <ExposureNotice modules={readings.modules} />

      <div className="admin-panel-content node-home">
        <div className="admin-stat-tiles">
          <NodeStat
            label="Node's own verdict"
            reading={readings.status}
            format={verdictWord}
            tone={isRead(readings.status) && readings.status.value.verdict !== 'ok' ? 'alert' : 'accent'}
          />
          <NodeStat label="Head block" reading={readings.head} format={(head) => formatCount(head.number)} />
          <NodeStat label="Peers" reading={readings.peers} format={formatCount} />
          <NodeStat label="The node says" reading={readings.minerOn} format={(on) => (on ? 'Mining' : 'Not mining')} />
          <NodeStat label="Hashrate" reading={readings.hashrate} format={formatHashrate} />
          <NodeStat
            label="Stratum sessions"
            reading={readings.pool}
            format={(pool) => (pool.enabled ? formatCount(pool.sessions) : 'Disabled')}
          />
        </div>

        {isRead(readings.status) && readings.status.value.problems.length > 0 ? (
          <div className="node-banner node-banner--attention" role="status">
            <p className="node-banner-title">The node names {readings.status.value.problems.length === 1 ? 'a problem' : 'problems'}</p>
            <ul>
              {readings.status.value.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <ul className="node-app-tiles">
          {NODE_APPS.map((app) => (
            <li key={app.id}>
              <Link className="node-app-tile" to={nodeAppPath(app.id)}>
                <span className="node-app-tile-icon" aria-hidden="true">
                  <NavIcon name={app.icon} size={28} />
                </span>
                <span className="node-app-tile-name">{app.name}</span>
                <span className="node-app-tile-blurb">{app.blurb}</span>
                <span className="node-app-tile-views">{app.views.map((v) => v.label).join(' · ')}</span>
              </Link>
            </li>
          ))}
        </ul>

        <div className="overview-grid">
          <NodeCard title="What this node serves" reading={readings.modules}>
            {(modules) => (
              <>
                <ul className="node-chips" aria-label="Namespaces the console uses">
                  {CONSOLE_NAMESPACES.map((namespace) => {
                    const on = modules.includes(namespace)
                    return (
                      <li key={namespace} className={`node-chip node-chip--${on ? 'on' : 'off'}`}>
                        <span className="node-mono">{namespace}</span>
                        <span>{on ? 'served' : 'not served'}</span>
                      </li>
                    )
                  })}
                </ul>
                <p className="card-info node-card-foot">
                  A view whose methods are not served says so in place. Which namespaces the listener serves is the
                  node&apos;s configuration (<span className="node-mono">fukuii.network.rpc.http.apis</span>); this
                  console cannot change it.
                </p>
              </>
            )}
          </NodeCard>

          <NodeCard title="Node">
            <div className="node-stack">
              <ReadingNote reading={readings.version} />
              {isRead(readings.version) ? <p className="node-mono node-wrap">{readings.version.value}</p> : null}
              {served && !served.includes('mcp') ? (
                <p className="node-note node-note--not-served">
                  The node&apos;s own summaries (<span className="node-mono">mcp</span>) are not served, so the
                  verdict, the sync detail, the DAG and the log are not shown anywhere in this console.
                </p>
              ) : null}
              <ReadOnlySwitch />
            </div>
          </NodeCard>

          <ActionLogCard />
        </div>
      </div>
    </div>
  )
}
