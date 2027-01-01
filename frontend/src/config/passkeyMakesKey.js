/**
 * Do NEW passkey accounts get an encryption key that their passkey makes (B-040)?
 *
 * Off unless the build sets `VITE_PASSKEY_MAKES_KEY_ENABLED=true`, until the device protocol in
 * docs/runbooks/native-release-operations.md has passed. It decides nothing else: a passkey that
 * already has the mark keeps making its key when this is off, or its member would be locked out.
 *
 * Read at call time. The window flag is for Cypress, and is compiled out of a production build.
 */
export function passkeyMakesKey() {
  if (import.meta.env.DEV && globalThis.window?.__fwPasskeyMakesKey__ === true) return true
  return String(import.meta.env.VITE_PASSKEY_MAKES_KEY_ENABLED || '').trim().toLowerCase() === 'true'
}
