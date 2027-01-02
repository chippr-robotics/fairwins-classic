/**
 * What every console screen carries (spec 129): who else can reach this listener, the device's
 * read-only switch, and the list of what this page has sent.
 */
import PropTypes from 'prop-types'
import { setConsoleReadOnly } from '../../../lib/node/consolePrefs'
import { OUTCOME } from '../../../lib/node/actions'
import { isRead } from '../../../lib/node/reading'
import { assessExposure, isLoopbackPage } from '../exposure'
import { useActionLog, useConsoleReadOnly } from './useConsolePrefs'

const list = (names) => names.map((name) => `"${name}"`).join(', ')

/**
 * The listener's exposure, in words. Silent while the question is being asked, and when the page
 * was opened on this machine or the listener serves nothing that changes the node. A warning when
 * both are otherwise, and a sentence when the node did not say: unread is not "safe".
 *
 * "On this machine" is about the PAGE. A page cannot see which address the listener is bound to.
 */
export function ExposureNotice({ modules }) {
  if (!modules) return null
  if (!isRead(modules)) {
    if (isLoopbackPage()) return null
    return (
      <div className="node-banner node-banner--warning" role="status" data-testid="node-exposure-unknown">
        <p className="node-banner-title">Could not tell which operator methods this listener serves</p>
        <p>
          This page was not opened on the machine that runs the node, and the node did not say which of its methods
          this address answers. If it answers &quot;miner&quot; or &quot;admin&quot;, any device that can reach this
          address can send what this console sends.
        </p>
      </div>
    )
  }
  const exposure = assessExposure(modules.value)
  if (exposure.level !== 'reachable') return null
  return (
    <div className="node-banner node-banner--warning" role="alert">
      <p className="node-banner-title">This listener takes operator requests from the network</p>
      <p>
        This page was served from <span className="node-mono">{exposure.host}</span>, not from this machine, and the
        node&apos;s listener serves {list(exposure.operator)}. The node asks for no sign-in on those methods: any device
        that can reach this address can send them. With &quot;miner&quot; or &quot;admin&quot; that includes stopping
        the miner and changing the address mined blocks pay. Bind the listener to this machine, or keep those methods
        on a listener that is not reachable from the network.
      </p>
    </div>
  )
}

ExposureNotice.propTypes = { modules: PropTypes.object }

export function ReadOnlySwitch() {
  const readOnly = useConsoleReadOnly()
  return (
    <label className="node-switch">
      <input type="checkbox" checked={readOnly} onChange={(event) => setConsoleReadOnly(event.target.checked)} />
      <span>
        Read-only on this device
        <span className="node-switch-hint">
          {readOnly
            ? 'This console sends nothing that changes the node.'
            : 'A guard against a slip on this device. It is not a permission: the node decides what it accepts.'}
        </span>
      </span>
    </label>
  )
}

const OUTCOME_WORDS = Object.freeze({
  [OUTCOME.DONE]: 'Done',
  [OUTCOME.REFUSED]: 'Refused',
  [OUTCOME.NOT_SENT]: 'Not sent',
  [OUTCOME.UNKNOWN]: 'Unknown',
})

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** What this page sent since it loaded. Kept in memory only, and it says so. */
export function ActionLogCard() {
  const entries = useActionLog()
  return (
    <section className="admin-card node-card full-width">
      <div className="admin-card-header">
        <h3>Sent from this page</h3>
      </div>
      <p className="card-info">
        Changes this page has asked of the node since it was loaded. It is kept in this tab only and is gone on reload.
        The node records these as ordinary requests, not in its operator audit trail.
      </p>
      {entries.length === 0 ? (
        <p className="node-note node-note--empty">Nothing has been sent.</p>
      ) : (
        <ul className="node-log">
          {entries.map((entry) => (
            <li key={`${entry.at}-${entry.id}`} className={`node-log-row node-log-row--${entry.status}`}>
              <span className="node-mono">{clock(entry.at)}</span>
              <span className="node-log-status">{OUTCOME_WORDS[entry.status]}</span>
              <span className="node-log-summary">{entry.summary}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
