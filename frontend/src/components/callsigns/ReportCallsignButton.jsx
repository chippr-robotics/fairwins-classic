/**
 * ReportCallsignButton (spec 054, FR-025) — lets any user report a callsign for abuse or
 * impersonation. FairWins runs no app backend (no-backend footprint), and the registry
 * contract has no on-chain report path, so this routes to the operator moderation process
 * via the tenant's support address.
 *
 * Rendered as a plain `mailto:` anchor: accessible, needs no JS click handler, and never
 * triggers a browser dialog. The callsign, resolved address, and chain are pre-filled so the
 * operator has enough to investigate (FR-023 auditability feeds the same review).
 */
import { formatCallsign } from '../../lib/callsigns/normalizeCallsign'
import { tenantLinks } from '../../config/tenant'

/**
 * @param {object} props
 * @param {string} props.callsign canonical callsign (no `%`)
 * @param {string} [props.address] resolved owner address, included for the operator
 * @param {number} [props.chainId] network the callsign was resolved on
 * @param {string} [props.className]
 */
export default function ReportCallsignButton({ callsign, address, chainId, className = '' }) {
  // Operator moderation inbox: the tenant's support address (spec 072). A tenant that
  // names none has nowhere to send a report, so no control is offered.
  const contact = tenantLinks().support.email
  if (!callsign || !contact) return null
  const display = formatCallsign(callsign)
  const subject = `Report callsign ${display} for abuse or impersonation`
  const body = [
    `I want to report the callsign ${display} for abuse or impersonation.`,
    '',
    `Callsign: ${display}`,
    address ? `Resolves to: ${address}` : null,
    chainId != null ? `Network (chainId): ${chainId}` : null,
    '',
    'Reason (please describe):',
    '',
  ]
    .filter((line) => line !== null)
    .join('\n')
  const href = `mailto:${contact}?subject=${encodeURIComponent(
    subject,
  )}&body=${encodeURIComponent(body)}`

  return (
    <a
      className={className}
      href={href}
      title={`Report ${display} for abuse or impersonation`}
    >
      Report
    </a>
  )
}
