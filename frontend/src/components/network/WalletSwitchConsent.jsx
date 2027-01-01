import { useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import {
  answerSwitchConsent,
  getSwitchConsentRequest,
  subscribeSwitchConsent,
} from '../../lib/network/switchConsent'
import WalletRpcDisclosure from './WalletRpcDisclosure'
import './WalletSwitchConsent.css'

// The dialog sits over other modals and sheets, which close on an outside press or on Escape.
const keep = (event) => event.stopPropagation()

/**
 * The question asked before a wallet is handed a public host (spec 128). Mounted once, in App,
 * above every modal; renders nothing until a switch needs it.
 */
function WalletSwitchConsent() {
  const chainId = useSyncExternalStore(subscribeSwitchConsent, getSwitchConsentRequest)
  const continueRef = useRef(null)

  useEffect(() => {
    if (chainId !== null) continueRef.current?.focus()
  }, [chainId])

  if (chainId === null) return null

  return createPortal(
    <div
      className="wallet-switch-consent"
      onClick={keep}
      onMouseDown={keep}
      onTouchStart={keep}
      onPointerDown={keep}
      onKeyDown={(event) => {
        keep(event)
        if (event.key === 'Escape') answerSwitchConsent(false)
      }}
    >
      <div
        className="wallet-switch-consent__panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="wallet-switch-consent-title"
        aria-describedby="wallet-switch-consent-body"
      >
        <h2 id="wallet-switch-consent-title">Switch your wallet&rsquo;s network</h2>
        <p id="wallet-switch-consent-body">
          <WalletRpcDisclosure chainId={chainId} />
        </p>
        <div className="wallet-switch-consent__actions">
          <button type="button" onClick={() => answerSwitchConsent(false)}>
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
