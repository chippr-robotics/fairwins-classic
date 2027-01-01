// Spec 128 — the landing page's network sentence, modules and footer links, pinned for the
// default tenant. They are derived from the bound and the availability table now; for FairWins
// the words must be the ones it printed before.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

vi.mock('../../components/Header', () => ({ default: () => null }))

const FAIRWINS = readManifest('fairwins')

afterEach(() => {
  cleanup()
  restoreBuild()
})

describe('default tenant landing page', () => {
  it.each([137, 80002])('names the same networks, modules and integrations on %i', async (chainId) => {
    buildAs(FAIRWINS, chainId)
    const { default: LandingPage } = await import('../../components/LandingPage')
    render(<MemoryRouter><LandingPage /></MemoryRouter>)

    const platform = document.getElementById('platform')
    expect(within(platform).getByRole('heading', { name: 'Multi-network portfolio' })).toBeInTheDocument()
    expect(platform.textContent.replace(/\s+/g, ' ')).toContain(
      'Ethereum, Optimism, Base, Arbitrum, Polygon, Ethereum Classic and Bitcoin in one view, with an activity ledger and exportable statements.',
    )

    const modules = [...document.querySelectorAll('#modules article')].map((a) => [
      a.querySelector('h3').textContent,
      a.querySelector('p').textContent,
    ])
    expect(modules).toEqual([
      ['Peer-to-peer wagers', 'Escrowed two-party agreements settled from external oracles.'],
      ['Group and funding pools', 'Shared escrows with member-approved payouts or refunds.'],
      ['Prediction markets', 'Polymarket orders, signed by the client’s own wallet.'],
      ['Yield', 'Third-party lending vaults and liquid staking.'],
      ['Swaps and bridging', 'DEX swaps and Across bridging, without platform custody.'],
      ['Collectibles', 'NFT holdings with floor prices, listed through OpenSea.'],
    ])

    expect(document.querySelector('.lp-policy-rules').textContent).toContain('Up to 50,000 USDC')
    expect(document.querySelector('footer a[href="https://polymarket.com"]')).not.toBeNull()
  })
})
