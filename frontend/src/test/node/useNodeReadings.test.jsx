// Spec 129 — the polling hook: rounds never overlap, and a refresh asked for mid-round is not lost.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { useNodeReadings } from '../../components/node/useNodeReadings'
import { read } from '../../lib/node/reading'

afterEach(() => vi.useRealTimers())

function slowReader() {
  const pending = []
  let state = 'before'
  const ask = vi.fn(() => {
    const asked = state // what the node would answer for a question asked NOW
    return new Promise((resolve) => pending.push(() => resolve(read(asked))))
  })
  return { ask, answerNext: () => pending.shift()(), change: (next) => { state = next } }
}

describe('useNodeReadings', () => {
  it('a refresh asked for while a round is in flight runs after it, and its answer is what stays', async () => {
    const node = slowReader()
    const readers = { miner: node.ask }
    const { result } = renderHook(() => useNodeReadings(63, readers, { intervalMs: 0 }))
    await waitFor(() => expect(node.ask).toHaveBeenCalledTimes(1)) // the round in flight, asked "before"

    node.change('after')
    await act(async () => { result.current.refresh() }) // e.g. an action's dialog closing
    expect(node.ask).toHaveBeenCalledTimes(1) // no overlap

    await act(async () => node.answerNext())
    await waitFor(() => expect(node.ask).toHaveBeenCalledTimes(2))
    await act(async () => node.answerNext())
    await waitFor(() => expect(result.current.readings.miner.value).toBe('after'))
    expect(result.current.refreshing).toBe(false)
  })

  it('a reader that throws is unreadable for its key, and the others still answer', async () => {
    const readers = { bad: () => { throw new Error('boom') }, good: async () => read(1) }
    const { result } = renderHook(() => useNodeReadings(63, readers, { intervalMs: 0 }))
    await waitFor(() => expect(result.current.readings.good?.value).toBe(1))
    expect(result.current.readings.bad).toMatchObject({ state: 'unreadable' })
  })

  it('asks again on the interval while the page is in view, and not while it is hidden', async () => {
    vi.useFakeTimers()
    const ask = vi.fn(async () => read(1))
    const readers = { a: ask }
    renderHook(() => useNodeReadings(63, readers, { intervalMs: 5000 }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(ask).toHaveBeenCalledTimes(1)
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(ask).toHaveBeenCalledTimes(2)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(ask).toHaveBeenCalledTimes(2)
    visibility.mockRestore()
  })
})
