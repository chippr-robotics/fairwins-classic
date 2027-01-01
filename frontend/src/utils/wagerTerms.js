/**
 * Where a new wager's terms are put. Reading them is `termsReference.js`, and does not depend on this.
 */
import { wagerTermsStorage } from '../config/externalServices'
import {
  codeReferenceLength, encodeInlineEnvelope, InlineTermsError,
  MAX_INLINE_DESCRIPTION_BYTES, MAX_INLINE_REFERENCE_LENGTH, utf8ByteLength,
} from './crypto/inlineEnvelope'
import { buildEncryptedIpfsReference, uploadEncryptedEnvelope } from './ipfsService'

/** Why `description`, which a member typed, cannot be stored on the network, or `null`. */
export function inlineTermsProblem(description) {
  const size = utf8ByteLength(description)
  if (size <= MAX_INLINE_DESCRIPTION_BYTES) return null
  const over = size - MAX_INLINE_DESCRIPTION_BYTES
  return `Shorten this by ${over} ${over === 1 ? 'byte' : 'bytes'}. ` +
    `Terms are stored on the network here, where they are limited to ${MAX_INLINE_DESCRIPTION_BYTES} bytes.`
}

/**
 * Why an oracle-settled challenge's terms cannot be stored on the network, or `null`. The app wrote
 * all of `body` from the market, so the only limit is what one reference holds, and the only way
 * out is another market.
 */
export function inlineMarketProblem(body) {
  if (codeReferenceLength(utf8ByteLength(JSON.stringify(body))) <= MAX_INLINE_REFERENCE_LENGTH) return null
  return 'This market’s details are too long to store on the network in this copy of the app. Choose another market.'
}

export function assertInlineTerms(problem) {
  if (problem) throw new InlineTermsError(problem)
}

/** Put a sealed envelope where this deployment keeps terms. Returns `{ reference, ipfsCid }`. */
export async function storeWagerTerms(envelope, options) {
  if (wagerTermsStorage() === 'inline') return { reference: encodeInlineEnvelope(envelope), ipfsCid: null }
  const { cid } = await uploadEncryptedEnvelope(envelope, options)
  return { reference: buildEncryptedIpfsReference(cid), ipfsCid: cid }
}
