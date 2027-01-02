/**
 * The one place the confirmation dialog is mounted (spec 129).
 *
 * The views under it are redrawn every few seconds from what the node answers. A dialog mounted
 * inside a view belongs to that redraw: a row that leaves the table takes its open dialog, and
 * its outcome, with it; and where two buttons share a position (Drain while the service accepts,
 * Resume while it drains) the next poll hands the OPEN dialog the other action, so a click meant
 * to confirm one sends the other. Mounted here, a dialog is the request it was opened with, by
 * key, until it is closed.
 *
 * One at a time: a second request while one is open is ignored.
 */
import { useCallback, useMemo, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import ActionDialog from './ActionDialog'
import { ActionDialogContext } from './actionDialogContext'

export default function ActionDialogHost({ children }) {
  const [request, setRequest] = useState(null)
  const sequence = useRef(0)

  const open = useCallback((next) => {
    setRequest((current) => {
      if (current) return current
      sequence.current += 1
      return { ...next, key: sequence.current }
    })
  }, [])

  const onClose = useCallback(
    (result) => {
      setRequest(null)
      // A request was sent: the view reads the node again and shows what it says now.
      if (result) request?.onSettled?.()
    },
    [request],
  )

  const value = useMemo(() => open, [open])

  return (
    <ActionDialogContext.Provider value={value}>
      {children}
      {request ? (
        <ActionDialog
          key={request.key}
          chainId={request.chainId}
          actionId={request.actionId}
          initialValues={request.values}
          lockedFields={request.lockedFields}
          onClose={onClose}
        />
      ) : null}
    </ActionDialogContext.Provider>
  )
}

ActionDialogHost.propTypes = { children: PropTypes.node }
