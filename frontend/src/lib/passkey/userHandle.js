/**
 * The mark in WebAuthn `user.id` that says how a passkey relates to its account's encryption key (B-040).
 *
 *   bytes  field
 *   4      magic "FWPK"
 *   1      version (1)
 *   1      kind: 1 = the account's first passkey, whose own secret makes the key (passkeyKey.js)
 *                2 = added to such an account later: it never makes a key, not even a random one
 *   2      reserved, zero
 *   16     random
 *
 * The provider returns it as `userHandle` on every device, so a browser that has never seen this
 * account still learns not to make a second key. It is not secret and not signed: it only ever says
 * that a passkey MAY make its key, never that it is this account's (passkeyKey.js checks that).
 *
 * Every other passkey has 16 random bytes here, and is unmarked. The layout is PERMANENT: passkeys
 * keep it for life. A mark this version cannot read is `unsupported`, and then no key is made at all.
 */
export const PASSKEY_KINDS = Object.freeze({ FIRST: 1, ADDED: 2 })
export const UNSUPPORTED = 'unsupported'

const MAGIC = [0x46, 0x57, 0x50, 0x4b]
const VERSION = 1
const RANDOM_BYTES = 16
const HEADER_BYTES = 8

/** @param {number} [kind] none: 16 random bytes, as for every passkey before B-040 */
export function makeUserHandle(kind) {
  const random = crypto.getRandomValues(new Uint8Array(RANDOM_BYTES))
  if (kind === undefined) return random
  if (!Object.values(PASSKEY_KINDS).includes(kind)) throw new Error('makeUserHandle: unknown kind')
  return Uint8Array.from([...MAGIC, VERSION, kind, 0, 0, ...random])
}

/** @param {Uint8Array|null} bytes @returns {null|1|2|'unsupported'} `null`: unmarked */
export function readUserHandle(bytes) {
  if (!bytes || bytes.length < HEADER_BYTES || !MAGIC.every((b, i) => bytes[i] === b)) return null
  const [version, kind, ...reserved] = bytes.slice(MAGIC.length, HEADER_BYTES)
  const known =
    bytes.length === HEADER_BYTES + RANDOM_BYTES &&
    version === VERSION &&
    Object.values(PASSKEY_KINDS).includes(kind) &&
    reserved.every((b) => b === 0)
  return known ? kind : UNSUPPORTED
}
