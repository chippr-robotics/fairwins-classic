import ActionSheet from './ActionSheet'

/**
 * Asked on a device where nothing published shows which encryption key the account uses (B-040). The
 * passkey makes the same key everywhere, so this cannot make a second one. What we cannot see is that
 * the member switched to another key on another device, and only they can say.
 */
export default function PasskeyKeyQuestion({ open, onClose, onUse }) {
  return (
    <ActionSheet open={open} onClose={onClose} title="Use the key your passkey makes?">
      <p className="action-sheet__text">
        Your passkey makes the same encryption key on every device. We found no registered key and no backup that would
        show whether you still use that one.
      </p>
      <p className="action-sheet__text">
        If you switched to another key on a different device, restore that one under Encryption key phrase instead.
        Otherwise this browser opens a different Bitcoin wallet from the one you use.
      </p>
      <p className="action-sheet__text">
        Anyone who has this passkey can open your Bitcoin wallet and encrypted data. Removing the passkey from your
        account does not undo that.
      </p>
      <div className="key-actions">
        <button type="button" className="key-action-btn secondary" onClick={onClose}>
          I use another key
        </button>
        <button type="button" className="key-action-btn primary" onClick={onUse}>
          Use my passkey’s key
        </button>
      </div>
    </ActionSheet>
  )
}
