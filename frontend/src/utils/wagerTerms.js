/**
 * Where a wager's terms are, and where new ones are put.
 *
 * Every screen that turns an on-chain `metadataUri` into terms asks `readTermsReference`, so a new
 * place to keep them is added once. Reading does not depend on the tenant or on what this
 * deployment can write: a wager is read by whoever opens it.
 */
import { wagerTermsStorage } from '../config/externalServices'
import { isCodeEnvelope, isEncryptedEnvelope } from './crypto/envelopeEncryption'
import {
  decodeInlineReference, encodeInlineEnvelope, InlineTermsError, isInlineReference,
  MAX_INLINE_DESCRIPTION_BYTES, utf8ByteLength,
} from './crypto/inlineEnvelope'
import { buildEncryptedIpfsReference, parseEncryptedIpfsReference, uploadEncryptedEnvelope } from './ipfsService'

export const TERMS_UNREADABLE_TEXT = 'These terms could not be read. What the wager stores is not in a form this app understands.'

/**
 * What an on-chain reference (or the description an older wager put there) is. Never throws and
 * makes no request.
 *
 *   { kind: 'envelope', envelope, inline }  the sealed terms themselves
 *   { kind: 'ipfs', cid }                   sealed terms to fetch
 *   { kind: 'unreadable', inline: true }    says it carries sealed terms, and they cannot be decoded
 *   { kind: 'plain' }                       text, or nothing
 *
 * `inline` marks the packed on-chain form, as against an older wager's JSON.
 */
export function readTermsReference(reference) {
  if (typeof reference !== 'string' || !reference) return { kind: 'plain' }
  if (isInlineReference(reference)) {
    try {
      return { kind: 'envelope', envelope: decodeInlineReference(reference), inline: true }
    } catch {
      return { kind: 'unreadable', inline: true }
    }
  }
  const { isIpfs, cid } = parseEncryptedIpfsReference(reference)
  if (isIpfs && cid) return { kind: 'ipfs', cid }
  try {
    const parsed = JSON.parse(reference)
    if (isEncryptedEnvelope(parsed) || isCodeEnvelope(parsed)) return { kind: 'envelope', envelope: parsed, inline: false }
  } catch {
    // Not JSON: a plain description.
  }
  return { kind: 'plain' }
}

/** Why `description` cannot be stored on the network, or `null`. */
export function inlineTermsProblem(description) {
  const size = utf8ByteLength(description)
  if (size <= MAX_INLINE_DESCRIPTION_BYTES) return null
  return `Shorten this by ${size - MAX_INLINE_DESCRIPTION_BYTES} bytes. ` +
    `Terms are stored on the network here, where they are limited to ${MAX_INLINE_DESCRIPTION_BYTES} bytes.`
}

export function assertInlineTerms(description) {
  const problem = inlineTermsProblem(description)
  if (problem) throw new InlineTermsError(problem)
}

/** Put a sealed envelope where this deployment keeps terms. Returns `{ reference, ipfsCid }`. */
export async function storeWagerTerms(envelope, options) {
  if (wagerTermsStorage() === 'inline') return { reference: encodeInlineEnvelope(envelope), ipfsCid: null }
  const { cid } = await uploadEncryptedEnvelope(envelope, options)
  return { reference: buildEncryptedIpfsReference(cid), ipfsCid: cid }
}
