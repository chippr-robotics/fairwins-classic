/**
 * What the node says about mining (spec 129): its own miner, and its stratum service.
 *
 * Each function asks ONE thing and returns a reading. A view asks for the readings it shows and
 * renders each on its own, so one namespace that is not served leaves the others on screen.
 *
 * Two of the node's answers look alike and are not:
 *   - `eth_mining` is the node's own miner: on or off.
 *   - `miner_getStatus.isMining` is whether an EXTERNAL miner has reported work lately.
 * Both are shown, each under its own name.
 */
import { nodeCall, nodeTool } from './nodeClient'
import { mapReading } from './reading'
import {
  isAddress,
  need,
  needArray,
  needBoolean,
  needCount,
  needObject,
  needQuantity,
  needString,
  optionalString,
  safeCount,
} from './quantity'

/** Whether the node's own miner is on. */
export const readMinerOn = (chainId) =>
  nodeCall(chainId, 'eth_mining').then((reading) => mapReading(reading, (v) => needBoolean(v, 'eth_mining')))

/** The hashrate the node reports, in H/s (BigInt). */
export const readHashrate = (chainId) =>
  nodeCall(chainId, 'eth_hashrate').then((reading) => mapReading(reading, (v) => needQuantity(v, 'eth_hashrate')))

/** The address mined blocks pay. */
export const readCoinbase = (chainId) =>
  nodeCall(chainId, 'eth_coinbase').then((reading) =>
    mapReading(reading, (v) => {
      need(isAddress(v), 'eth_coinbase')
      return v
    }),
  )

export function shapeMinerStatus(value) {
  const status = needObject(value, 'miner_getStatus')
  need(isAddress(status.coinbase), 'miner_getStatus.coinbase')
  return {
    externalMinerActive: needBoolean(status.isMining, 'miner_getStatus.isMining'),
    coinbase: status.coinbase,
    hashrate: needQuantity(status.hashRate, 'miner_getStatus.hashRate'),
  }
}

export const readMinerStatus = (chainId) =>
  nodeCall(chainId, 'miner_getStatus').then((reading) => mapReading(reading, shapeMinerStatus))

function shapeEpoch(value, what) {
  const epoch = needObject(value, what)
  return {
    epoch: needCount(epoch.epoch, `${what}.epoch`),
    dagBytes: safeCount(epoch.dagBytes),
    dag: optionalString(epoch.dag, `${what}.dag`),
    startsAtBlock: safeCount(epoch.startsAtBlock),
    inBlocks: safeCount(epoch.inBlocks),
  }
}

export function shapeMiningSummary({ text, structured }) {
  const s = needObject(structured, 'mcp_mining_status')
  return {
    text,
    mining: needBoolean(s.mining, 'mcp_mining_status.mining'),
    by: needArray(s.by ?? [], 'mcp_mining_status.by').filter((entry) => typeof entry === 'string'),
    reportingMiners: safeCount(s.reportingMiners),
    stratumHashRate: optionalString(s.stratumHashRate, 'mcp_mining_status.stratumHashRate'),
    stratumWorkers: safeCount(s.stratumWorkers),
    coinbase: isAddress(s.coinbase) ? s.coinbase : null,
    recentBlocks:
      s.recentBlocks && typeof s.recentBlocks === 'object'
        ? { toCoinbase: safeCount(s.recentBlocks.toCoinbase), of: safeCount(s.recentBlocks.of) }
        : null,
    solutionsFound: safeCount(s.solutionsFoundSinceStart),
    staleSolutions: safeCount(s.staleSolutions),
    currentEpoch: s.currentEpoch ? shapeEpoch(s.currentEpoch, 'mcp_mining_status.currentEpoch') : null,
    nextEpoch: s.nextEpoch ? shapeEpoch(s.nextEpoch, 'mcp_mining_status.nextEpoch') : null,
    notes: Array.isArray(s.notes) ? s.notes.filter((note) => typeof note === 'string') : [],
  }
}

/** The node's own mining summary: who mines, the DAG, blocks to the coinbase. */
export const readMiningSummary = (chainId) =>
  nodeTool(chainId, 'mcp_mining_status').then((reading) => mapReading(reading, shapeMiningSummary))

function shapeListener(value) {
  const listener = needObject(value, 'pool_status.listeners[]')
  return {
    addr: needString(listener.addr, 'pool_status.listeners[].addr'),
    tls: needBoolean(listener.tls, 'pool_status.listeners[].tls'),
    dialects: needArray(listener.dialects ?? [], 'pool_status.listeners[].dialects').filter(
      (dialect) => typeof dialect === 'string',
    ),
  }
}

export function shapePoolStatus(value) {
  const status = needObject(value, 'pool_status')
  const job = status.currentJob
  const outbox = status.outbox
  return {
    enabled: needBoolean(status.enabled, 'pool_status.enabled'),
    listeners: needArray(status.listeners, 'pool_status.listeners').map(shapeListener),
    sessions: needCount(status.sessions, 'pool_status.sessions'),
    workers: needCount(status.workers, 'pool_status.workers'),
    // A rate, so it may be fractional: kept as the node's number, or null.
    sharesPerMin: typeof status.sharesPerMin === 'number' && Number.isFinite(status.sharesPerMin) ? status.sharesPerMin : null,
    draining: needBoolean(status.draining, 'pool_status.draining'),
    currentJob:
      job && typeof job === 'object'
        ? {
            jobId: optionalString(job.jobId, 'pool_status.currentJob.jobId'),
            height: safeCount(job.height),
            clean: typeof job.clean === 'boolean' ? job.clean : null,
            issuedAt: job.issuedAt ?? null,
          }
        : null,
    soloCoinbases:
      status.soloCoinbases && typeof status.soloCoinbases === 'object'
        ? { used: safeCount(status.soloCoinbases.used), max: safeCount(status.soloCoinbases.max) }
        : null,
    outbox:
      outbox && typeof outbox === 'object'
        ? {
            state: optionalString(outbox.state, 'pool_status.outbox.state'),
            healthy: typeof outbox.healthy === 'boolean' ? outbox.healthy : null,
            dropped: safeCount(outbox.dropped),
          }
        : null,
  }
}

export const readPoolStatus = (chainId) =>
  nodeCall(chainId, 'pool_status').then((reading) => mapReading(reading, shapePoolStatus))

export function shapeWorker(value) {
  const worker = needObject(value, 'pool_workers[]')
  return {
    login: needString(worker.login, 'pool_workers[].login'),
    worker: optionalString(worker.worker, 'pool_workers[].worker'),
    sessions: safeCount(worker.sessions),
    accepted: safeCount(worker.accepted),
    stale: safeCount(worker.stale),
    invalid: safeCount(worker.invalid),
    lastShareAt: worker.lastShareAt ?? null,
    shareDifficulty: optionalString(worker.shareDifficulty, 'pool_workers[].shareDifficulty'),
    hashrate: typeof worker.hashrateEstimate === 'string' && /^[0-9]+$/.test(worker.hashrateEstimate)
      ? BigInt(worker.hashrateEstimate)
      : null,
  }
}

export const readPoolWorkers = (chainId) =>
  nodeCall(chainId, 'pool_workers').then((reading) =>
    mapReading(reading, (v) => needArray(v, 'pool_workers').map(shapeWorker)),
  )

export const FOUND_BLOCK_STATUSES = Object.freeze(['pending', 'canonical', 'uncle', 'orphaned'])

export function shapeFoundBlock(value) {
  const block = needObject(value, 'pool_foundBlocks[]')
  const status = needString(block.status, 'pool_foundBlocks[].status')
  return {
    blockHash: needString(block.blockHash, 'pool_foundBlocks[].blockHash'),
    height: safeCount(block.height),
    login: optionalString(block.login, 'pool_foundBlocks[].login'),
    worker: optionalString(block.worker, 'pool_foundBlocks[].worker'),
    // A status this app does not know is shown as the node wrote it, never mapped to a known one.
    status,
    known: FOUND_BLOCK_STATUSES.includes(status),
    depth: safeCount(block.depth),
    foundAt: block.foundAt ?? null,
  }
}

export const readFoundBlocks = (chainId) =>
  nodeCall(chainId, 'pool_foundBlocks').then((reading) =>
    mapReading(reading, (v) => needArray(v, 'pool_foundBlocks').map(shapeFoundBlock)),
  )

export function shapeBan(value) {
  const ban = needObject(value, 'pool_bans[]')
  return {
    key: needString(ban.key, 'pool_bans[].key'),
    reason: optionalString(ban.reason, 'pool_bans[].reason'),
    until: ban.until ?? null,
  }
}

export const readPoolBans = (chainId) =>
  nodeCall(chainId, 'pool_bans').then((reading) => mapReading(reading, (v) => needArray(v, 'pool_bans').map(shapeBan)))

/** The operator's managed miners, in the node's own words. Text: it is shown, never parsed. */
export const readManagedMiners = (chainId) =>
  nodeTool(chainId, 'stratum_miners').then((reading) => mapReading(reading, ({ text }) => text))
