/**
 * What a wager's terms hold once they are decrypted.
 *
 * Whoever created the wager chose every byte, and decryption only proves which key sealed them. So
 * each place that decrypts terms passes the result through `readTermsBody`, and the screens read
 * what it returns: text is text, and nothing else gets through.
 *
 * Pure: no configuration, no network, no storage.
 */

export const TERMS_UNREADABLE_TEXT = 'These terms could not be read. What the wager stores is not in a form this app understands.'

/** The longest text shown, in UTF-16 units. The forms accept at most 280, and a file can hold megabytes. */
export const MAX_TERMS_TEXT_LENGTH = 2000
export const SHORTENED_MARK = '… [Shortened: the full text is longer than this app shows.]'

/** The terms opened, and are not terms. Its message is what the member is told. */
export class TermsUnreadableError extends Error {
  constructor() {
    super(TERMS_UNREADABLE_TEXT)
    this.name = 'TermsUnreadableError'
  }
}

/** `value` bounded for display, or `undefined` when it is not text. */
export function displayText(value) {
  if (typeof value !== 'string') return undefined
  if (value.length <= MAX_TERMS_TEXT_LENGTH) return value
  const cut = value.slice(0, MAX_TERMS_TEXT_LENGTH)
  // Never end on half of a character that takes two units.
  return cut.replace(/[\uD800-\uDBFF]$/, '') + SHORTENED_MARK
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** The market block of an oracle-settled challenge. A field of the wrong type is dropped. */
function readOracle(oracle) {
  if (!isObject(oracle)) return null
  const outcomes = Array.isArray(oracle.outcomes) ? oracle.outcomes.slice(0, 2).map(displayText) : []
  return {
    source: displayText(oracle.source) ?? null,
    conditionId: displayText(oracle.conditionId) ?? null,
    question: displayText(oracle.question) ?? null,
    outcomes: outcomes.length === 2 && outcomes.every(Boolean) ? outcomes : null,
    creatorSide: oracle.creatorSide === 0 || oracle.creatorSide === 1 ? oracle.creatorSide : null,
    endDate: displayText(oracle.endDate) ?? null,
    // It becomes part of a link, so only what a market's own slug is made of.
    slug: typeof oracle.slug === 'string' && /^[\w-]{1,200}$/.test(oracle.slug) ? oracle.slug : null,
  }
}

/**
 * The terms in `plaintext`, which is what an envelope decrypted to: parsed JSON, or the text itself
 * when it was not JSON. Returns `{ description, name?, question?, terms?, oracle? }`, all text
 * bounded for display. Throws `TermsUnreadableError` when there is no description to show.
 */
export function readTermsBody(plaintext) {
  if (typeof plaintext === 'string') return { description: displayText(plaintext) }
  if (!isObject(plaintext)) throw new TermsUnreadableError()

  const body = {}
  for (const field of ['name', 'question', 'terms']) {
    const text = displayText(plaintext[field])
    if (text) body[field] = text
  }
  // Older wagers named the description differently. One that is present and not text is not replaced.
  const description = plaintext.description === undefined
    ? [plaintext.text, plaintext.title, body.name, body.question, body.terms].map(displayText).find(Boolean)
    : displayText(plaintext.description)
  if (description === undefined) throw new TermsUnreadableError()

  const oracle = readOracle(plaintext.oracle)
  return { ...body, description, ...(oracle ? { oracle } : {}) }
}

/** Whether `value` has the shape of sealed terms, in any version or algorithm. */
export function isEnvelopeShaped(value) {
  return isObject(value) && 'version' in value && 'algorithm' in value && 'content' in value
}
