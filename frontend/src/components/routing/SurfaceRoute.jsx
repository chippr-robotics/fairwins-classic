import PropTypes from 'prop-types'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { HOME_ITEM } from '../../config/appNav'
import { SURFACE_NOTICE_STATE, reasonNotOffered } from '../../lib/nav/surfaceNotice'
import { linkRefusal } from '../../config/bundle'

/** Send a followed link home, carrying the one reason the home screen states. */
export function SurfaceRedirect({ reason }) {
  return <Navigate to={HOME_ITEM.to} replace state={{ [SURFACE_NOTICE_STATE]: reason }} />
}

SurfaceRedirect.propTypes = { reason: PropTypes.oneOfType([PropTypes.string, PropTypes.object]).isRequired }

/**
 * Route guard (spec 128, FR-007/FR-008): the page renders only when this build offers its surface.
 * `surfacesFor(params)` adds surfaces that depend on the address, e.g. one mini-app's own switch.
 */
export default function SurfaceRoute({ surface, surfacesFor, children }) {
  const params = useParams()
  const { search } = useLocation()
  // Spec 128: a link made on another network is refused by name before anything else is said, and
  // its ids are never read on this one.
  const refusal = linkRefusal(search)
  const reason = refusal
    ? { message: refusal }
    : reasonNotOffered(surface, ...(surfacesFor?.(params) ?? []))
  return reason ? <SurfaceRedirect reason={reason} /> : children
}

SurfaceRoute.propTypes = {
  surface: PropTypes.string.isRequired,
  surfacesFor: PropTypes.func,
  children: PropTypes.node.isRequired,
}
