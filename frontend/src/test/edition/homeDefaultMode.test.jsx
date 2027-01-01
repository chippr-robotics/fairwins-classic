// Spec 128 — Settings offers as a default home view only the modes the home screen has. On a
// build without wagers the home screen drops the Wager mode; the setting offered it anyway.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

vi.mock('../../hooks/useChainTokens', () => ({ useChainTokens: () => ({ capabilities: {} }) }))
vi.mock('../../hooks/useMediaQuery', () => ({ useIsMobile: () => false }))

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

async function modesFor(manifest, chainId, stored) {
  buildAs(manifest, chainId)
  const prefs = await import('../../utils/homePreference')
  if (stored) prefs.setDefaultHomeMode(stored)
  const { default: HomePreferencesPanel } = await import('../../components/account/HomePreferencesPanel')
  render(<HomePreferencesPanel />)
  const radios = screen.getAllByRole('radio').filter((r) => r.name === 'home-default-mode')
  return { values: radios.map((r) => r.value), checked: radios.find((r) => r.checked)?.value }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  restoreBuild()
})

describe('default home view', () => {
  it('classic on Ethereum Classic has no wagers, so Wager is not a default to choose', async () => {
    expect((await modesFor(CLASSIC, 61)).values).toEqual(['pay', 'request'])
  })

  it('a Wager default stored earlier shows as Pay there, as the home screen opens', async () => {
    expect((await modesFor(CLASSIC, 61, 'wager')).checked).toBe('pay')
  })

  it('classic on Mordor has wagers and offers all three', async () => {
    const { values, checked } = await modesFor(CLASSIC, 63, 'wager')
    expect(values).toEqual(['pay', 'request', 'wager'])
    expect(checked).toBe('wager')
  })

  it.each([137, 80002])('the default tenant on %i offers all three, as before', async (chainId) => {
    expect((await modesFor(FAIRWINS, chainId)).values).toEqual(['pay', 'request', 'wager'])
  })
})
