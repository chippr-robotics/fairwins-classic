import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// Mock the wallet so the hook is scoped to a controllable address.
let currentAddress = '0x1111111111111111111111111111111111111111'
vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ address: currentAddress }),
}))

import { useAddressBook } from '../../hooks/useAddressBook'

const ADDR = '0x2222222222222222222222222222222222222222'

describe('useAddressBook', () => {
  beforeEach(() => {
    localStorage.clear()
    currentAddress = '0x1111111111111111111111111111111111111111'
  })

  it('adds a contact and persists it across remount (FR-006)', () => {
    const { result, unmount } = renderHook(() => useAddressBook())
    act(() => {
      result.current.addContact({ nickname: 'Alex', addresses: [{ address: ADDR, chainId: 137 }] })
    })
    expect(result.current.contacts).toHaveLength(1)
    unmount()

    const { result: result2 } = renderHook(() => useAddressBook())
    expect(result2.current.contacts).toHaveLength(1)
    expect(result2.current.contacts[0].nickname).toBe('Alex')
  })

  it('isolates books per wallet (FR-009)', () => {
    const { result, rerender } = renderHook(() => useAddressBook())
    act(() => {
      result.current.addContact({ nickname: 'Alex', addresses: [{ address: ADDR, chainId: 137 }] })
    })
    expect(result.current.contacts).toHaveLength(1)

    // Switch wallet → different (empty) book.
    currentAddress = '0x3333333333333333333333333333333333333333'
    rerender()
    expect(result.current.contacts).toHaveLength(0)
  })

  it('finds saved addresses and searches', () => {
    const { result } = renderHook(() => useAddressBook())
    act(() => {
      result.current.addContact({ nickname: 'Alex', addresses: [{ address: ADDR, chainId: 137 }] })
    })
    expect(result.current.findByAddress(ADDR, 137)).not.toBeNull()
    expect(result.current.search('ale')).toHaveLength(1)
  })

  describe('saveContact: one edit, one write', () => {
    const OTHER = '0x4444444444444444444444444444444444444444'
    const THIRD = '0x5555555555555555555555555555555555555555'
    const saved = (result) => result.current.contacts[0]
    const rows = (result) => saved(result).addresses.map((a) => [a.address, a.chainId, a.notes])

    const withAlex = (addresses) => {
      const view = renderHook(() => useAddressBook())
      act(() => {
        view.result.current.addContact({ nickname: 'Alex', addresses })
      })
      return view
    }

    it('replaces the only address and renames in the same save', () => {
      const { result, unmount } = withAlex([{ address: ADDR, chainId: 137, notes: 'old' }])
      act(() => {
        result.current.saveContact(saved(result).id, {
          nickname: 'Alexa',
          addresses: [{ address: OTHER, chainId: 137, notes: 'new' }],
        })
      })
      expect(saved(result).nickname).toBe('Alexa')
      expect(rows(result)).toEqual([[OTHER, 137, 'new']])
      unmount()
      // What was written, not only what is held in state.
      const again = renderHook(() => useAddressBook())
      expect(saved(again.result).nickname).toBe('Alexa')
      expect(rows(again.result)).toEqual([[OTHER, 137, 'new']])
    })

    it('adds one row, removes another and keeps the rest', () => {
      const { result } = withAlex([
        { address: ADDR, chainId: 137, notes: 'kept' },
        { address: OTHER, chainId: 137, notes: 'goes' },
      ])
      act(() => {
        result.current.saveContact(saved(result).id, {
          nickname: 'Alex',
          addresses: [
            { address: ADDR, chainId: 137, notes: 'kept' },
            { address: THIRD, chainId: 8453, notes: '' },
          ],
        })
      })
      expect(rows(result)).toEqual([
        [ADDR, 137, 'kept'],
        [THIRD, 8453, ''],
      ])
    })

    it('saves an edited note on a row that stays', () => {
      const { result } = withAlex([{ address: ADDR, chainId: 137, notes: 'before' }])
      act(() => {
        result.current.saveContact(saved(result).id, {
          nickname: 'Alex',
          addresses: [{ address: ADDR, chainId: 137, notes: 'after' }],
        })
      })
      expect(rows(result)).toEqual([[ADDR, 137, 'after']])
    })

    it('treats a changed network as a different row', () => {
      const { result } = withAlex([{ address: ADDR, chainId: 137, notes: 'n' }])
      act(() => {
        result.current.saveContact(saved(result).id, {
          nickname: 'Alex',
          addresses: [{ address: ADDR, chainId: 8453, notes: 'n' }],
        })
      })
      expect(rows(result)).toEqual([[ADDR, 8453, 'n']])
    })
  })
})
