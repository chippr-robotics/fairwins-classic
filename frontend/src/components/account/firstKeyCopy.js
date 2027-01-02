/**
 * What the "create a new encryption key" sheet says a key has been used for.
 *
 * It names only what this build offers: a tenant with no Bitcoin or no wagers is not told about
 * a wallet or a wager it cannot reach. Backup is always offered.
 */
export function firstKeyWarning({ bitcoin, wagers }) {
  const uses = [bitcoin && 'Bitcoin', 'backup', wagers && 'private wagers'].filter(Boolean)
  const list = uses.length > 1 ? `${uses.slice(0, -1).join(', ')} or ${uses.at(-1)}` : uses[0]
  const loss = bitcoin ? 'opens a different, empty Bitcoin wallet and cannot' : 'cannot'
  return `If you have used ${list} with this account before, restore your key under Encryption key phrase, or go back to that device or browser. A new key ${loss} read your earlier data.`
}
