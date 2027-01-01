// Spec 128 — terms carried in the on-chain reference. The bytes are permanent, so the layout is
// pinned by fixed vectors as well as by round trips.
import { describe, expect, it } from 'vitest'
import { x25519 } from '@noble/curves/ed25519.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import {
  addRecipient, decryptEnvelope, decryptEnvelopeCode, deriveXWingKeyPairFromSeed,
  encryptEnvelope, encryptEnvelopeCode, encryptEnvelopeXWing,
} from '../../utils/crypto/envelopeEncryption'
import { getCurrentDocument } from '../../utils/legalDocs'
import {
  codeReferenceLength, decodeInlineReference, encodeInlineEnvelope, InlineTermsError, isInlineReference,
  MAX_INLINE_DESCRIPTION_BYTES, MAX_INLINE_REFERENCE_LENGTH, utf8ByteLength,
} from '../../utils/crypto/inlineEnvelope'
import { parseEncryptedIpfsReference } from '../../utils/ipfsService'

const PREFIX = 'encrypted:inline:v1:'
const doc = getCurrentDocument('terms')
const TERMS = { id: doc.id, hash: doc.hash }
const people = (count) => Array.from({ length: count }, (_, i) => {
  const privateKey = randomBytes(32)
  return { address: `0x${String(i + 1).repeat(40)}`, privateKey, publicKey: x25519.getPublicKey(privateKey) }
})
const bytesOf = (ref) => Uint8Array.from(Buffer.from(ref.slice(PREFIX.length), 'base64url'))
const refOf = (bytes) => PREFIX + Buffer.from(bytes).toString('base64url')

// Fixed bytes, not ciphertext: what is pinned is where each field goes.
const h = (pair, size) => pair.repeat(size)
const HASH = h('ab', 32)
const CODE_FIXTURE = {
  version: 'code-1.0', algorithm: 'code-xchacha20poly1305', mode: 'code',
  termsVersion: { id: `terms@${HASH.slice(0, 16)}`, hash: HASH },
  content: { nonce: h('11', 24), ciphertext: h('22', 18) },
}
const X25519_FIXTURE = {
  version: '1.0', algorithm: 'x25519-chacha20poly1305', signingVersion: 2,
  content: { nonce: h('33', 12), ciphertext: h('44', 17) },
  keys: [{ address: `0x${h('55', 20)}`, ephemeralPublicKey: h('66', 32), nonce: h('77', 12), wrappedKey: h('88', 48) }],
}
const CODE_HEX = `0101${HASH}${h('11', 24)}0012${h('22', 18)}`
const X25519_HEX = `02000201${h('55', 20)}${h('66', 32)}${h('77', 12)}${h('88', 48)}${h('33', 12)}0011${h('44', 17)}`

describe('fixed vectors', () => {
  it.each([
    ['code', CODE_FIXTURE, CODE_HEX],
    ['x25519', X25519_FIXTURE, X25519_HEX],
  ])('%s', (_kind, envelope, hex) => {
    const reference = refOf(Buffer.from(hex, 'hex'))
    expect(encodeInlineEnvelope(envelope)).toBe(reference)
    expect(decodeInlineReference(reference)).toEqual(envelope)
  })

  it('the code vector, as the string a wager stores', () => {
    expect(encodeInlineEnvelope(CODE_FIXTURE)).toBe('encrypted:inline:v1:AQGrq6urq6urq6urq6urq6urq6urq6urq6urq6urq6urqxEREREREREREREREREREREREREREREREQASIiIiIiIiIiIiIiIiIiIiIiIi')
  })
})

describe('round trip through the real ciphers', () => {
  const texts = ['', 'Rain in Leeds on Friday', 'Café, 雨, 🎲 and "quotes"\n', 'a'.repeat(280), '🎲'.repeat(70), '"'.repeat(280)]

  it.each(texts)('code-keyed: %j', (description) => {
    const key = randomBytes(32)
    const envelope = encryptEnvelopeCode({ description }, key, TERMS)
    const back = decodeInlineReference(encodeInlineEnvelope(envelope))
    expect(back).toEqual(envelope)
    expect(decryptEnvelopeCode(back, key)).toEqual({ description })
  })

  it.each([1, 2, 3].flatMap((count) => texts.map((text) => [count, text])))('x25519 for %i readers: %j', (count, description) => {
    const readers = people(count)
    const envelope = encryptEnvelope({ description }, readers, 2, TERMS)
    const back = decodeInlineReference(encodeInlineEnvelope(envelope))
    expect(back).toEqual(envelope)
    for (const { address, privateKey } of readers) {
      expect(decryptEnvelope(back, address, privateKey)).toEqual({ description })
    }
  })

  it('a reader added afterwards, as the create form adds an arbitrator', () => {
    const [creator, arbitrator] = people(2)
    const sealed = encryptEnvelope({ description: 'x' }, [creator], 2, TERMS)
    const envelope = addRecipient(sealed, creator.address, creator.privateKey, arbitrator)
    const back = decodeInlineReference(encodeInlineEnvelope(envelope))
    expect(decryptEnvelope(back, arbitrator.address, arbitrator.privateKey)).toEqual({ description: 'x' })
  })

  it('the longest text a member may write always fits, whatever it is made of', () => {
    const worst = encodeInlineEnvelope(encryptEnvelope({ description: '"'.repeat(MAX_INLINE_DESCRIPTION_BYTES) }, people(3), 2, TERMS))
    expect(worst.length).toBeLessThanOrEqual(MAX_INLINE_REFERENCE_LENGTH)
  })
})

describe('what it refuses to write', () => {
  it('a post-quantum envelope, by name', () => {
    const readers = people(2).map(({ address }) => ({ address, publicKey: deriveXWingKeyPairFromSeed(randomBytes(32)).publicKey }))
    const envelope = encryptEnvelopeXWing({ description: 'x' }, readers, 2, TERMS)
    expect(() => encodeInlineEnvelope(envelope)).toThrow(/xwing-chacha20poly1305 envelope cannot be stored/)
  })

  it('a reference over the ceiling', () => {
    const at = (size) => encryptEnvelopeCode({ description: 'a'.repeat(size) }, randomBytes(32))
    expect(() => encodeInlineEnvelope(at(5000))).toThrow(/too long to store/)
  })

  it.each([
    ['an unknown field', { ...CODE_FIXTURE, note: 'x' }],
    ['a terms id that is not its hash', { ...CODE_FIXTURE, termsVersion: { id: 'terms@other', hash: HASH } }],
    ['an upper-case hash, whose text is authenticated', { ...CODE_FIXTURE, termsVersion: { id: 'terms@ABAB', hash: HASH.toUpperCase() } }],
    ['plain text', { description: 'x' }],
    ['nothing', null],
  ])('%s', (_label, envelope) => {
    expect(() => encodeInlineEnvelope(envelope)).toThrow(InlineTermsError)
  })
})

describe('strict decoding', () => {
  const good = encodeInlineEnvelope(CODE_FIXTURE)
  const bytes = bytesOf(good)
  const changed = (at, value) => refOf(Uint8Array.from(bytes, (b, i) => (i === at ? value : b)))

  it.each([
    ['another version', good.replace(':v1:', ':v2:')],
    ['no body', PREFIX],
    ['a trailing byte', refOf([...bytes, 0])],
    ['a missing byte', refOf(bytes.slice(0, -1))],
    ['an unknown kind', refOf(Buffer.from(`03${X25519_HEX.slice(2)}`, 'hex'))],
    ['an unknown flag', changed(1, 3)],
    ['a length longer than what follows', changed(2 + 32 + 24 + 1, 19)],
    ['a length shorter than what follows', changed(2 + 32 + 24 + 1, 17)],
    ['a ciphertext shorter than its tag', refOf([1, 0, ...new Uint8Array(24), 0, 15, ...new Uint8Array(15)])],
    ['no readers', refOf([2, 0, 2, 0, ...new Uint8Array(12), 0, 16, ...new Uint8Array(16)])],
    ['padding', `${good}=`],
    ['a space', `${good} `],
    ['standard base64', good.replace('_', '/').concat('+')],
    ['over the ceiling', refOf([1, 0, ...new Uint8Array(24), 8, 0, ...new Uint8Array(2048)])],
    ['not a string', 7],
  ])('%s', (_label, reference) => {
    expect(() => decodeInlineReference(reference)).toThrow(InlineTermsError)
  })

  it('unused trailing bits, so one envelope has one reference', () => {
    // 46 bytes leave four spare bits in the last character.
    const reference = refOf([1, 0, ...new Uint8Array(24), 0, 18, ...new Uint8Array(18)])
    expect(() => decodeInlineReference(reference)).not.toThrow()
    expect(reference.endsWith('A')).toBe(true)
    expect(() => decodeInlineReference(`${reference.slice(0, -1)}B`)).toThrow(/canonical/)
  })
})

describe('it cannot be taken for anything else', () => {
  const reference = encodeInlineEnvelope(CODE_FIXTURE)
  it('is not an IPFS reference, and an IPFS reference is not inline', () => {
    expect(parseEncryptedIpfsReference(reference)).toEqual({ isIpfs: false, cid: null })
    expect(isInlineReference(reference)).toBe(true)
    for (const other of ['encrypted:ipfs://bafy', 'ipfs://bafy', 'encrypted: inline', '', null]) expect(isInlineReference(other)).toBe(false)
  })
  it('counts bytes, not characters', () => {
    expect(utf8ByteLength('é🎲')).toBe(6)
  })
})

describe('codeReferenceLength', () => {
  it.each([2, 3, 4, 280, 959])('is the length written for %i bytes of terms', (size) => {
    const terms = 'x'.repeat(size)
    const envelope = encryptEnvelopeCode(terms, randomBytes(32), { id: `terms@${'ab'.repeat(8)}`, hash: 'ab'.repeat(32) })
    expect(codeReferenceLength(size)).toBe(encodeInlineEnvelope(envelope).length)
  })
  it('ends where the ceiling does', () => {
    expect(codeReferenceLength(959)).toBe(MAX_INLINE_REFERENCE_LENGTH)
    expect(codeReferenceLength(960)).toBeGreaterThan(MAX_INLINE_REFERENCE_LENGTH)
  })
})
