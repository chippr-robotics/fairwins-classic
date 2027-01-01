// What an on-chain reference is, for every screen. Sealed terms that cannot be opened are never
// `plain`: plain text is shown to a member as the terms they are agreeing to.
import { describe, expect, it } from 'vitest'
import { x25519 } from '@noble/curves/ed25519.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import { encryptEnvelope, encryptEnvelopeCode } from '../utils/crypto/envelopeEncryption'
import { encodeInlineEnvelope } from '../utils/crypto/inlineEnvelope'
import { readTermsReference } from '../utils/termsReference'

const envelope = encryptEnvelope(
  { description: 'x' }, [{ address: `0x${'1'.repeat(40)}`, publicKey: x25519.getPublicKey(randomBytes(32)) }], 2,
)
const code = encryptEnvelopeCode({ description: 'x' }, randomBytes(32))
const INLINE = encodeInlineEnvelope(envelope)
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'

describe('readTermsReference', () => {
  it.each([
    ['inline terms', INLINE, { kind: 'envelope', envelope, inline: true }],
    ['a JSON envelope', JSON.stringify(envelope), { kind: 'envelope', envelope, inline: false }],
    ['a code-keyed JSON envelope', JSON.stringify(code), { kind: 'envelope', envelope: code, inline: false }],
    ['an IPFS reference', `encrypted:ipfs://${CID}`, { kind: 'ipfs', cid: CID }],
  ])('%s can be opened', (_label, reference, expected) => {
    expect(readTermsReference(reference)).toEqual(expected)
  })

  it.each([
    ['inline terms that do not decode', `${INLINE}AAAA`],
    ['a later inline version', 'encrypted:inline:v2:AAAA'],
    ['another sealed form', 'encrypted:somethingelse'],
    ['an IPFS reference that names nothing', 'encrypted:ipfs://nowhere'],
    ['a JSON envelope in an unknown algorithm', JSON.stringify({ ...envelope, algorithm: 'mlkem1024-aes' })],
    ['a JSON envelope with no readers', JSON.stringify({ ...envelope, keys: undefined })],
    ['a JSON envelope with empty content', JSON.stringify({ ...envelope, content: null })],
  ])('%s is unreadable, not text', (_label, reference) => {
    expect(readTermsReference(reference)).toEqual({ kind: 'unreadable' })
  })

  it.each([
    ['a description', 'Rain on Friday'],
    ['a description that mentions it', 'The letter stays encrypted: nobody opens it before Friday'],
    ['JSON that is not an envelope', '{"version":1,"algorithm":"guess"}'],
    ['a JSON list', '[1,2]'],
    ['nothing', ''],
    ['no value', undefined],
  ])('%s is plain', (_label, reference) => {
    expect(readTermsReference(reference)).toEqual({ kind: 'plain' })
  })
})
