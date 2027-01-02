import { describe, it, expect } from 'vitest'
import { firstKeyWarning } from '../components/account/firstKeyCopy'

describe('the new-key warning names only what the build offers', () => {
  it('reads as it always has where Bitcoin and wagers are offered', () => {
    expect(firstKeyWarning({ bitcoin: true, wagers: true })).toBe(
      'If you have used Bitcoin, backup or private wagers with this account before, restore your key under Encryption key phrase, or go back to that device or browser. A new key opens a different, empty Bitcoin wallet and cannot read your earlier data.',
    )
  })

  it('names no wager where none is offered', () => {
    const text = firstKeyWarning({ bitcoin: true, wagers: false })
    expect(text).toMatch(/^If you have used Bitcoin or backup with this account before/)
    expect(text).not.toMatch(/wager/i)
  })

  it('names no Bitcoin wallet where Bitcoin is not offered', () => {
    expect(firstKeyWarning({ bitcoin: false, wagers: false })).toBe(
      'If you have used backup with this account before, restore your key under Encryption key phrase, or go back to that device or browser. A new key cannot read your earlier data.',
    )
    expect(firstKeyWarning({ bitcoin: false, wagers: true })).toMatch(/^If you have used backup or private wagers with/)
  })
})
