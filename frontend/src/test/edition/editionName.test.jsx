// Spec 128 (FR-014) — where the product names itself, a classic build says "FairWins Classic"; the
// default tenant reads as before. Statements about the operator (its fees, what it holds) are not
// the product's name and are not covered here.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

vi.mock('../../hooks/usePwaInstall', () => ({
  usePwaInstall: () => ({
    isStandalone: false, isIos: false, canPrompt: true, hidden: false, snoozed: false,
    promptInstall: () => {}, dismissForSession: () => {}, setHidden: () => {},
  }),
}))
vi.mock('../../hooks/usePwaUpdate', () => ({
  usePwaUpdate: () => ({ updateReady: true }),
}))

vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({ isConnectModalOpen: true, closeConnectModal: () => {}, connectWallet: () => {}, connectors: [], isConnected: false }),
}))
vi.mock('../../hooks/useConnectorAvailability', () => ({ useConnectorAvailability: () => ({}) }))
vi.mock('../../components/wallet/WalletButton', () => ({ default: () => null }))
vi.mock('../../components/ui/ThemeToggle', () => ({ default: () => null }))
vi.mock('../../components/notifications/NotificationBell', () => ({ default: () => null }))

afterEach(() => {
  cleanup()
  restoreBuild()
})

describe.each([
  ['classic', 63, 'FairWins Classic'],
  ['fairwins', 137, 'FairWins'],
])('%s names itself', (tenant, chainId, name) => {
  it('in the install prompt', async () => {
    buildAs(readManifest(tenant), chainId)
    const { default: PwaInstallPrompt } = await import('../../components/pwa/PwaInstallPrompt')
    render(<MemoryRouter><PwaInstallPrompt /></MemoryRouter>)
    expect(await screen.findByRole('heading', { hidden: true, name: `Install ${name}` }, { timeout: 3000 })).toBeInTheDocument()
  })

  it('in the update notice', async () => {
    buildAs(readManifest(tenant), chainId)
    const { default: PwaUpdateNotification } = await import('../../components/pwa/PwaUpdateNotification')
    render(<MemoryRouter><PwaUpdateNotification /></MemoryRouter>)
    expect(document.body.textContent).toContain(`A new version of ${name} is ready to install.`)
  })

  it('on the connect dialog', async () => {
    buildAs(readManifest(tenant), chainId)
    const { default: ConnectModal } = await import('../../components/wallet/ConnectModal')
    render(<MemoryRouter><ConnectModal /></MemoryRouter>)
    expect(screen.getByRole('dialog', { name: `Connect to ${name}` })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: `Connect to ${name}` })).toBeInTheDocument()
  })

  it('on the header logo', async () => {
    buildAs(readManifest(tenant), chainId)
    const { default: Header } = await import('../../components/Header')
    render(<MemoryRouter><Header /></MemoryRouter>)
    expect(screen.getByRole('button', { name: `${name} home` })).toBeInTheDocument()
    expect(screen.getByRole('img', { name })).toBeInTheDocument()
  })
})
