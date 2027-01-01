// The creator of a wager chose every byte of its decrypted terms, so their shape is checked once,
// here, before any screen reads them.
import { describe, expect, it } from 'vitest'
import {
  displayText, isEnvelopeShaped, MAX_TERMS_TEXT_LENGTH, readTermsBody, SHORTENED_MARK, TermsUnreadableError,
} from '../utils/termsBody'
import { getMarketDisplayTitle } from '../lib/wagers/displayTitle'
import { getMarketDescription } from '../components/fairwins/marketHelpers'

describe('readTermsBody', () => {
  it.each([
    ['an object', { description: { a: 1 } }],
    ['a list', { description: ['a'] }],
    ['a number', { description: 7 }],
    ['null', { description: null }],
    ['an object, with a good name beside it', { name: 'Rain', description: {} }],
    ['missing, with nothing else', { createdAt: 'now' }],
  ])('refuses a description that is %s', (_label, body) => {
    expect(() => readTermsBody(body)).toThrow(TermsUnreadableError)
  })

  it.each([null, 7, true, [['a']], undefined])('refuses a body that is %o', (body) => {
    expect(() => readTermsBody(body)).toThrow(TermsUnreadableError)
  })

  it('takes text that is not JSON as the description', () => {
    expect(readTermsBody('Rain on Friday')).toEqual({ description: 'Rain on Friday' })
  })

  it('keeps older names for the description, and drops what it does not know', () => {
    expect(readTermsBody({ name: 'Rain', attributes: [{}], creator: {} })).toEqual({ name: 'Rain', description: 'Rain' })
    expect(readTermsBody({ text: 'Rain' })).toEqual({ description: 'Rain' })
    expect(readTermsBody({ name: {}, question: 4, terms: [], description: 'Rain' })).toEqual({ description: 'Rain' })
  })

  it('shortens a 2 MB description, says so, and never splits a character', () => {
    const { description } = readTermsBody({ description: 'a'.repeat(2 * 1024 * 1024) })
    expect(description).toBe('a'.repeat(MAX_TERMS_TEXT_LENGTH) + SHORTENED_MARK)
    expect(displayText('a'.repeat(MAX_TERMS_TEXT_LENGTH))).not.toContain(SHORTENED_MARK)
    expect(displayText(`${'a'.repeat(MAX_TERMS_TEXT_LENGTH - 1)}🎲`)).toBe('a'.repeat(MAX_TERMS_TEXT_LENGTH - 1) + SHORTENED_MARK)
  })

  it('checks each field of the market block', () => {
    const good = {
      source: 'polymarket', conditionId: '0xc0', question: 'Rain?', outcomes: ['Yes', 'No'], creatorSide: 1, endDate: '2027-02-01', slug: 'rain-on-friday',
    }
    expect(readTermsBody({ description: 'x', oracle: good }).oracle).toEqual(good)
    const none = { source: null, conditionId: null, question: null, outcomes: null, creatorSide: null, endDate: null, slug: null }
    expect(readTermsBody({
      description: 'x',
      oracle: { source: 1, conditionId: {}, question: { a: 1 }, outcomes: ['Yes', {}], creatorSide: '1', endDate: 5, slug: '../login?next=x', extra: 1 },
    }).oracle).toEqual(none)
    expect(readTermsBody({ description: 'x', oracle: ['Rain?'] })).toEqual({ description: 'x' })
  })
})

describe('around it', () => {
  it('knows a sealed document by its shape, whatever sealed it', () => {
    expect(isEnvelopeShaped({ version: '9', algorithm: 'new', content: {} })).toBe(true)
    for (const value of [null, [], 'x', { version: 1, content: {} }]) expect(isEnvelopeShaped(value)).toBe(false)
  })

  // A fetched file is merged in as `metadata` before it is opened, so its own fields reach the title.
  it.each([['My Wagers', getMarketDisplayTitle], ['the shared helper', getMarketDescription]])('%s titles a wager with text only', (_label, title) => {
    const market = { marketType: 'friend', description: 'Rain', canView: true, metadata: { name: { a: 1 }, description: [2], question: 3 } }
    expect(title(market)).toBe('Rain')
  })
})
