/**
 * Spec 128 (FR-010): turning Trezor on for this device. Trezor signs through Trezor's own website,
 * so an edition offers it only once the member has read that and agreed. Rendered in Protect ▸ Off
 * chain, with or without a connected wallet, because the choice belongs to the device. Renders
 * nothing where Trezor needs no opt-in (the default tenant).
 */
import { useState, useSyncExternalStore } from 'react'
import {
  TREZOR_DISCLOSURE,
  isTrezorOn,
  setTrezorOn,
  subscribeTrezor,
  trezorNeedsOptIn,
} from '../../lib/hardware/trezorOptIn'

export default function TrezorSetting() {
  const on = useSyncExternalStore(subscribeTrezor, isTrezorOn)
  const [notSaved, setNotSaved] = useState(false)
  if (!trezorNeedsOptIn()) return null

  return (
    <div className="hw-trezor-setting" data-testid="hw-trezor-setting">
      <label className="hw-trezor-setting__label">
        <input
          type="checkbox"
          checked={on}
          onChange={() => setNotSaved(!setTrezorOn(!on))}
          aria-describedby="hw-trezor-disclosure"
          data-testid="hw-trezor-toggle"
        />
        Use a Trezor on this device
      </label>
      <p id="hw-trezor-disclosure" className="hw-trezor-setting__note">
        Off by default. {TREZOR_DISCLOSURE}
      </p>
      {notSaved && (
        <p role="alert" className="hw-error">
          This browser did not save the setting, so Trezor is still {on ? 'on' : 'off'}.
        </p>
      )}
    </div>
  )
}
