// Spec 128 — the same-origin notice sends a member to Network settings, so that tab has to open
// with no wallet connected. Only there: every other build keeps the connect prompt.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

const build = vi.hoisted(() => ({ sameOrigin: false }))
vi.mock('../../config/sameOriginRpc', async (importOriginal) => ({
  ...(await importOriginal()),
  isSameOriginDefault: () => build.sameOrigin,
}))
vi.mock('../../hooks', () => ({
  useWallet: () => ({ address: null, isConnected: false, openConnectModal: vi.fn() }),
  useWalletRoles: () => ({ roles: [], hasRole: () => false }),
}))
vi.mock('../../hooks/useUI', () => ({ useModal: () => ({ showModal: vi.fn(), hideModal: vi.fn() }) }))
vi.mock('../../hooks/useRoleDetails', () => ({ useRoleDetails: () => ({ getRoleDetails: () => null }) }))
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => ({}) }))
vi.mock('../../hooks/useUserPreferences', () => ({
  useUserPreferences: () => ({ preferences: {}, setPolymarketCategories: vi.fn() }),
}))
vi.mock('../../hooks/useChainTokens', () => ({ useChainTokens: () => ({ capabilities: {} }) }))
vi.mock('../../hooks/usePwaInstall', () => ({ usePwaInstall: () => ({}) }))
vi.mock('../../hooks/usePwaUpdate', () => ({ usePwaUpdate: () => ({}) }))
vi.mock('../../components/account/NetworkPanel', () => ({
  default: () => <div data-testid="network-panel" />,
}))

import { MemoryRouter } from 'react-router-dom'
import WalletPage from '../../pages/WalletPage'

const open = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <WalletPage />
    </MemoryRouter>,
  )

afterEach(() => {
  cleanup()
  build.sameOrigin = false
})

describe('Network settings with no wallet', () => {
  it('opens in a same-origin build', () => {
    build.sameOrigin = true
    open('/wallet?tab=network')
    expect(screen.getByTestId('network-panel')).toBeInTheDocument()
  })

  it('asks for a wallet in every other build', () => {
    open('/wallet?tab=network')
    expect(screen.getByText('Connect your wallet')).toBeInTheDocument()
    expect(screen.queryByTestId('network-panel')).toBeNull()
  })

  it('asks for a wallet on every other tab', () => {
    build.sameOrigin = true
    open('/wallet?tab=security')
    expect(screen.getByText('Connect your wallet')).toBeInTheDocument()
  })
})
