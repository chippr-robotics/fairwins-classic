import PropTypes from 'prop-types'
import { SURFACE_NOTICE_TEXT } from '../../lib/nav/surfaceNotice'
import '../fairwins/MembershipBanner.css'

/** The one notice on the home screen after a link to something this build does not offer. */
export default function SurfaceNotice({ reason, onDismiss }) {
  // A listed reason id, or a sentence written for this link (spec 128: another network's).
  const text = reason?.message ?? SURFACE_NOTICE_TEXT[reason]
  if (!text) return null
  return (
    <div className="dashboard-cta-banner" role="status" data-testid="surface-notice">
      <div className="cta-banner-content">
        <strong>Not available here</strong>
        <p>{text}</p>
      </div>
      <div className="cta-banner-actions">
        <button type="button" className="cta-banner-dismiss" onClick={onDismiss} aria-label="Dismiss">&times;</button>
      </div>
    </div>
  )
}

SurfaceNotice.propTypes = {
  reason: PropTypes.oneOfType([PropTypes.string, PropTypes.shape({ message: PropTypes.string })]),
  onDismiss: PropTypes.func.isRequired,
}
