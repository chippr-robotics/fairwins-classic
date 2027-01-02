// Spec 128 — the screening words name only the lists the build asks: none on Ethereum Classic, the
// FairWins guard alone on Mordor. The default tenant's words are unchanged.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const DEFAULT = readManifest('fairwins')
const ADDRESS = '0x2222222222222222222222222222222222222222'
const OTHER_LISTS = /Chainalysis|USDC|USDT|issuer/

afterEach(() => {
  vi.doUnmock('../../hooks/useEstateScreening')
  restoreBuild()
})

async function words(manifest, chainId) {
  buildAs(manifest, chainId)
  vi.doMock('../../hooks/useEstateScreening', () => ({
    useEstateScreening: () => ({ status: 'loading', result: null }),
  }))
  const { default: Notice } = await import('../../components/ui/AddressScreenNotice')
  const { default: Info } = await import('../../components/ui/ScreeningInfoButton')
  render(
    <>
      <Notice address={ADDRESS} />
      <Info />
    </>,
  )
  await userEvent.setup().click(screen.getByRole('button', { name: 'How address screening works' }))
  return {
    progress: document.querySelector('.ab-screen-notice-text').textContent,
    explainer: screen.getByRole('dialog').textContent.replace(/\s+/g, ' '),
    link: screen.queryByRole('link', { name: /screening guide/i }),
  }
}

describe('screening words', () => {
  it('on Ethereum Classic, which has no list, name none', async () => {
    const { progress, explainer, link } = await words(CLASSIC, 61)
    expect(progress).toBe('Checking this address…')
    expect(explainer).toContain('This app has no screening list for Ethereum Classic')
    expect(explainer).not.toMatch(OTHER_LISTS)
    expect(explainer).not.toMatch(/guard/)
    expect(link).toBeNull()
  })

  it('on Mordor name the FairWins guard and no other list', async () => {
    const { progress, explainer, link } = await words(CLASSIC, 63)
    expect(progress).toBe('Checking the FairWins sanctions guard…')
    expect(explainer).toContain('checked against the FairWins sanctions guard on Ethereum Classic Mordor')
    expect(`${progress} ${explainer}`).not.toMatch(OTHER_LISTS)
    expect(link).toBeNull()
  })

  it('in the default tenant are what they were', async () => {
    const { progress, explainer, link } = await words(DEFAULT, 137)
    expect(progress).toBe('Checking the sanctions and issuer freeze lists…')
    expect(explainer).toContain('the Chainalysis sanctions oracle and the USDC / USDT issuer freeze')
    // The link is the tenant manifest's docs address (platform #1824), in the manifest's own spelling.
    expect(link).toHaveAttribute('href', 'https://docs.FairWins.app/user-guide/address-book/')
  })
})
