/**
 * Node (spec 129): the fukuii TUI's Overview, Chain, Peers, Mempool, Logs and System views and
 * its peer and logging actions, over the serving node's JSON-RPC.
 */
import PropTypes from 'prop-types'
import { getCurrentChainId } from '../../../config/networks'
import { CONSOLE_NAMESPACES } from '../../../lib/node/methods'
import {
  readAdminNodeInfo,
  readBlockedIps,
  readBuildInfo,
  readChainActivityText,
  readClientVersion,
  readDatadir,
  readEmission,
  readForkSchedule,
  readGasPrice,
  readHead,
  readHealth,
  readListening,
  readModules,
  readNodeInfoText,
  readNodeStatus,
  readPeerCount,
  readPeerLimits,
  readPeerSummaryText,
  readPeers,
  readRecentBlocks,
  readRecentLogs,
  readSyncStatus,
  readSyncing,
  readTxpoolContent,
  readTxpoolStatistics,
  readTxpoolStatus,
} from '../../../lib/node/nodeReads'
import { formatCount, formatDuration, shortHex } from '../../../lib/node/quantity'
import { isRead } from '../../../lib/node/reading'
import NodeAppShell from '../NodeAppShell'
import { nodeAppById } from '../nodeApps'
import ActionButton from '../parts/ActionButton'
import { ActionLogCard, ReadOnlySwitch } from '../parts/ConsoleChrome'
import { NodeCard, NodeFacts, NodeStat, NodeTable, NodeText } from '../parts/ReadingParts'
import { useNodeReadings } from '../useNodeReadings'

const APP = nodeAppById('node')
const viewProps = { chainId: PropTypes.number.isRequired }

const GWEI = 1_000_000_000n
const gwei = (wei) => (typeof wei === 'bigint' ? `${(wei / GWEI).toString()}.${((wei % GWEI) / 10_000_000n).toString().padStart(2, '0')} gwei` : null)
const blockAge = (timestamp) => formatDuration(Math.max(0, Math.floor(Date.now() / 1000) - timestamp))
const verdictWord = (status) => (status.verdict === 'ok' ? 'Healthy' : 'Needs attention')
const syncWord = (sync) => (sync.syncing ? 'Syncing' : 'Not syncing')

const OVERVIEW_READERS = Object.freeze({
  status: readNodeStatus,
  head: readHead,
  peers: readPeerCount,
  syncing: readSyncing,
  health: readHealth,
  version: readClientVersion,
  listening: readListening,
})

function OverviewTiles({ readings }) {
  return (
    <div className="admin-stat-tiles">
      <NodeStat
        label="Node's own verdict"
        reading={readings.status}
        format={verdictWord}
        tone={isRead(readings.status) && readings.status.value.verdict !== 'ok' ? 'alert' : 'accent'}
      />
      <NodeStat label="Head block" reading={readings.head} format={(head) => formatCount(head.number)} />
      <NodeStat label="Head age" reading={readings.head} format={(head) => blockAge(head.timestamp)} />
      <NodeStat label="Peers" reading={readings.peers} format={formatCount} />
      <NodeStat label="Sync" reading={readings.syncing} format={syncWord} />
      <NodeStat label="Accepting peers" reading={readings.listening} format={(on) => (on ? 'Yes' : 'No')} />
    </div>
  )
}

OverviewTiles.propTypes = { readings: PropTypes.object.isRequired }

function NodeDashboard({ chainId }) {
  const { readings } = useNodeReadings(chainId, OVERVIEW_READERS)
  return (
    <div className="node-stack">
      <OverviewTiles readings={readings} />
      <div className="overview-grid">
        <NodeCard title="What the node says about itself" reading={readings.status} wide>
          {(status) => (
            <>
              {status.problems.length ? (
                <ul className="node-problems">
                  {status.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              ) : (
                <p className="node-note node-note--empty">The node names no problem.</p>
              )}
              {status.notes.length ? (
                <ul className="node-notes">
                  {status.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </NodeCard>

        <NodeCard
          title="Health checks"
          reading={readings.health}
          info="The checks behind the node's /healthcheck address. A failing check is the node's answer, not a failure to read it."
        >
          {(health) => (
            <NodeTable
              caption="The node's health checks"
              empty="The node lists no check."
              rows={health.checks}
              rowKey={(row) => row.name}
              columns={[
                { key: 'name', label: 'Check', mono: true, render: (row) => row.name },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => <span className={`node-check node-check--${row.status === 'OK' ? 'ok' : 'failing'}`}>{row.status}</span>,
                },
                { key: 'info', label: 'Detail', render: (row) => row.info },
              ]}
            />
          )}
        </NodeCard>

        <NodeCard title="Version" reading={readings.version}>
          {(version) => <p className="node-mono node-wrap">{version}</p>}
        </NodeCard>
      </div>
    </div>
  )
}

NodeDashboard.propTypes = viewProps

const CHAIN_READERS = Object.freeze({
  sync: readSyncStatus,
  syncing: readSyncing,
  blocks: readRecentBlocks,
  activity: readChainActivityText,
  forks: readForkSchedule,
  emission: readEmission,
  gasPrice: readGasPrice,
})

function ChainView({ chainId }) {
  const { readings } = useNodeReadings(chainId, CHAIN_READERS, { intervalMs: 10000 })
  return (
    <div className="node-stack">
      <div className="admin-stat-tiles">
        <NodeStat label="Sync state" reading={readings.sync} format={(s) => s.state} tone="accent" />
        <NodeStat label="Current block" reading={readings.sync} format={(s) => formatCount(s.currentBlock)} />
        <NodeStat label="Target block" reading={readings.sync} format={(s) => formatCount(s.targetBlock)} />
        <NodeStat label="Blocks remaining" reading={readings.sync} format={(s) => formatCount(s.remainingBlocks)} />
        <NodeStat label="Blocks per minute" reading={readings.sync} format={(s) => s.blocksPerMinute} />
        <NodeStat label="Gas price" reading={readings.gasPrice} format={gwei} />
      </div>
      <div className="overview-grid">
        <NodeCard title="Recent blocks" reading={readings.blocks} wide>
          {(blocks) => (
            <>
            {blocks.missing ? (
              <p className="node-note" role="status" data-testid="node-blocks-missing">
                {blocks.missing === 1 ? '1 earlier block' : `${blocks.missing} earlier blocks`} could not be read, so
                this list is short.
              </p>
            ) : null}
            <NodeTable
              caption="The head block and the blocks before it"
              empty="The node returned no block."
              rows={blocks}
              rowKey={(row) => row.hash}
              columns={[
                { key: 'number', label: 'Block', render: (row) => formatCount(row.number) },
                { key: 'hash', label: 'Hash', mono: true, render: (row) => <span title={row.hash}>{shortHex(row.hash)}</span> },
                { key: 'age', label: 'Age', render: (row) => blockAge(row.timestamp) },
                { key: 'miner', label: 'Miner', mono: true, render: (row) => (row.miner ? <span title={row.miner}>{shortHex(row.miner)}</span> : null) },
                { key: 'txs', label: 'Transactions', render: (row) => formatCount(row.transactions) },
                { key: 'uncles', label: 'Uncles', render: (row) => formatCount(row.uncles) },
                { key: 'gas', label: 'Gas used', render: (row) => formatCount(row.gasUsed) },
              ]}
            />
            </>
          )}
        </NodeCard>
        <NodeCard title="Sync" reading={readings.sync}>
          {(sync) => (
            <>
              <NodeFacts facts={[['State', sync.state], ['Progress', sync.progress], ['Reason', sync.reason]]} />
              {sync.notes.length ? (
                <ul className="node-notes">
                  {sync.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </NodeCard>
        <NodeCard title="Chain activity" reading={readings.activity}>
          {(text) => <NodeText text={text} label="Chain activity, as the node reports it" />}
        </NodeCard>
        <NodeCard title="Fork schedule" reading={readings.forks} wide>
          {(text) => <NodeText text={text} label="Fork schedule, as the node reports it" />}
        </NodeCard>
        <NodeCard title="Emission" reading={readings.emission} wide>
          {(text) => <NodeText text={text} label="Emission, as the node reports it" />}
        </NodeCard>
      </div>
    </div>
  )
}

ChainView.propTypes = viewProps

const PEER_READERS = Object.freeze({
  peers: readPeers,
  limits: readPeerLimits,
  blocked: readBlockedIps,
  info: readAdminNodeInfo,
  summary: readPeerSummaryText,
})

function PeersView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, PEER_READERS)
  return (
    <div className="node-stack">
      <div className="admin-stat-tiles">
        <NodeStat label="Connected" reading={readings.limits} format={(l) => formatCount(l.connected)} tone="accent" />
        <NodeStat label="Being dialled" reading={readings.limits} format={(l) => formatCount(l.pending)} />
        <NodeStat label="Outgoing limit, as configured" reading={readings.limits} format={(l) => formatCount(l.maxOutgoing)} />
        <NodeStat label="Incoming limit, as configured" reading={readings.limits} format={(l) => formatCount(l.maxIncoming)} />
      </div>
      <div className="overview-grid">
        <NodeCard
          title="Connections"
          reading={readings.peers}
          wide
          info="Every connection the node holds or is opening, with the node's own word for where each stands."
          actions={
            <>
              <ActionButton chainId={chainId} actionId="peer.add" onSettled={refresh} />
              <ActionButton chainId={chainId} actionId="peer.remove" onSettled={refresh} />
              <ActionButton chainId={chainId} actionId="peer.limit" onSettled={refresh} />
            </>
          }
        >
          {(peers) => (
            <NodeTable
              caption="Peer connections"
              empty="The node holds no connection and is opening none."
              rows={peers}
              rowKey={(row) => row.id}
              columns={[
                { key: 'address', label: 'Address', mono: true, render: (row) => row.address },
                { key: 'status', label: 'Status', render: (row) => row.status },
                { key: 'direction', label: 'Direction', render: (row) => (row.inbound === null ? null : row.inbound ? 'Dialled in' : 'Dialled out') },
                { key: 'nodeId', label: 'Node id', mono: true, render: (row) => (row.nodeId ? <span title={row.nodeId}>{shortHex(row.nodeId)}</span> : null) },
                {
                  key: 'act',
                  label: 'Action',
                  render: (row) => (
                    <ActionButton
                      chainId={chainId}
                      actionId="peer.disconnect"
                      small
                      values={{ id: row.id }}
                      lockedFields={['id']}
                      onSettled={refresh}
                    />
                  ),
                },
              ]}
            />
          )}
        </NodeCard>

        <NodeCard
          title="Trusted peers"
          info="A trusted peer is exempt from pruning. The node serves no list of the peers it trusts, so this console cannot show one; it can only add and remove."
          actions={
            <>
              <ActionButton chainId={chainId} actionId="peer.trust" onSettled={refresh} />
              <ActionButton chainId={chainId} actionId="peer.untrust" onSettled={refresh} />
            </>
          }
        />

        <NodeCard
          title="Blocked addresses"
          reading={readings.blocked}
          info="IP addresses the node refuses in both directions, until it restarts."
          actions={<ActionButton chainId={chainId} actionId="ip.block" onSettled={refresh} />}
        >
          {(ips) => (
            <NodeTable
              caption="Blocked IP addresses"
              empty="No address is blocked."
              rows={ips.map((ip) => ({ ip }))}
              rowKey={(row) => row.ip}
              columns={[
                { key: 'ip', label: 'Address', mono: true, render: (row) => row.ip },
                {
                  key: 'act',
                  label: 'Action',
                  render: (row) => (
                    <ActionButton chainId={chainId} actionId="ip.unblock" small values={{ ip: row.ip }} lockedFields={['ip']} onSettled={refresh} />
                  ),
                },
              ]}
            />
          )}
        </NodeCard>

        <NodeCard title="This node" reading={readings.info}>
          {(info) => (
            <NodeFacts
              facts={[
                ['Enode', info.enode, true],
                ['Node id', info.id ? <span title={info.id}>{shortHex(info.id, 10, 8)}</span> : null, true],
                ['Listening on', info.listenAddr, true],
                ['Advertised address', info.ip, true],
                ['Network id', formatCount(info.networkId)],
                ['Active fork', info.activeFork],
              ]}
            />
          )}
        </NodeCard>

        <NodeCard title="The node's peer summary" reading={readings.summary} wide>
          {(text) => <NodeText text={text} label="Peer summary, as the node reports it" />}
        </NodeCard>
      </div>
    </div>
  )
}

PeersView.propTypes = viewProps

const MEMPOOL_READERS = Object.freeze({
  status: readTxpoolStatus,
  statistics: readTxpoolStatistics,
  content: readTxpoolContent,
})

function MempoolView({ chainId }) {
  const { readings } = useNodeReadings(chainId, MEMPOOL_READERS)
  return (
    <div className="node-stack">
      <div className="admin-stat-tiles">
        <NodeStat label="Pending" reading={readings.status} format={(s) => formatCount(s.pending)} tone="accent" />
        <NodeStat label="Queued" reading={readings.status} format={(s) => formatCount(s.queued)} />
        <NodeStat label="Sent from this node" reading={readings.statistics} format={(s) => formatCount(s.localCount)} />
        <NodeStat label="From peers" reading={readings.statistics} format={(s) => formatCount(s.remoteCount)} />
        <NodeStat label="Pool size limit" reading={readings.statistics} format={(s) => formatCount(s.maxSize)} />
      </div>
      <NodeCard title="Transactions in the pool" reading={readings.content} wide>
        {(content) => (
          <>
            {content.total > content.shown ? (
              <p className="node-note node-note--partial" role="status">
                Showing {formatCount(content.shown)} of {formatCount(content.total)} transactions.
              </p>
            ) : null}
            <NodeTable
              caption="Transactions in the node's pool"
              empty="The pool holds no transaction."
              rows={content.rows}
              rowKey={(row, index) => row.hash ?? `${row.sender}-${row.nonce}-${index}`}
              columns={[
                { key: 'lane', label: 'State', render: (row) => (row.lane === 'pending' ? 'Pending' : 'Queued') },
                { key: 'sender', label: 'From', mono: true, render: (row) => <span title={row.sender}>{shortHex(row.sender)}</span> },
                { key: 'nonce', label: 'Nonce', render: (row) => formatCount(row.nonce) },
                { key: 'to', label: 'To', mono: true, render: (row) => (row.to ? <span title={row.to}>{shortHex(row.to)}</span> : 'Contract creation') },
                { key: 'gasPrice', label: 'Gas price', render: (row) => gwei(row.gasPrice) },
                { key: 'hash', label: 'Hash', mono: true, render: (row) => (row.hash ? <span title={row.hash}>{shortHex(row.hash)}</span> : null) },
              ]}
            />
          </>
        )}
      </NodeCard>
    </div>
  )
}

MempoolView.propTypes = viewProps

const LOG_READERS = Object.freeze({ logs: readRecentLogs })

function LogsView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, LOG_READERS)
  return (
    <NodeCard
      title="Recent log lines"
      reading={readings.logs}
      wide
      info="The warnings and errors the node keeps for its own summaries. The full log, and lines below a warning, are on the node: its terminal dashboard and its log file show them."
      actions={<ActionButton chainId={chainId} actionId="log.level" onSettled={refresh} />}
    >
      {(text) => <NodeText text={text} label="Recent log lines, as the node wrote them" />}
    </NodeCard>
  )
}

LogsView.propTypes = viewProps

const SYSTEM_READERS = Object.freeze({
  modules: readModules,
  info: readNodeInfoText,
  build: readBuildInfo,
  datadir: readDatadir,
})

function SystemView({ chainId }) {
  const { readings } = useNodeReadings(chainId, SYSTEM_READERS, { intervalMs: 15000 })
  return (
    <div className="overview-grid">
      <NodeCard
        title="What this listener serves"
        reading={readings.modules}
        info="The node asks for no sign-in on these methods. What protects them is this list and where the listener is bound; both are the node's configuration, and this console cannot change either."
      >
        {(modules) => (
          <NodeTable
            caption="Namespaces on the node's listener"
            empty="The node lists no namespace."
            rows={[...new Set([...CONSOLE_NAMESPACES, ...modules])].map((name) => ({ name, on: modules.includes(name) }))}
            rowKey={(row) => row.name}
            columns={[
              { key: 'name', label: 'Namespace', mono: true, render: (row) => row.name },
              { key: 'on', label: 'Served', render: (row) => (row.on ? 'Yes' : 'No') },
              { key: 'used', label: 'Used by this console', render: (row) => (CONSOLE_NAMESPACES.includes(row.name) ? 'Yes' : 'No') },
            ]}
          />
        )}
      </NodeCard>

      <NodeCard title="Build" reading={readings.build}>
        {(build) => (
          <NodeFacts
            facts={[
              ['Client', build.name],
              ['Version', build.version, true],
              ['Commit', build.commit, true],
              ['Scala', build.scalaVersion],
            ]}
          />
        )}
      </NodeCard>

      <NodeCard title="Data directory" reading={readings.datadir}>
        {(path) => <p className="node-mono node-wrap">{path}</p>}
      </NodeCard>

      <NodeCard title="This device">
        <ReadOnlySwitch />
      </NodeCard>

      <NodeCard title="Process, memory and disk" reading={readings.info} wide>
        {(text) => <NodeText text={text} label="Node information, as the node reports it" />}
      </NodeCard>

      <ActionLogCard />
    </div>
  )
}

SystemView.propTypes = viewProps

const VIEWS = Object.freeze({
  chain: ChainView,
  peers: PeersView,
  mempool: MempoolView,
  logs: LogsView,
  system: SystemView,
})

export default function NodeApp() {
  const chainId = getCurrentChainId()
  return (
    <NodeAppShell
      app={APP}
      chainId={chainId}
      dashboard={<NodeDashboard chainId={chainId} />}
      renderView={(id) => {
        const View = VIEWS[id]
        return <View chainId={chainId} />
      }}
    />
  )
}
