import { useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import {
  answerSwitchConsent,
  getSwitchConsentOpener,
  getSwitchConsentRequest,
  isSwitchConsentHeld,
  subscribeSwitchConsent,
} from '../../lib/network/switchConsent'
import WalletRpcDisclosure from './WalletRpcDisclosure'
import './WalletSwitchConsent.css'

// The dialog sits over other modals, sheets and menus, which close on an outside press.
const keep = (event) => event.stopPropagation()

/** Back to what was pressed. A caller may still have it disabled for a moment, so try once more. */
function restoreFocus(target) {
  if (!target || target === document.body || !target.isConnected) return
  target.focus()
  if (document.activeElement === target) return
  setTimeout(() => {
    const lost = !document.activeElement || document.activeElement === document.body
    if (lost && target.isConnected && !isSwitchConsentHeld()) target.focus()
  }, 0)
}

/**
 * The question asked before a wallet is handed a public host (spec 128). Mounted once, in App,
 * above every modal; renders nothing until a switch needs it.
 */
function WalletSwitchConsent() {
  const chainId = useSyncExternalStore(subscribeSwitchConsent, getSwitchConsentRequest)
  const open = chainId !== null
  const rootRef = useRef(null)
  const continueRef = useRef(null)

  // While open, the keyboard and assistive technology stay in the dialog.
  useEffect(() => {
    if (!open) return undefined
    const root = rootRef.current
    const opener = getSwitchConsentOpener()

    const behind = [...document.body.children].filter((el) => el !== root && !el.hasAttribute('inert'))
    for (const el of behind) el.setAttribute('inert', '')

    // Window capture runs before every other key handler, including the sheets that listen on
    // `document` in the capture phase, so no key reaches the modal underneath.
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        answerSwitchConsent(false)
        return
      }
      if (event.key !== 'Tab') return
      event.preventDefault()
      event.stopImmediatePropagation()
      const buttons = [...root.querySelectorAll('button:not([disabled])')]
      if (!buttons.length) return
      const at = buttons.indexOf(document.activeElement)
      const step = event.shiftKey ? -1 : 1
      const next = at === -1 ? (event.shiftKey ? buttons.length - 1 : 0) : at + step
      buttons[(next + buttons.length) % buttons.length].focus()
    }
    window.addEventListener('keydown', onKeyDown, true)

    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      window.removeEventListener('keydown', onKeyDown, true)
      for (const el of behind) el.removeAttribute('inert')
      // The app lock's cover is up: it takes the focus.
      if (!isSwitchConsentHeld()) restoreFocus(opener)
    }
    // Closed as the last question is answered, not at the next render: the lock screen focuses its
    // own button in that render, which it cannot do while the page is still inert.
    const unsubscribe = subscribeSwitchConsent(() => {
      if (getSwitchConsentRequest() === null) close()
    })
    return () => {
      unsubscribe()
      close()
    }
  }, [open])

  useEffect(() => {
    if (chainId !== null) continueRef.current?.focus()
  }, [chainId])

  if (!open) return null

  return createPortal(
    <div
      ref={rootRef}
      className="wallet-switch-consent"
      onClick={keep}
      onMouseDown={keep}
      onTouchStart={keep}
      onPointerDown={keep}
      onKeyDown={keep}
    >
      <div
        className="wallet-switch-consent__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-switch-consent-title"
        aria-describedby="wallet-switch-consent-body"
      >
        <h2 id="wallet-switch-consent-title">Switch your wallet&rsquo;s network</h2>
        <p id="wallet-switch-consent-body">
          <WalletRpcDisclosure chainId={chainId} />
        </p>
        <div className="wallet-switch-consent__actions">
          <button
            type="button"
            className="wallet-switch-consent__cancel"
            onClick={() => answerSwitchConsent(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wallet-switch-consent__continue"
            ref={continueRef}
            onClick={() => answerSwitchConsent(true)}
          >
            Continue
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export default WalletSwitchConsent
