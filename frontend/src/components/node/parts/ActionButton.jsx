/**
 * A button that asks for the confirmation of one action (spec 129). It never sends anything
 * itself, and it does not hold the dialog: the request is handed to `ActionDialogHost` as it
 * stood at the click, so a redraw of this button (or its removal) cannot change or close a
 * dialog that is open. `onSettled` runs when the dialog closes after a request was sent, so the
 * view reads the node again and shows what it says now, not what the action hoped for.
 */
import PropTypes from 'prop-types'
import { actionById } from '../../../lib/node/actions'
import { useOpenAction } from './actionDialogContext'
import { useConsoleReadOnly } from './useConsolePrefs'

export default function ActionButton({ chainId, actionId, label, values, lockedFields, onSettled, small }) {
  const openAction = useOpenAction()
  const readOnly = useConsoleReadOnly()
  const action = actionById(actionId)
  if (!openAction) throw new Error('ActionButton is rendered outside an ActionDialogHost')
  return (
    <button
      type="button"
      className={`admin-btn node-action-btn${small ? ' node-action-btn--small' : ''}`}
      onClick={() => openAction({ chainId, actionId, values, lockedFields, onSettled })}
      title={readOnly ? 'This console is read-only on this device.' : undefined}
    >
      {label ?? action.label}
    </button>
  )
}

ActionButton.propTypes = {
  chainId: PropTypes.number.isRequired,
  actionId: PropTypes.string.isRequired,
  label: PropTypes.string,
  values: PropTypes.object,
  lockedFields: PropTypes.arrayOf(PropTypes.string),
  onSettled: PropTypes.func,
  small: PropTypes.bool,
}
