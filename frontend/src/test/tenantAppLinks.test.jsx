/** Spec 072: member-visible links name the tenant, never a hardcoded FairWins address (B-090). */
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../config/tenant', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    tenantBrand: () => ({ ...actual.tenantBrand(), docsUrl: 'https://docs.acme.example' }),
    tenantLinks: () => ({ ...actual.tenantLinks(), support: { email: 'help@acme.example' } }),
  }
})

import ReportCallsignButton from '../components/callsigns/ReportCallsignButton'
import ScreeningInfoButton from '../components/ui/ScreeningInfoButton'

describe('tenant links', () => {
  it('sends a callsign report to the tenant support address', () => {
    render(<ReportCallsignButton callsign="alice" />)
    const href = screen.getByRole('link', { name: 'Report' }).getAttribute('href')
    expect(href).toMatch(/^mailto:help@acme\.example\?/)
    expect(href).not.toMatch(/fairwins\.app/i)
  })

  it('links the screening guide on the tenant docs site', () => {
    render(<ScreeningInfoButton />)
    fireEvent.click(screen.getByRole('button', { name: 'How address screening works' }))
    expect(screen.getByRole('link', { name: /screening guide/i })).toHaveAttribute(
      'href',
      'https://docs.acme.example/user-guide/address-book/',
    )
  })
})
