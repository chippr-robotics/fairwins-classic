import { useEffect } from 'react'
import { useNotification } from '../../hooks/useUI'
import { onPasskeyKeyUsed } from '../../lib/passkey/passkeyKeyEvents'
import { keyName } from '../../lib/passkey/keyName'

/**
 * Says so when a browser starts using the key the member's passkey makes (B-040). A published key or
 * backup fits it, but a switch on another device can leave no trace, and only the member knows of one.
 */
export default function PasskeyKeyNotice() {
  const { showNotification } = useNotification()
  useEffect(
    () =>
      onPasskeyKeyUsed(({ seedId }) =>
        showNotification(
          `This browser now uses the encryption key your passkey makes, ${keyName(seedId)}. If you switched to another ` +
            'key on a different device, restore that one under Recovery ▸ Encryption key phrase.',
          'info',
          0
        )
      ),
    [showNotification]
  )
  return null
}
