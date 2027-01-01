import PropTypes from 'prop-types'
import { Navigate, useParams } from 'react-router-dom'
import { HOME_ITEM } from '../../config/appNav'
import { SURFACE_NOTICE_STATE, reasonNotOffered } from '../../lib/nav/surfaceNotice'

/** Send a followed link home, carrying the one reason the home screen states. */
export function SurfaceRedirect({ reason }) {
  return <Navigate to={HOME_ITEM.to} replace state={{ [SURFACE_NOTICE_STATE]: reason }} />
}

SurfaceRedirect.propTypes = { reason: PropTypes.string.isRequired }

/**
 * Route guard (spec 128, FR-007/FR-008): the page renders only when this build offers its surface.
 * `surfacesFor(params)` adds surfaces that depend on the address, e.g. one mini-app's own switch.
 */
export default function SurfaceRoute({ surface, surfacesFor, children }) {
  const params = useParams()
  const reason = reasonNotOffered(surface, ...(surfacesFor?.(params) ?? []))
  return reason ? <SurfaceRedirect reason={reason} /> : children
}

SurfaceRoute.propTypes = {
  surface: PropTypes.string.isRequired,
  surfacesFor: PropTypes.func,
  children: PropTypes.node.isRequired,
}
