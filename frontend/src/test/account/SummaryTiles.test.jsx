import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import SummaryTiles from '../../components/account/SummaryTiles'

// Force the reduced-motion / non-animatable path so values render finally.
beforeEach(() => {
  window.matchMedia = (q) => ({
    matches: true, media: q, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })
})

const summary = {
  netPnlUsd: 1200,
  winRate: 0.6,
  wins: 6,
  losses: 4,
  totalWageredUsd: 5000,
  activeWagers: 3,
  atStakeUsd: 250,
  walletBalanceUsd: 800,
}

describe('SummaryTiles (spec 020 US1)', () => {
  it('renders all five tiles with formatted values', () => {
    render(<SummaryTiles summary={summary} />)
    expect(screen.getByText('Net P&L')).toBeInTheDocument()
    expect(screen.getByText('Win Rate')).toBeInTheDocument()
    expect(screen.getByText('Total Wagered')).toBeInTheDocument()
    expect(screen.getByText('Active Wagers')).toBeInTheDocument()
    expect(screen.getByText('Wallet Balance')).toBeInTheDocument()
    expect(screen.getByText('60%')).toBeInTheDocument()
    expect(screen.getByText('6W · 4L')).toBeInTheDocument()
  })

  it('shows a non-color sign cue for a positive net P&L', () => {
    const { container } = render(<SummaryTiles summary={summary} />)
    expect(container.querySelector('.tone-win')).toBeInTheDocument()
    expect(container.textContent).toContain('▲')
  })

  it('shows a loss tone and cue for a negative net P&L', () => {
    const { container } = render(<SummaryTiles summary={{ ...summary, netPnlUsd: -300 }} />)
    expect(container.querySelector('.tone-loss')).toBeInTheDocument()
    expect(container.textContent).toContain('▼')
  })

  it('renders "—" when win rate is null', () => {
    render(<SummaryTiles summary={{ ...summary, winRate: null }} />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })
})

describe('SummaryTiles — a balance with no price', () => {
  const balanceTile = () => screen.getByText('Wallet Balance').closest('[role="listitem"]')

  it('shows a dash, never $0, and names the coin', () => {
    render(<SummaryTiles summary={{ ...summary, walletBalanceUsd: null, walletUnpriced: ['ETC'] }} />)
    expect(balanceTile().textContent).toContain('—')
    expect(balanceTile().textContent).not.toContain('$')
    expect(balanceTile().textContent).toContain('not priced: ETC')
  })

  it('labels a partial total with what it leaves out', () => {
    render(<SummaryTiles summary={{ ...summary, walletBalanceUsd: 25, walletUnpriced: ['ETC'] }} />)
    expect(balanceTile().textContent).toContain('excludes ETC (not priced)')
  })

  it('says a balance was not read, which is not the same as not priced', () => {
    render(<SummaryTiles summary={{ ...summary, walletBalanceUsd: null, walletUnread: ['ETH'] }} />)
    expect(balanceTile().textContent).toContain('—')
    expect(balanceTile().textContent).not.toContain('$')
    expect(balanceTile().textContent).toContain('balance not read: ETH')
  })

  it('says a price is still loading, which is not the same as not priced', () => {
    render(<SummaryTiles summary={{ ...summary, walletBalanceUsd: null, walletPricePending: ['POL'] }} />)
    expect(balanceTile().textContent).toContain('—')
    expect(balanceTile().textContent).not.toContain('$')
    expect(balanceTile().textContent).toContain('loading price: POL')
    expect(balanceTile().textContent).not.toContain('not priced')
  })

  it('names a loading price on a partial total', () => {
    render(<SummaryTiles summary={{ ...summary, walletBalanceUsd: 25, walletPricePending: ['POL'] }} />)
    expect(balanceTile().textContent).toContain('excludes POL (loading price)')
  })

  it('names both reasons on a partial total', () => {
    render(
      <SummaryTiles summary={{ ...summary, walletBalanceUsd: 25, walletUnpriced: ['ETC'], walletUnread: ['ETH'] }} />,
    )
    expect(balanceTile().textContent).toContain('excludes ETC (not priced), ETH (balance not read)')
  })
})
