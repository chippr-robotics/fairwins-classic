// Spec 128 — with the wallet on the other network, the unlock and device-connect dialogs refuse by
// name when they open: no passphrase field, no biometric button, no vendor turned on.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.hoisted(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
})
vi.mock('virtual:tenant', async () => {
  const { readManifest, readFeatureCatalog } = await import('./editionHarness')
  return {
    activeTenantManifest: readManifest('classic'),
    featureCatalog: readFeatureCatalog(),
    tenantContractSets: {},
  }
})

const m = vi.hoisted(() => ({ chainId: 63 }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => ({ chainId: m.chainId }) }))

import LegacyUnlockDialog from '../../components/account/LegacyUnlockDialog'
import HardwareConnectDialog from '../../components/account/HardwareConnectDialog'
import { WalletContext } from '../../contexts/WalletContext'

const REFUSAL = /Your wallet is on Ethereum Classic Mordor\. This app serves only Ethereum Classic, so nothing has been signed/
const ADDRESS = '0x2222222222222222222222222222222222222222'

const unlock = (protection) =>
  render(<LegacyUnlockDialog open entry={{ address: ADDRESS, protection }} onClose={() => {}} />)
const connect = () =>
  render(
    <WalletContext.Provider value={{ chainId: m.chainId }}>
      <HardwareConnectDialog open entry={{ address: ADDRESS, vendor: 'trezor' }} onClose={() => {}} />
    </WalletContext.Provider>,
  )

describe('account dialogs with the wallet on the other network', () => {
  it.each(['passphrase', 'passkey'])('%s unlock refuses on open', (protection) => {
    m.chainId = 63
    unlock(protection)
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.queryByLabelText('Passphrase')).toBeNull()
    expect(screen.queryByRole('button', { name: /unlock/i })).toBeNull()
  })

  it('the hardware dialog refuses on open, offering no device and no Trezor switch', () => {
    m.chainId = 63
    connect()
    expect(screen.getByRole('alert')).toHaveTextContent(REFUSAL)
    expect(screen.queryByRole('button', { name: /connect/i })).toBeNull()
  })

  it('on the bundle network both ask as usual', () => {
    m.chainId = 61
    unlock('passphrase')
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('on the bundle network the hardware dialog offers to connect', () => {
    m.chainId = 61
    connect()
    expect(screen.getByRole('button', { name: /connect/i })).toBeInTheDocument()
  })
})
