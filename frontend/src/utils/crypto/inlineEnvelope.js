/**
 * Encrypted wager terms carried in the on-chain reference itself.
 *
 * A deployment with no IPFS upload endpoint has nowhere to put the sealed envelope, so the envelope
 * IS the reference: `encrypted:inline:v1:` followed by unpadded base64url of the packed bytes. The
 * keys, ciphers and associated data are envelopeEncryption.js's own; only where the bytes live
 * differs. The bytes, in order, integers big-endian:
 *
 *   kind 1 (1 = four-word code, 2 = X25519) | flags 1 (bit 0: terms hash follows) | terms hash 32?
 *   X25519 only: signing version 1 | reader count 1 | per reader: address 20, ephemeral key 32,
 *                nonce 12, wrapped key 48
 *   content nonce (24 for a code, 12 for X25519) | ciphertext length 2 | ciphertext with its tag
 *
 * Wagers already created depend on this layout. Changing it means a new version prefix, never an
 * edit to v1.
 *
 * Pure: no configuration, no network, no storage.
 */

const INLINE_PREFIX = 'encrypted:inline:'
const V1_PREFIX = `${INLINE_PREFIX}v1:`

/** The longest description a member may seal inline, in UTF-8 bytes. */
export const MAX_INLINE_DESCRIPTION_BYTES = 280
/** The longest reference written or read, in characters. Bounds what a wager can cost to create. */
export const MAX_INLINE_REFERENCE_LENGTH = 1400

const KIND_CODE = 1
const KIND_X25519 = 2
const FLAG_TERMS = 1

const ADDRESS_BYTES = 20
const PUBLIC_KEY_BYTES = 32
const WRAP_NONCE_BYTES = 12
const WRAPPED_KEY_BYTES = 48
const HASH_BYTES = 32
const CODE_NONCE_BYTES = 24
const CONTENT_NONCE_BYTES = 12
const TAG_BYTES = 16

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** An inline reference that cannot be read, or an envelope that cannot be carried inline. */
export class InlineTermsError extends Error {
  constructor(message) {
    super(message)
    this.name = 'InlineTermsError'
  }
}

export const utf8ByteLength = (text) => new TextEncoder().encode(String(text ?? '')).length

/** Whether `reference` claims to be inline terms, of any version. Says nothing about validity. */
export function isInlineReference(reference) {
  return typeof reference === 'string' && reference.startsWith(INLINE_PREFIX)
}

function toBase64Url(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    const chars = Math.min(3, bytes.length - i) + 1
    for (let c = 0; c < chars; c += 1) out += ALPHABET[(n >> (18 - 6 * c)) & 63]
  }
  return out
}

/** Strict: unpadded, this alphabet only, and unused trailing bits must be zero. */
function fromBase64Url(text) {
  if (text.length % 4 === 1) throw new InlineTermsError('not base64url')
  const out = new Uint8Array(Math.floor((text.length * 3) / 4))
  let bits = 0
  let held = 0
  let at = 0
  for (const char of text) {
    const value = ALPHABET.indexOf(char)
    if (value < 0) throw new InlineTermsError('not base64url')
    bits = ((bits << 6) | value) & 0xffff
    held += 6
    if (held >= 8) {
      held -= 8
      out[at] = (bits >> held) & 0xff
      at += 1
    }
  }
  if (bits & ((1 << held) - 1)) throw new InlineTermsError('not canonical base64url')
  return out
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

/** `size` null accepts any whole number of bytes. Lowercase only: a hash's text is authenticated. */
function fromHex(value, size, field) {
  if (typeof value !== 'string' || !/^(?:[0-9a-f]{2})*$/.test(value) || (size !== null && value.length !== size * 2)) {
    throw new InlineTermsError(`${field} cannot be carried inline`)
  }
  return (value.match(/../g) ?? []).map((pair) => parseInt(pair, 16))
}

function byte(value, field) {
  if (!Number.isInteger(value) || value < 1 || value > 255) throw new InlineTermsError(`${field} cannot be carried inline`)
  return value
}

// legalDocs.js names a version after its hash, so the id is rebuilt instead of stored.
const termsVersionFor = (hash) => ({ id: `terms@${hash.slice(0, 16)}`, hash })

function sameValue(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every((key) => sameValue(a[key], b[key]))
}

/**
 * Pack a sealed envelope into a reference. Throws `InlineTermsError` for an envelope this format
 * does not carry. That includes a post-quantum (X-Wing) envelope: its keys are 1,200 bytes per
 * reader, and re-sealing it under a weaker key to make it fit is never done here.
 */
export function encodeInlineEnvelope(envelope) {
  const isCode = envelope?.algorithm === 'code-xchacha20poly1305'
  if (!isCode && envelope?.algorithm !== 'x25519-chacha20poly1305') {
    throw new InlineTermsError(`A ${envelope?.algorithm ?? 'plain'} envelope cannot be stored on the network.`)
  }
  const bytes = [isCode ? KIND_CODE : KIND_X25519, envelope.termsVersion ? FLAG_TERMS : 0]
  if (envelope.termsVersion) bytes.push(...fromHex(envelope.termsVersion.hash, HASH_BYTES, 'termsVersion'))
  if (!isCode) {
    bytes.push(byte(envelope.signingVersion, 'signingVersion'), byte(envelope.keys?.length, 'keys'))
    for (const key of envelope.keys) {
      bytes.push(
        ...fromHex(String(key.address).replace(/^0x/, ''), ADDRESS_BYTES, 'address'),
        ...fromHex(key.ephemeralPublicKey, PUBLIC_KEY_BYTES, 'ephemeralPublicKey'),
        ...fromHex(key.nonce, WRAP_NONCE_BYTES, 'nonce'),
        ...fromHex(key.wrappedKey, WRAPPED_KEY_BYTES, 'wrappedKey'),
      )
    }
  }
  const ciphertext = fromHex(envelope.content?.ciphertext, null, 'ciphertext')
  bytes.push(
    ...fromHex(envelope.content?.nonce, isCode ? CODE_NONCE_BYTES : CONTENT_NONCE_BYTES, 'nonce'),
    ciphertext.length >> 8, ciphertext.length & 0xff,
    ...ciphertext,
  )

  const reference = V1_PREFIX + toBase64Url(bytes)
  if (reference.length > MAX_INLINE_REFERENCE_LENGTH) {
    throw new InlineTermsError('These terms are too long to store on the network. Shorten the text.')
  }
  // Anything the layout has no room for would be lost for good, so read it back before it is used.
  if (!sameValue(decodeInlineReference(reference), envelope)) {
    throw new InlineTermsError('This envelope cannot be stored on the network without losing part of it.')
  }
  return reference
}

/**
 * The reference length of a code-keyed envelope over `plaintextBytes`, without sealing anything.
 * Counts the terms version as present, so it is never less than the length written.
 */
export function codeReferenceLength(plaintextBytes) {
  const bytes = 2 + HASH_BYTES + CODE_NONCE_BYTES + 2 + plaintextBytes + TAG_BYTES
  return V1_PREFIX.length + Math.ceil((bytes * 4) / 3)
}

/** The envelope a reference carries, exactly as it was sealed. Throws `InlineTermsError`. */
export function decodeInlineReference(reference) {
  if (typeof reference !== 'string' || !reference.startsWith(V1_PREFIX)) throw new InlineTermsError('unknown version')
  if (reference.length > MAX_INLINE_REFERENCE_LENGTH) throw new InlineTermsError('too long')
  const bytes = fromBase64Url(reference.slice(V1_PREFIX.length))
  let at = 0
  const take = (size) => {
    at += size
    return bytes.subarray(at - size, at)
  }

  const [kind, flags] = take(2)
  if (kind !== KIND_CODE && kind !== KIND_X25519) throw new InlineTermsError('unknown envelope kind')
  if (flags & ~FLAG_TERMS) throw new InlineTermsError('unknown flags')
  const isCode = kind === KIND_CODE
  const terms = flags & FLAG_TERMS ? { termsVersion: termsVersionFor(toHex(take(HASH_BYTES))) } : {}

  let signingVersion
  const keys = []
  if (!isCode) {
    const [version, count] = take(2)
    if (version === 0 || count === 0) throw new InlineTermsError('no readers')
    signingVersion = version
    for (let i = 0; i < count; i += 1) {
      keys.push({
        address: `0x${toHex(take(ADDRESS_BYTES))}`,
        ephemeralPublicKey: toHex(take(PUBLIC_KEY_BYTES)),
        nonce: toHex(take(WRAP_NONCE_BYTES)),
        wrappedKey: toHex(take(WRAPPED_KEY_BYTES)),
      })
    }
  }
  const nonce = toHex(take(isCode ? CODE_NONCE_BYTES : CONTENT_NONCE_BYTES))
  const [high, low] = take(2)
  const size = (high << 8) | low
  if (size < TAG_BYTES) throw new InlineTermsError('truncated')
  const content = { nonce, ciphertext: toHex(take(size)) }
  // Past the end as well as short of it: a field that ran out of bytes was cut short above.
  if (at !== bytes.length) throw new InlineTermsError('wrong length')

  return isCode
    ? { version: 'code-1.0', algorithm: 'code-xchacha20poly1305', mode: 'code', ...terms, content }
    : { version: '1.0', algorithm: 'x25519-chacha20poly1305', signingVersion, ...terms, content, keys }
}
