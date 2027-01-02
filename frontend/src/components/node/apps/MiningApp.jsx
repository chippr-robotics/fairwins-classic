/**
 * Mining (spec 129): the fukuii TUI's Mining view and its mining actions, over the serving
 * node's JSON-RPC. The node's own miner, the stratum service, its workers, the blocks they
 * found, its bans, and the operator's managed miners.
 */
import PropTypes from 'prop-types'
import { getCurrentChainId } from '../../../config/networks'
import {
  readCoinbase,
  readFoundBlocks,
  readHashrate,
  readManagedMiners,
  readMinerOn,
  readMinerStatus,
  readMiningSummary,
  readPoolBans,
  readPoolStatus,
  readPoolWorkers,
} from '../../../lib/node/miningReads'
import { formatBytes, formatCount, formatHashrate, shortHex } from '../../../lib/node/quantity'
import { isRead } from '../../../lib/node/reading'
import NodeAppShell from '../NodeAppShell'
import { nodeAppById } from '../nodeApps'
import ActionButton from '../parts/ActionButton'
import { NodeCard, NodeFacts, NodeStat, NodeTable, NodeText } from '../parts/ReadingParts'
import { useNodeReadings } from '../useNodeReadings'

const APP = nodeAppById('mining')

const when = (value) => {
  if (value === null || value === undefined) return null
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString()
}

const ratio = (part, whole) => (part === null || whole === null ? null : `${formatCount(part)} of ${formatCount(whole)}`)

const viewProps = { chainId: PropTypes.number.isRequired }

// `eth_mining` is one answer for two things (fukuii EthMiningService#getMining).
const MINING_ANSWER_NOTE =
  'The node answers "mining" while its built-in miner runs, and also while an external miner has asked it for work ' +
  'recently (30 seconds unless configured otherwise). So this can stay on for that long after the built-in miner ' +
  'is stopped. Stopping it does not disconnect stratum miners.'

const MINER_READERS = Object.freeze({
  minerOn: readMinerOn,
  hashrate: readHashrate,
  coinbase: readCoinbase,
  status: readMinerStatus,
  summary: readMiningSummary,
})

function MinerTiles({ readings }) {
  return (
    <div className="admin-stat-tiles">
      <NodeStat
        label="The node says"
        reading={readings.minerOn}
        format={(on) => (on ? 'Mining' : 'Not mining')}
        tone="accent"
      />
      <NodeStat label="Hashrate reported" reading={readings.hashrate} format={formatHashrate} />
      <NodeStat
        label="External miner active"
        reading={readings.status}
        format={(status) => (status.externalMinerActive ? 'Yes' : 'No')}
      />
      <NodeStat
        label="Recent blocks to coinbase"
        reading={readings.summary}
        format={(s) => (s.recentBlocks ? ratio(s.recentBlocks.toCoinbase, s.recentBlocks.of) : null)}
      />
    </div>
  )
}

MinerTiles.propTypes = { readings: PropTypes.object.isRequired }

function epochFacts(epoch, title) {
  if (!epoch) return [[title, null]]
  return [
    [title, formatCount(epoch.epoch)],
    [`${title}: DAG size`, formatBytes(epoch.dagBytes)],
    [`${title}: DAG`, epoch.dag],
    ...(epoch.startsAtBlock !== null
      ? [[`${title}: starts at block`, `${formatCount(epoch.startsAtBlock)} (in ${formatCount(epoch.inBlocks) ?? '—'} blocks)`]]
      : []),
  ]
}

function MinerView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, MINER_READERS)
  const by = isRead(readings.summary) && readings.summary.value.by.length ? readings.summary.value.by.join(', ') : null
  return (
    <div className="node-stack">
      <MinerTiles readings={readings} />
      <div className="overview-grid">
        <NodeCard
          title="Node's own miner"
          reading={readings.minerOn}
          info={MINING_ANSWER_NOTE}
          actions={
            // Both, always, as the TUI has both commands: the node's one answer cannot tell its
            // own miner from an external one, so neither control is hidden on it.
            <>
              <ActionButton chainId={chainId} actionId="miner.start" onSettled={refresh} />
              <ActionButton chainId={chainId} actionId="miner.stop" onSettled={refresh} />
            </>
          }
        >
          {(on) => (
            <p className="node-state">
              {on ? 'Mining' : 'Not mining'}
              {on && by ? <span className="node-state__by"> — by {by}</span> : null}
            </p>
          )}
        </NodeCard>

        <NodeCard
          title="Coinbase"
          reading={readings.coinbase}
          info="The address blocks mined from now on pay. A change made here lasts until the node restarts."
          actions={<ActionButton chainId={chainId} actionId="miner.coinbase" onSettled={refresh} />}
        >
          {(address) => <p className="node-mono node-wrap">{address}</p>}
        </NodeCard>

        <NodeCard title="Who is mining" reading={readings.summary} wide>
          {(summary) => (
            <>
              <NodeFacts
                facts={[
                  ['Mining', summary.mining ? 'Yes' : 'No'],
                  ['By', summary.by.length ? summary.by.join(', ') : null],
                  ['External miners reporting', formatCount(summary.reportingMiners)],
                  ['Stratum workers', formatCount(summary.stratumWorkers)],
                  ['Stratum hashrate', summary.stratumHashRate],
                  ['Solutions found since start', formatCount(summary.solutionsFound)],
                  ['Stale solutions', formatCount(summary.staleSolutions)],
                  ...epochFacts(summary.currentEpoch, 'Current epoch'),
                  ...epochFacts(summary.nextEpoch, 'Next epoch'),
                ]}
              />
              {summary.notes.length ? (
                <ul className="node-notes">
                  {summary.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </NodeCard>
      </div>
    </div>
  )
}

MinerView.propTypes = viewProps

const STRATUM_READERS = Object.freeze({ pool: readPoolStatus })

function StratumTiles({ pool }) {
  return (
    <div className="admin-stat-tiles">
      <NodeStat
        label="Stratum service"
        reading={pool}
        format={(p) => (!p.enabled ? 'Disabled' : p.draining ? 'Draining' : 'Accepting')}
        tone="accent"
      />
      <NodeStat label="Sessions open" reading={pool} format={(p) => formatCount(p.sessions)} />
      <NodeStat label="Workers" reading={pool} format={(p) => formatCount(p.workers)} />
      <NodeStat label="Shares per minute" reading={pool} format={(p) => (p.sharesPerMin === null ? null : String(p.sharesPerMin))} />
    </div>
  )
}

StratumTiles.propTypes = { pool: PropTypes.object }

function StratumView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, STRATUM_READERS)
  const pool = isRead(readings.pool) ? readings.pool.value : null
  return (
    <div className="node-stack">
      <StratumTiles pool={readings.pool} />
      <div className="overview-grid">
        <NodeCard
          title="Service"
          reading={readings.pool}
          actions={
            pool?.enabled ? (
              <>
                {pool.draining ? (
                  <ActionButton chainId={chainId} actionId="stratum.resume" onSettled={refresh} />
                ) : (
                  <ActionButton chainId={chainId} actionId="stratum.drain" onSettled={refresh} />
                )}
                <ActionButton chainId={chainId} actionId="stratum.kick" onSettled={refresh} />
              </>
            ) : null
          }
        >
          {(p) => (
            <NodeFacts
              facts={[
                ['State', !p.enabled ? 'Disabled in the node’s configuration' : p.draining ? 'Draining: refusing new connections' : 'Accepting connections'],
                ['Solo coinbases in use', p.soloCoinbases ? ratio(p.soloCoinbases.used, p.soloCoinbases.max) : null],
                ['Event outbox', p.outbox ? `${p.outbox.state ?? '—'}${p.outbox.healthy === false ? ', unhealthy' : ''}` : null],
                ['Events dropped', p.outbox ? formatCount(p.outbox.dropped) : null],
              ]}
            />
          )}
        </NodeCard>

        <NodeCard title="Current job" reading={readings.pool}>
          {(p) =>
            p.currentJob ? (
              <NodeFacts
                facts={[
                  ['Job', p.currentJob.jobId, true],
                  ['Height', formatCount(p.currentJob.height)],
                  ['Clean', p.currentJob.clean === null ? null : p.currentJob.clean ? 'Yes' : 'No'],
                  ['Issued', when(p.currentJob.issuedAt)],
                ]}
              />
            ) : (
              <p className="node-note node-note--empty">The node has issued no job yet.</p>
            )
          }
        </NodeCard>

        <NodeCard title="Listeners" reading={readings.pool} wide>
          {(p) => (
            <NodeTable
              caption="Stratum listeners"
              empty="The stratum service has no listener."
              rows={p.listeners}
              rowKey={(row) => row.addr}
              columns={[
                { key: 'addr', label: 'Address', mono: true, render: (row) => row.addr },
                { key: 'tls', label: 'TLS', render: (row) => (row.tls ? 'Yes' : 'No') },
                { key: 'dialects', label: 'Dialects', render: (row) => (row.dialects.length ? row.dialects.join(', ') : null) },
              ]}
            />
          )}
        </NodeCard>
      </div>
    </div>
  )
}

StratumView.propTypes = viewProps

const WORKER_READERS = Object.freeze({ workers: readPoolWorkers })

function WorkersView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, WORKER_READERS)
  return (
    <NodeCard title="Workers" reading={readings.workers} wide info="Each login and worker name the stratum service has seen shares from.">
      {(workers) => (
        <NodeTable
          caption="Stratum workers"
          empty="No worker has submitted a share."
          rows={workers}
          rowKey={(row) => `${row.login}.${row.worker ?? ''}`}
          columns={[
            { key: 'login', label: 'Login', mono: true, render: (row) => <span title={row.login}>{shortHex(row.login)}</span> },
            { key: 'worker', label: 'Worker', render: (row) => row.worker },
            { key: 'sessions', label: 'Sessions', render: (row) => formatCount(row.sessions) },
            { key: 'accepted', label: 'Accepted', render: (row) => formatCount(row.accepted) },
            { key: 'stale', label: 'Stale', render: (row) => formatCount(row.stale) },
            { key: 'invalid', label: 'Invalid', render: (row) => formatCount(row.invalid) },
            { key: 'hashrate', label: 'Hashrate (estimate)', render: (row) => formatHashrate(row.hashrate) },
            { key: 'last', label: 'Last share', render: (row) => when(row.lastShareAt) },
            {
              key: 'act',
              label: 'Action',
              render: (row) => (
                <ActionButton
                  chainId={chainId}
                  actionId="stratum.ban"
                  label="Ban login"
                  small
                  values={{ kind: 'login', subject: row.login }}
                  onSettled={refresh}
                />
              ),
            },
          ]}
        />
      )}
    </NodeCard>
  )
}

WorkersView.propTypes = viewProps

const BLOCK_READERS = Object.freeze({ blocks: readFoundBlocks })

const BLOCK_STATUS_WORDS = Object.freeze({
  pending: 'Pending',
  canonical: 'On the chain',
  uncle: 'Uncle',
  orphaned: 'Orphaned',
})

function BlocksView({ chainId }) {
  const { readings } = useNodeReadings(chainId, BLOCK_READERS)
  return (
    <NodeCard
      title="Found blocks"
      reading={readings.blocks}
      wide
      info="Blocks found through the stratum service, and where each stands on the chain as the node sees it now."
    >
      {(blocks) => (
        <NodeTable
          caption="Blocks found by stratum miners"
          empty="No block has been found through the stratum service."
          rows={blocks}
          rowKey={(row) => row.blockHash}
          columns={[
            { key: 'height', label: 'Height', render: (row) => formatCount(row.height) },
            { key: 'hash', label: 'Block', mono: true, render: (row) => <span title={row.blockHash}>{shortHex(row.blockHash)}</span> },
            // A status this app does not know is shown as the node wrote it.
            { key: 'status', label: 'Status', render: (row) => (row.known ? BLOCK_STATUS_WORDS[row.status] : row.status) },
            { key: 'depth', label: 'Depth', render: (row) => formatCount(row.depth) },
            { key: 'login', label: 'Login', mono: true, render: (row) => (row.login ? <span title={row.login}>{shortHex(row.login)}</span> : null) },
            { key: 'worker', label: 'Worker', render: (row) => row.worker },
            { key: 'found', label: 'Found', render: (row) => when(row.foundAt) },
          ]}
        />
      )}
    </NodeCard>
  )
}

BlocksView.propTypes = viewProps

const BAN_READERS = Object.freeze({ bans: readPoolBans })

function BansView({ chainId }) {
  const { readings, refresh } = useNodeReadings(chainId, BAN_READERS)
  return (
    <NodeCard
      title="Stratum bans"
      reading={readings.bans}
      wide
      info="IP addresses and logins the stratum service refuses, and until when."
      actions={<ActionButton chainId={chainId} actionId="stratum.ban" onSettled={refresh} />}
    >
      {(bans) => (
        <NodeTable
          caption="Stratum bans in force"
          empty="No ban is in force."
          rows={bans}
          rowKey={(row) => row.key}
          columns={[
            { key: 'key', label: 'Banned', mono: true, render: (row) => row.key },
            { key: 'reason', label: 'Reason', render: (row) => row.reason },
            { key: 'until', label: 'Until', render: (row) => when(row.until) },
            {
              key: 'act',
              label: 'Action',
              render: (row) => (
                <ActionButton
                  chainId={chainId}
                  actionId="stratum.unban"
                  small
                  values={{ key: row.key }}
                  lockedFields={['key']}
                  onSettled={refresh}
                />
              ),
            },
          ]}
        />
      )}
    </NodeCard>
  )
}

BansView.propTypes = viewProps

const MINERS_READERS = Object.freeze({ miners: readManagedMiners })

function ManagedMinersView({ chainId }) {
  const { readings } = useNodeReadings(chainId, MINERS_READERS, { intervalMs: 15000 })
  return (
    <NodeCard
      title="Managed miners"
      reading={readings.miners}
      wide
      info="The operator's cgminer miners, as the node last polled them, in the node's own words. Pointing a miner at this node, restoring it and changing its pools are done from the node's terminal dashboard for now: the node gives this view text, and a change is not built on text."
    >
      {(text) => <NodeText text={text} label="Managed miners, as the node reports them" />}
    </NodeCard>
  )
}

ManagedMinersView.propTypes = viewProps

const DASHBOARD_READERS = Object.freeze({ ...MINER_READERS, pool: readPoolStatus })

function MiningDashboard({ chainId }) {
  const { readings } = useNodeReadings(chainId, DASHBOARD_READERS)
  return (
    <div className="node-stack">
      <MinerTiles readings={readings} />
      <StratumTiles pool={readings.pool} />
      <div className="overview-grid">
        <NodeCard title="Coinbase" reading={readings.coinbase}>
          {(address) => <p className="node-mono node-wrap">{address}</p>}
        </NodeCard>
        <NodeCard title="DAG" reading={readings.summary}>
          {(summary) => (
            <NodeFacts facts={[...epochFacts(summary.currentEpoch, 'Current epoch'), ...epochFacts(summary.nextEpoch, 'Next epoch')]} />
          )}
        </NodeCard>
      </div>
    </div>
  )
}

MiningDashboard.propTypes = viewProps

const VIEWS = Object.freeze({
  miner: MinerView,
  stratum: StratumView,
  workers: WorkersView,
  blocks: BlocksView,
  bans: BansView,
  miners: ManagedMinersView,
})

export default function MiningApp() {
  const chainId = getCurrentChainId()
  return (
    <NodeAppShell
      app={APP}
      chainId={chainId}
      dashboard={<MiningDashboard chainId={chainId} />}
      renderView={(id) => {
        const View = VIEWS[id]
        return <View chainId={chainId} />
      }}
    />
  )
}
