/** Told when a browser starts using the passkey's own key because it fits what is published (B-040). */
const listeners = new Set()

export function onPasskeyKeyUsed(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** @param {{seedId: string}} about the key's public name, never the key */
export function announcePasskeyKeyUsed(about) {
  for (const listener of [...listeners]) listener(about)
}
