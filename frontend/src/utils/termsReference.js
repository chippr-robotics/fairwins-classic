/**
 * What a wager's on-chain `metadataUri` is.
 *
 * Every screen that turns one into terms asks `readTermsReference`, so a new place to keep them is
 * added once. Reading does not depend on the tenant or on what this deployment can write: a wager
 * is read by whoever opens it.
 */
import { isCodeEnvelope, isEncryptedEnvelope } from './crypto/envelopeEncryption'
import { decodeInlineReference, isInlineReference } from './crypto/inlineEnvelope'
import { parseEncryptedIpfsReference } from './ipfsService'
import { isEnvelopeShaped } from './termsBody'

/**
 * Never throws and makes no request. Also takes the description an older wager put on chain.
 *
 *   { kind: 'envelope', envelope, inline }  the sealed terms themselves
 *   { kind: 'ipfs', cid }                   sealed terms to fetch
 *   { kind: 'unreadable' }                  sealed terms in a form this app cannot open
 *   { kind: 'plain' }                       text, or nothing
 *
 * `inline` marks the packed on-chain form, as against an older wager's JSON. Anything that says it
 * is sealed is never `plain`: plain text is shown as the terms a member is agreeing to.
 */
export function readTermsReference(reference) {
  if (typeof reference !== 'string' || !reference) return { kind: 'plain' }
  if (isInlineReference(reference)) {
    try {
      return { kind: 'envelope', envelope: decodeInlineReference(reference), inline: true }
    } catch {
      return { kind: 'unreadable' }
    }
  }
  const { isIpfs, cid } = parseEncryptedIpfsReference(reference)
  if (isIpfs && cid) return { kind: 'ipfs', cid }
  if (reference.startsWith('encrypted:')) return { kind: 'unreadable' }
  try {
    const parsed = JSON.parse(reference)
    if (isEncryptedEnvelope(parsed) || isCodeEnvelope(parsed)) return { kind: 'envelope', envelope: parsed, inline: false }
    if (isEnvelopeShaped(parsed)) return { kind: 'unreadable' }
  } catch {
    // Not JSON: a plain description.
  }
  return { kind: 'plain' }
}
