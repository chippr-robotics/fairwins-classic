/**
 * Everything the node console can ask a node to CHANGE (spec 129).
 *
 * The TUI sorts its actions into classes and asks for a confirmation that fits each. A JSON-RPC
 * request reaches the node without passing those guards, so the console applies them itself:
 *
 *   adjust   changes a setting its opposite puts back. Confirmed in a dialog with Cancel focused.
 *   disrupt  interrupts a peer, a miner or the node's own mining, or moves where rewards go.
 *            Confirmed against the state as it is NOW: if that changed while the dialog was
 *            open, it is shown again and must be confirmed again.
 *
 * The TUI's third class, halt, has no member here: nothing the node serves remotely stops the
 * process. (`mining stop` is halt in the TUI because the TUI cannot start the miner again; over
 * RPC `miner_start` does, so here it is disrupt.)
 *
 * Every action ends in one of four outcomes, and a request is NEVER sent twice:
 *
 *   done      the node answered that it did it.
 *   refused   the node answered that it did not, in its own words. That is the node's report, not
 *             proof that nothing changed: `admin_removePeer` answers `false` for a peer that was
 *             not connected AFTER it has stopped dialling it, and a `false` can stand for a
 *             failure inside the node. So the operator is told to read the state again.
 *   not-sent  the request never left this page (read-only, a bad input, the wrong network).
 *   unknown   it was sent and no answer was read, or the node answered with its catch-all
 *             internal error (-32603), which says something broke and not whether the change was
 *             made. It may have taken effect. The operator reads the state again; the console
 *             does not try again for them.
 */
import { recordAction } from './actionLog'
import { isConsoleReadOnly } from './consolePrefs'
import { nodeWrite } from './nodeClient'
import { isAddress } from './quantity'
import { describeReading, isNotServed, isRead, isRefused } from './reading'

export const ACTION_CLASS = Object.freeze({ ADJUST: 'adjust', DISRUPT: 'disrupt' })

export const OUTCOME = Object.freeze({
  DONE: 'done',
  REFUSED: 'refused',
  NOT_SENT: 'not-sent',
  UNKNOWN: 'unknown',
})

const ENODE = /^enode:\/\/[0-9a-fA-F]{128}@[^\s@/]+:[0-9]{1,5}(\?discport=[0-9]{1,5})?$/
const IPV4 = /^(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])(\.(25[0-5]|2[0-4][0-9]|1?[0-9]?[0-9])){3}$/
const IPV6 = /^(?=.*:.*:)[0-9a-fA-F:]{2,39}$/
const SESSION_ID = /^[0-9a-f]{32}$/
const LOGGER = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/

export const LOG_LEVELS = Object.freeze(['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'OFF'])
export const BAN_KINDS = Object.freeze([
  { value: 'ip', label: 'IP address' },
  { value: 'login', label: 'Login (address)' },
])

export const isIpAddress = (value) => typeof value === 'string' && (IPV4.test(value) || IPV6.test(value))

const MAX_BAN_SECONDS = 30 * 24 * 60 * 60
const DURATION = /^([0-9]{1,9})(s|m|h|d)$/
const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 }

/** `90s`, `30m`, `12h`, `7d` as seconds (1 s to 30 days, as the TUI takes it), else `null`. */
export function parseBanDuration(text) {
  const match = DURATION.exec(String(text ?? '').trim())
  if (!match) return null
  const seconds = Number(match[1]) * UNIT_SECONDS[match[2]]
  return seconds >= 1 && seconds <= MAX_BAN_SECONDS ? seconds : null
}

const trimmed = (values, name) => String(values?.[name] ?? '').trim()
const ok = (params, summary) => ({ params, summary, errors: null })
const bad = (errors) => ({ params: null, summary: null, errors })

function banKey(values) {
  const kind = trimmed(values, 'kind')
  const subject = trimmed(values, 'subject')
  if (kind === 'ip') return isIpAddress(subject) ? `ip:${subject}` : null
  if (kind === 'login') return isAddress(subject) ? `login:${subject.toLowerCase()}` : null
  return null
}

const BAN_SUBJECT_ERROR = 'Enter an IP address, or a login as a 0x address, to match the kind chosen.'

const field = (name, label, extra = {}) => Object.freeze({ name, label, ...extra })

/** `true` from the node means it did it. Anything else is the node saying it did not. */
const trueMeansDone = (result) => result === true
/** A method that answers `null` when it has done its work. */
const nullMeansDone = (result) => result === null

/**
 * `prepare(values)` answers `{ params, summary }` or `{ errors: { field: sentence } }`.
 * `summary` is the one line shown in the confirmation and kept in the session's list.
 * `preview` names the readings the confirmation shows as the state now (see the dialog).
 */
/**
 * `repeatable: true` on every action: sending it twice leaves the node where sending it once
 * does. That is a requirement, not a description. This app makes one request, but a browser
 * repeats a request whose connection was reset before an answer (measured: one `fetch`, seven
 * deliveries), and nothing a page can set turns that off. A change that is not the same twice
 * (restart, toggle, add one) needs the node to refuse a repeat before it can be listed here.
 */
export const NODE_ACTIONS = Object.freeze({
  'miner.start': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'miner_start',
    repeatable: true,
    label: 'Start mining',
    effect: "The node's own miner starts and mines to the coinbase shown. Stop mining puts it back.",
    fields: [],
    prepare: () => ok([], "Start the node's own miner"),
    accepted: trueMeansDone,
    preview: ['minerOn', 'coinbase'],
  },
  'miner.stop': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'miner_stop',
    repeatable: true,
    label: 'Stop mining',
    effect:
      "The node's own miner stops. Stratum miners are not affected, and the node can go on answering \"mining\" " +
      'for a short while after. Start mining puts it back.',
    fields: [],
    prepare: () => ok([], "Stop the node's own miner"),
    accepted: trueMeansDone,
    preview: ['minerOn'],
  },
  'miner.coinbase': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'miner_setEtherbase',
    repeatable: true,
    label: 'Change coinbase',
    effect:
      'Blocks mined from now on pay this address. It lasts until the node restarts, when the configured coinbase returns. Check every character: rewards sent to a wrong address cannot be recovered.',
    fields: [field('address', 'New coinbase address', { placeholder: '0x…' })],
    prepare: (values) => {
      const address = trimmed(values, 'address')
      if (!isAddress(address)) return bad({ address: 'Enter a 0x address of 40 hex digits.' })
      return ok([address], `Pay mined blocks to ${address}`)
    },
    accepted: trueMeansDone,
    preview: ['coinbase'],
  },
  'stratum.drain': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_stratumDrain',
    repeatable: true,
    label: 'Drain',
    effect:
      'The stratum service refuses new connections; sessions that are open finish. Resume, or a restart, puts it back.',
    fields: [],
    prepare: () => ok([], 'Refuse new stratum connections'),
    accepted: trueMeansDone,
    preview: ['pool'],
  },
  'stratum.resume': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_stratumResume',
    repeatable: true,
    label: 'Resume',
    effect: 'The stratum service accepts new connections again.',
    fields: [],
    prepare: () => ok([], 'Accept new stratum connections'),
    accepted: trueMeansDone,
    preview: ['pool'],
  },
  'stratum.ban': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_stratumBan',
    repeatable: true,
    label: 'Ban',
    effect: 'The address or login is refused by the stratum service for the time given, and its sessions close.',
    fields: [
      field('kind', 'Ban by', { options: BAN_KINDS, initial: 'ip' }),
      field('subject', 'Address or login'),
      field('duration', 'For how long', { placeholder: '30m', hint: 'Such as 90s, 30m, 12h or 7d. From 1 s to 30 days.' }),
      field('reason', 'Reason (optional)'),
    ],
    prepare: (values) => {
      const errors = {}
      const key = banKey(values)
      if (!key) errors.subject = BAN_SUBJECT_ERROR
      const seconds = parseBanDuration(values?.duration)
      if (seconds === null) errors.duration = 'Enter a length such as 90s, 30m, 12h or 7d, from 1 s to 30 days.'
      const reason = trimmed(values, 'reason')
      if (reason.length > 200) errors.reason = 'Keep the reason under 200 characters.'
      if (Object.keys(errors).length) return bad(errors)
      return ok(reason ? [key, seconds, reason] : [key, seconds], `Ban ${key} for ${trimmed(values, 'duration')}`)
    },
    accepted: trueMeansDone,
    preview: ['bans'],
  },
  'stratum.unban': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_stratumUnban',
    repeatable: true,
    label: 'Lift ban',
    effect: 'The ban is lifted. The miner may connect again.',
    fields: [field('key', 'Ban')],
    prepare: (values) => {
      const key = trimmed(values, 'key')
      if (!/^(ip|login):.+$/.test(key)) return bad({ key: 'A ban is named ip:<address> or login:<0x address>.' })
      return ok([key], `Lift the ban on ${key}`)
    },
    accepted: trueMeansDone,
    preview: ['bans'],
  },
  'stratum.kick': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_stratumKick',
    repeatable: true,
    label: 'Close a session',
    effect: 'One stratum session is closed. The miner may reconnect.',
    fields: [field('sessionId', 'Session id', { hint: '32 hex digits, as the node wrote it in its stratum events or log.' })],
    prepare: (values) => {
      const sessionId = trimmed(values, 'sessionId').toLowerCase()
      if (!SESSION_ID.test(sessionId)) return bad({ sessionId: 'A session id is 32 hex digits.' })
      return ok([sessionId], `Close stratum session ${sessionId}`)
    },
    accepted: trueMeansDone,
    preview: ['pool'],
  },
  'peer.add': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_addPeer',
    repeatable: true,
    label: 'Add a peer',
    effect: 'The node dials this peer and keeps dialling it. Drop removes it.',
    fields: [field('enode', 'Peer address (enode)', { placeholder: 'enode://…@host:30303' })],
    prepare: (values) => {
      const enode = trimmed(values, 'enode')
      if (!ENODE.test(enode)) return bad({ enode: 'Enter an enode URL: enode://<128 hex digits>@<host>:<port>.' })
      return ok([enode], `Dial and keep ${enode}`)
    },
    accepted: trueMeansDone,
    preview: ['peers'],
  },
  'peer.remove': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_removePeer',
    repeatable: true,
    label: 'Stop dialling a peer',
    effect: 'The node disconnects this peer and stops dialling it. It may dial back.',
    fields: [field('enode', 'Peer address (enode)', { placeholder: 'enode://…@host:30303' })],
    prepare: (values) => {
      const enode = trimmed(values, 'enode')
      if (!ENODE.test(enode)) return bad({ enode: 'Enter an enode URL: enode://<128 hex digits>@<host>:<port>.' })
      return ok([enode], `Disconnect and stop dialling ${enode}`)
    },
    accepted: trueMeansDone,
    // The node drops the peer from the list it dials BEFORE it looks for a connection to close.
    declined:
      'The node answered false: it was not connected to this peer. It stops dialling the peer either way, so read the peer list again.',
    preview: ['peers'],
  },
  'peer.disconnect': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'net_disconnectPeer',
    repeatable: true,
    label: 'Disconnect',
    effect: 'The connection to this peer is closed. It may reconnect.',
    fields: [field('id', 'Peer')],
    prepare: (values) => {
      const id = trimmed(values, 'id')
      if (!id || id.length > 200) return bad({ id: 'Choose a peer from the list.' })
      return ok([id], `Disconnect peer ${id}`)
    },
    accepted: trueMeansDone,
    preview: ['peers'],
  },
  'peer.trust': {
    cls: ACTION_CLASS.ADJUST,
    method: 'admin_addTrustedPeer',
    repeatable: true,
    label: 'Trust a peer',
    effect: 'A trusted peer is exempt from pruning. Untrust puts it back.',
    fields: [field('enode', 'Peer address (enode)', { placeholder: 'enode://…@host:30303' })],
    prepare: (values) => {
      const enode = trimmed(values, 'enode')
      if (!ENODE.test(enode)) return bad({ enode: 'Enter an enode URL: enode://<128 hex digits>@<host>:<port>.' })
      return ok([enode], `Trust ${enode}`)
    },
    accepted: trueMeansDone,
  },
  'peer.untrust': {
    cls: ACTION_CLASS.ADJUST,
    method: 'admin_removeTrustedPeer',
    repeatable: true,
    label: 'Untrust a peer',
    effect: 'The peer stops being trusted and can be pruned like any other.',
    fields: [field('enode', 'Peer address (enode)', { placeholder: 'enode://…@host:30303' })],
    prepare: (values) => {
      const enode = trimmed(values, 'enode')
      if (!ENODE.test(enode)) return bad({ enode: 'Enter an enode URL: enode://<128 hex digits>@<host>:<port>.' })
      return ok([enode], `Stop trusting ${enode}`)
    },
    accepted: trueMeansDone,
  },
  'peer.limit': {
    cls: ACTION_CLASS.ADJUST,
    method: 'admin_maxPeers',
    repeatable: true,
    label: 'Change the outgoing limit',
    effect:
      'The most peers the node dials, until it restarts. The incoming limit is not changed here. At 0 the node dials no one. ' +
      'The node reports only the limits it was configured with, so the figure on this page does not change.',
    fields: [field('limit', 'Outgoing peers, at most', { inputMode: 'numeric' })],
    prepare: (values) => {
      const text = trimmed(values, 'limit')
      if (!/^[0-9]{1,4}$/.test(text)) return bad({ limit: 'Enter a whole number from 0 to 9999.' })
      return ok([Number(text)], `Dial at most ${Number(text)} peers`)
    },
    accepted: trueMeansDone,
  },
  'ip.block': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_blockIP',
    repeatable: true,
    label: 'Block an address',
    effect:
      'The node refuses this IP address in both directions until it restarts, and disconnects the peers at it. Unblock puts it back.',
    fields: [field('ip', 'IP address')],
    prepare: (values) => {
      const ip = trimmed(values, 'ip')
      if (!isIpAddress(ip)) return bad({ ip: 'Enter an IPv4 or IPv6 address.' })
      return ok([ip], `Refuse ${ip}`)
    },
    accepted: trueMeansDone,
    preview: ['blockedIps'],
  },
  'ip.unblock': {
    cls: ACTION_CLASS.DISRUPT,
    method: 'admin_unblockIP',
    repeatable: true,
    label: 'Unblock',
    effect: 'The node stops refusing this IP address.',
    fields: [field('ip', 'IP address')],
    prepare: (values) => {
      const ip = trimmed(values, 'ip')
      if (!isIpAddress(ip)) return bad({ ip: 'Enter an IPv4 or IPv6 address.' })
      return ok([ip], `Stop refusing ${ip}`)
    },
    accepted: trueMeansDone,
    preview: ['blockedIps'],
  },
  'log.level': {
    cls: ACTION_CLASS.ADJUST,
    method: 'admin_changeLogLevel',
    repeatable: true,
    label: 'Change a log level',
    effect:
      "Sets a logger's level until the node restarts; the root logger when none is named. The console cannot read the current level or reset it: set it back by hand.",
    fields: [
      field('level', 'Level', { options: LOG_LEVELS.map((level) => ({ value: level, label: level })), initial: 'INFO' }),
      field('logger', 'Logger (optional)', { placeholder: 'com.chipprbots.ethereum.network', hint: 'Empty sets the root logger.' }),
    ],
    prepare: (values) => {
      const level = trimmed(values, 'level')
      const logger = trimmed(values, 'logger')
      const errors = {}
      if (!LOG_LEVELS.includes(level)) errors.level = 'Choose a level.'
      if (logger && !LOGGER.test(logger)) errors.logger = 'A logger is a dotted name, such as com.chipprbots.ethereum.network.'
      if (Object.keys(errors).length) return bad(errors)
      return ok(logger ? [level, [logger]] : [level], `Log ${logger || 'everything (root)'} at ${level}`)
    },
    accepted: nullMeansDone,
  },
})

export function actionById(id) {
  return Object.hasOwn(NODE_ACTIONS, id) ? NODE_ACTIONS[id] : null
}

const INTERNAL_ERROR = -32603
const INTERNAL_SENTENCE =
  'That is an error inside the node, so the change may or may not have been made. Read the state again before sending it again.'
const DECLINED_SENTENCE =
  'The node answered false: it reports that it did not do this, and gave no reason. Read the state again before acting on that.'
const READ_ONLY_SENTENCE = 'This console is set to read-only on this device, so nothing was sent.'
const UNKNOWN_SENTENCE =
  'The request was sent and no answer was read. It may have taken effect. Read the state again before doing anything else; do not repeat it blind.'

function outcome(status, message, extra = {}) {
  return Object.freeze({ status, message, ...extra })
}

/**
 * Send one action, once. Resolves to an outcome and never rejects. Records it in the session's
 * list whatever it came to.
 */
export async function runAction(chainId, id, values = {}) {
  const action = actionById(id)
  if (!action) return outcome(OUTCOME.NOT_SENT, 'This console has no such action.')
  const finish = (result, summary) => {
    recordAction({ at: Date.now(), id, label: action.label, summary: summary ?? action.label, ...result })
    return result
  }
  if (isConsoleReadOnly()) return finish(outcome(OUTCOME.NOT_SENT, READ_ONLY_SENTENCE))
  const prepared = action.prepare(values)
  if (prepared.errors) {
    return outcome(OUTCOME.NOT_SENT, 'Check the fields marked.', { errors: prepared.errors })
  }
  const { reading, sent } = await nodeWrite(chainId, action.method, prepared.params)
  if (!sent) return finish(outcome(OUTCOME.NOT_SENT, `${describeReading(reading)} Nothing was sent.`), prepared.summary)
  if (isRead(reading)) {
    return finish(
      action.accepted(reading.value)
        ? outcome(OUTCOME.DONE, 'The node answered that it is done.')
        : outcome(OUTCOME.REFUSED, action.declined ?? DECLINED_SENTENCE),
      prepared.summary,
    )
  }
  if (isNotServed(reading)) {
    return finish(outcome(OUTCOME.REFUSED, `${describeReading(reading)} Nothing changed.`), prepared.summary)
  }
  if (isRefused(reading)) {
    // The node's catch-all for an exception: something broke, and it does not say on which side
    // of the change.
    if (reading.code === INTERNAL_ERROR) {
      return finish(outcome(OUTCOME.UNKNOWN, `${describeReading(reading)} ${INTERNAL_SENTENCE}`, { code: reading.code }), prepared.summary)
    }
    return finish(outcome(OUTCOME.REFUSED, describeReading(reading), { code: reading.code ?? null }), prepared.summary)
  }
  return finish(outcome(OUTCOME.UNKNOWN, UNKNOWN_SENTENCE), prepared.summary)
}
