/**
 * The state a confirmation shows before a disruptive action is sent (spec 129).
 *
 * Each key names one reading and how to say it in a line. The dialog reads them when it opens
 * and again at the moment of confirming; if the state changed in between, it is shown again and
 * nothing is sent until it is confirmed again. `same` is what "changed" compares where the line
 * says less than the state does: two different sets of three peers are both "3 connections".
 */
import { readCoinbase, readMinerOn, readPoolBans, readPoolStatus } from '../../../lib/node/miningReads'
import { readBlockedIps, readPeers } from '../../../lib/node/nodeReads'

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`

export const ACTION_PREVIEWS = Object.freeze({
  // `eth_mining`: the built-in miner, or an external miner that asked for work recently.
  minerOn: { label: 'The node says', read: readMinerOn, show: (on) => (on ? 'Mining' : 'Not mining') },
  coinbase: { label: 'Coinbase now', read: readCoinbase, show: (address) => address },
  pool: {
    label: 'Stratum now',
    read: readPoolStatus,
    show: (pool) =>
      !pool.enabled
        ? 'Disabled'
        : `${pool.draining ? 'Draining (refusing new connections)' : 'Accepting connections'}, ${plural(pool.sessions, 'session', 'sessions')} open`,
  },
  bans: {
    label: 'Stratum bans now',
    read: readPoolBans,
    show: (bans) => plural(bans.length, 'ban in force', 'bans in force'),
    same: (bans) => bans.map((ban) => ban.key).sort().join(' '),
  },
  peers: {
    label: 'Connections now',
    read: readPeers,
    show: (peers) => plural(peers.length, 'connection', 'connections'),
    same: (peers) => peers.map((peer) => peer.id).sort().join(' '),
  },
  blockedIps: {
    label: 'Blocked addresses now',
    read: readBlockedIps,
    show: (ips) => (ips.length === 0 ? 'None' : ips.join(', ')),
  },
})
