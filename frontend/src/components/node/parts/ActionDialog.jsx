/**
 * The confirmation every change to the node passes through (spec 129).
 *
 * The TUI guards its actions by class; a request from a browser reaches the node without those
 * guards, so this dialog is where they are applied:
 *
 *   - Cancel holds the focus when it opens. A stray Enter sends nothing.
 *   - A disruptive action shows the state as it is now, and reads it AGAIN on confirm. If it
 *     changed while the dialog was open, the new state is shown and nothing is sent until the
 *     operator confirms again. Confirm is off until the state has been shown once.
 *   - Where that state cannot be read, the dialog says so and asks a second time: the operator
 *     may still send it (a node whose reads fail is a node someone may need to stop), but never
 *     by one click on a line they took for the state.
 *   - Nothing is sent once the dialog is gone: leaving the page during the second read cancels.
 *   - A request is sent once. Its outcome is one of done / refused / not sent / unknown, each in
 *     words, and "unknown" never offers a retry.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import PropTypes from 'prop-types'
import { ACTION_CLASS, OUTCOME, actionById, runAction } from '../../../lib/node/actions'
import { describeReading, isRead } from '../../../lib/node/reading'
import { ACTION_PREVIEWS } from './actionPreviews'
import { useConsoleReadOnly } from './useConsolePrefs'
import '../../ui/ModalSystem.css'

const OUTCOME_TITLES = Object.freeze({
  [OUTCOME.DONE]: 'Done',
  [OUTCOME.REFUSED]: 'The node refused',
  [OUTCOME.NOT_SENT]: 'Not sent',
  [OUTCOME.UNKNOWN]: 'Outcome unknown',
})

const previewLine = (preview, reading) =>
  !reading ? 'Reading…' : isRead(reading) ? preview.show(reading.value) : describeReading(reading)

async function readPreviews(chainId, keys) {
  const readings = await Promise.all(keys.map((key) => ACTION_PREVIEWS[key].read(chainId)))
  return Object.fromEntries(keys.map((key, index) => [key, readings[index]]))
}

/** What "changed" compares: the state itself where the preview names one, else the line shown. */
const stateOf = (preview, reading) =>
  reading && isRead(reading) && preview.same ? `read:${preview.same(reading.value)}` : previewLine(preview, reading)

const signature = (keys, readings) => keys.map((key) => stateOf(ACTION_PREVIEWS[key], readings[key])).join('\n')

const anyUnread = (keys, readings) => keys.some((key) => readings[key] && !isRead(readings[key]))

const NO_VALUES = Object.freeze({})
const NO_FIELDS = Object.freeze([])

export default function ActionDialog({
  chainId,
  actionId,
  initialValues = NO_VALUES,
  lockedFields = NO_FIELDS,
  onClose,
}) {
  const action = actionById(actionId)
  const readOnly = useConsoleReadOnly()
  const titleId = useId()
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const previewKeys = useMemo(() => action.preview ?? [], [action])
  const [values, setValues] = useState(() => ({
    ...Object.fromEntries(action.fields.map((f) => [f.name, f.initial ?? ''])),
    ...initialValues,
  }))
  const [errors, setErrors] = useState({})
  const [previews, setPreviews] = useState({})
  const [changed, setChanged] = useState(false)
  // The operator has been told the state could not be read, and is confirming a second time.
  const [unreadAsked, setUnreadAsked] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const [phase, setPhase] = useState('confirm') // confirm | sending | result
  const [result, setResult] = useState(null)
  // Two calls made in one render cannot both pass a state check, so the lock is a ref.
  const sending = useRef(false)

  useEffect(() => {
    const previous = document.activeElement
    cancelRef.current?.focus()
    return () => previous?.focus?.()
  }, [])

  useEffect(() => {
    let current = true
    if (previewKeys.length) {
      readPreviews(chainId, previewKeys).then((readings) => {
        if (current) setPreviews(readings)
      })
    }
    return () => {
      current = false
    }
  }, [chainId, previewKeys])

  const close = useCallback(() => {
    if (sending.current) return
    onClose(result)
  }, [onClose, result])

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])')
    if (!focusable?.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const confirm = async () => {
    if (sending.current || readOnly) return
    const prepared = action.prepare(values)
    if (prepared.errors) {
      setErrors(prepared.errors)
      return
    }
    setErrors({})
    sending.current = true
    setPhase('sending')
    if (previewKeys.length) {
      const fresh = await readPreviews(chainId, previewKeys)
      // Closed or left while the state was being read again: nothing is sent.
      if (!alive.current) return
      const moved = signature(previewKeys, fresh) !== signature(previewKeys, previews)
      const unread = anyUnread(previewKeys, fresh)
      if (moved || (unread && !unreadAsked)) {
        setPreviews(fresh)
        setChanged(moved)
        setUnreadAsked(unread)
        sending.current = false
        setPhase('confirm')
        return
      }
    }
    const outcome = await runAction(chainId, actionId, values)
    sending.current = false
    if (!alive.current) return
    setResult(outcome)
    setPhase('result')
  }

  const summary = action.prepare(values).summary
  const disruptive = action.cls === ACTION_CLASS.DISRUPT
  // Nothing is confirmed against a line that still reads "Reading…".
  const previewsShown = previewKeys.every((key) => previews[key])

  return createPortal(
    <div className="modal-backdrop node-dialog-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        ref={dialogRef}
        className="modal modal-medium node-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
      >
        <div className="modal-header">
          <h2 id={titleId} className="modal-title">
            {action.label}
          </h2>
        </div>
        <div className="modal-content node-dialog-body">
          {phase === 'result' ? (
            <div className={`node-outcome node-outcome--${result.status}`} role="alert">
              <p className="node-outcome-title">{OUTCOME_TITLES[result.status]}</p>
              <p>{result.message}</p>
            </div>
          ) : (
            <>
              <p className="node-dialog-effect">
                <span className={`node-class node-class--${action.cls}`}>{disruptive ? 'Disrupt' : 'Adjust'}</span>{' '}
                {action.effect}
              </p>

              {action.fields.map((f) => {
                const inputId = `${titleId}-${f.name}`
                const locked = lockedFields.includes(f.name)
                const error = errors[f.name]
                return (
                  <div key={f.name} className="node-field">
                    <label htmlFor={inputId}>{f.label}</label>
                    {f.options ? (
                      <select
                        id={inputId}
                        value={values[f.name]}
                        disabled={locked || phase === 'sending'}
                        onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                      >
                        {f.options.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={inputId}
                        type="text"
                        className="node-mono"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        inputMode={f.inputMode}
                        placeholder={f.placeholder}
                        value={values[f.name]}
                        readOnly={locked}
                        disabled={phase === 'sending'}
                        aria-invalid={error ? 'true' : undefined}
                        aria-describedby={error ? `${inputId}-error` : f.hint ? `${inputId}-hint` : undefined}
                        onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
                      />
                    )}
                    {f.hint && !error ? (
                      <p id={`${inputId}-hint`} className="node-field-hint">
                        {f.hint}
                      </p>
                    ) : null}
                    {error ? (
                      <p id={`${inputId}-error`} className="node-field-error" role="alert">
                        {error}
                      </p>
                    ) : null}
                  </div>
                )
              })}

              {previewKeys.length ? (
                <dl className="node-facts node-dialog-preview" aria-live="polite">
                  {previewKeys.map((key) => (
                    <div key={key} className="node-fact">
                      <dt>{ACTION_PREVIEWS[key].label}</dt>
                      <dd className="node-mono">{previewLine(ACTION_PREVIEWS[key], previews[key])}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {anyUnread(previewKeys, previews) ? (
                <p className="node-dialog-note" role="status" data-testid="node-preview-unread">
                  {unreadAsked
                    ? 'The current state still could not be read. Nothing was sent. Confirming now sends this without knowing what it changes.'
                    : 'The current state could not be read, so you will be asked to confirm twice before this is sent.'}
                </p>
              ) : null}

              {changed ? (
                <p className="node-note node-note--changed" role="alert">
                  This changed while the dialog was open. Check it, then confirm again. Nothing was sent.
                </p>
              ) : null}

              {summary ? (
                <p className="node-dialog-summary">
                  <span>This sends:</span> <strong>{summary}</strong>
                </p>
              ) : null}

              {readOnly ? (
                <p className="node-note node-note--refused" role="status">
                  This console is set to read-only on this device. Turn that off on the console page to send changes.
                </p>
              ) : null}
            </>
          )}
        </div>
        <div className="node-dialog-actions">
          {phase === 'result' ? (
            <button ref={cancelRef} type="button" className="admin-btn primary" onClick={close}>
              Close
            </button>
          ) : (
            <>
              <button ref={cancelRef} type="button" className="admin-btn" onClick={close} disabled={phase === 'sending'}>
                Cancel
              </button>
              <button
                type="button"
                className={`admin-btn primary${disruptive ? ' node-btn-disrupt' : ''}`}
                onClick={confirm}
                disabled={readOnly || phase === 'sending' || !previewsShown}
              >
                {phase === 'sending'
                  ? 'Sending…'
                  : changed
                    ? 'Confirm again'
                    : unreadAsked
                      ? 'Send anyway'
                      : disruptive
                        ? action.label
                        : 'Apply'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

ActionDialog.propTypes = {
  chainId: PropTypes.number.isRequired,
  actionId: PropTypes.string.isRequired,
  initialValues: PropTypes.object,
  lockedFields: PropTypes.arrayOf(PropTypes.string),
  onClose: PropTypes.func.isRequired,
}
