// Spec 128 (FR-017) — what needs an IPFS upload is not on screen in an edition with no endpoint,
// and is where it was once one is configured. Asserted on the controls and on the request.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { buildAs, readManifest, restoreBuild, SERVICE_ENV, stubServices } from './editionHarness'

const stubs = vi.hoisted(() => () => ({ default: () => null }))
vi.mock('../../components/fairwins/FriendMarketsModal', stubs)
vi.mock('../../components/fairwins/GroupPoolModal', stubs)
vi.mock('../../components/ui/QRScanner', stubs)
vi.mock('../../hooks/useUI', () => ({ useNotification: () => ({ showNotification: () => {} }) }))
vi.mock('../../contexts/WagerActivityContext', () => ({ useWagerActivityOptional: () => null }))
vi.mock('../../hooks/useDataBackup', () => ({
  useDataBackup: () => ({
    available: true, isConnected: true, onCanonical: true, status: 'idle', remoteState: 'none',
    refreshStatus: () => {}, backup: () => {}, restore: () => {}, remove: () => {},
  }),
}))

const ACCOUNT = '0x2222222222222222222222222222222222222222'
vi.mock('../../hooks', () => ({
  useWallet: () => ({ isConnected: true, account: '0x2222222222222222222222222222222222222222' }),
  useWeb3: () => ({ signer: null, isCorrectNetwork: true, switchNetwork: () => {} }),
}))
vi.mock('../../hooks/useWeb3', () => ({
  useWeb3: () => ({ signer: null, chainId: 63, isCorrectNetwork: true, switchNetwork: () => {} }),
}))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ isVault: false, canActAsVault: false, identity: { mode: 'personal' }, submit: () => {}, operateAsPersonal: () => {} }),
}))
vi.mock('../../hooks/useEncryption', () => ({
  useEncryption: () => ({ decryptMetadata: () => {}, canUserDecrypt: () => false, isInitialized: false, isInitializing: false, initializeKeys: () => {} }),
}))
vi.mock('../../lib/relay/useGaslessWrite', () => ({ useGaslessWrite: () => ({ run: () => {}, check: () => {} }) }))
vi.mock('../../hooks/useOpenChallengeAccept', () => ({ useOpenChallengeAccept: () => ({ accept: () => {}, busy: false }) }))
vi.mock('../../hooks/useOpenChallengeCodeVault', () => ({ useOpenChallengeCodeVault: () => ({ saveCode: async () => {}, canUse: false }) }))

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const CREATE_ROWS = ['Friends Decide (1v1)', 'Make an Offer']

let fetchSpy
beforeEach(() => {
  fetchSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreBuild()
})

function build(manifest, services = {}, chainId = 63) {
  buildAs(manifest, chainId)
  stubServices(services)
}

async function renderWagerActions() {
  const { default: WagerActions } = await import('../../components/fairwins/WagerActions')
  render(<MemoryRouter><WagerActions onOpenLookup={() => {}} onOpenMyWagers={() => {}} /></MemoryRouter>)
}
const row = (title) => screen.queryByRole('button', { name: title })

async function renderBackup() {
  const { default: BackupPanel } = await import('../../components/account/BackupPanel')
  render(<MemoryRouter><BackupPanel defaultOpen /></MemoryRouter>)
}

describe('wager creation', () => {
  it('is not offered with nothing configured; accepting and viewing are', async () => {
    build(CLASSIC)
    await renderWagerActions()
    for (const title of CREATE_ROWS) expect(row(title), title).toBeNull()
    expect(row('Accept a challenge')).toBeInTheDocument()
    expect(row('Group Pool')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/Creating an open challenge|IPFS/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('is not offered where IPFS reading is off, endpoint or not', async () => {
    build(CLASSIC, { ...SERVICE_ENV, VITE_IPFS_GATEWAY: 'off' })
    await renderWagerActions()
    for (const title of CREATE_ROWS) expect(row(title), title).toBeNull()
  })

  it.each([
    ['classic with storage configured', CLASSIC, SERVICE_ENV, 63],
    ['the default tenant with nothing set', FAIRWINS, {}, 80002],
  ])('is offered: %s', async (_label, manifest, services, chainId) => {
    build(manifest, services, chainId)
    await renderWagerActions()
    for (const title of CREATE_ROWS) expect(row(title), title).toBeInTheDocument()
    expect(document.body.textContent).toMatch(/Creating an open/)
  })

  it('states the reason in place for a tenant that discloses', async () => {
    build({ ...CLASSIC, settings: { ...CLASSIC.settings, unavailableSurfaces: 'disclose' } })
    const { default: CreateChallengePanel } = await import('../../components/fairwins/CreateChallengePanel')
    render(<MemoryRouter><CreateChallengePanel /></MemoryRouter>)
    expect(screen.getByRole('note')).toHaveTextContent('no IPFS storage service')
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('data backup', () => {
  it('states the reason in place for a tenant that discloses, with no controls', async () => {
    build({ ...CLASSIC, settings: { ...CLASSIC.settings, unavailableSurfaces: 'disclose' } })
    await renderBackup()
    expect(screen.getByRole('note')).toHaveTextContent('no IPFS storage service')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('is not on screen with nothing configured', async () => {
    build(CLASSIC)
    await renderBackup()
    expect(document.body.textContent).toBe('')
  })

  it.each([
    ['classic with storage configured', CLASSIC, SERVICE_ENV, 63],
    ['the default tenant with nothing set', FAIRWINS, {}, 80002],
  ])('is on screen: %s', async (_label, manifest, services, chainId) => {
    build(manifest, services, chainId)
    await renderBackup()
    expect(screen.getByText('Data backup')).toBeInTheDocument()
  })
})

// A wager already on chain keeps its stake and its actions; only its terms live on IPFS.
describe('terms that cannot be fetched are said so in place', () => {
  const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'
  const READS_OFF = /IPFS reading is turned off/
  const OFF = { VITE_IPFS_GATEWAY: 'off' }

  async function renderAcceptance(services) {
    build(CLASSIC, services)
    const { default: MarketAcceptanceModal } = await import('../../components/fairwins/MarketAcceptanceModal')
    render(
      <MarketAcceptanceModal
        isOpen
        onClose={() => {}}
        marketId="1"
        marketData={{
          isEncrypted: true,
          ipfsCid: CID,
          creator: `0x${'11'.repeat(20)}`,
          participants: [`0x${'11'.repeat(20)}`, ACCOUNT],
          acceptances: {},
          acceptanceDeadline: Date.now() + 86400000,
          stakePerParticipant: '1',
          stakeTokenSymbol: 'USDC',
          marketType: '1v1',
        }}
      />,
    )
  }

  it('on the acceptance screen, with no request and no button that could only fail', async () => {
    await renderAcceptance(OFF)
    expect(screen.getByText(READS_OFF)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Decrypt Wager Details/ })).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('and asks the configured gateway when there is one', async () => {
    fetchSpy.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) })
    await renderAcceptance(SERVICE_ENV)
    expect(screen.queryByText(READS_OFF)).toBeNull()
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled())
    expect(String(fetchSpy.mock.calls[0][0])).toBe(`https://ipfs.example/ipfs/${CID}`)
  })

  it('on an open challenge, which can still be accepted', async () => {
    build(CLASSIC, OFF)
    const { default: TakeChallengePanel } = await import('../../components/fairwins/TakeChallengePanel')
    const { WalletContext } = await import('../../contexts/WalletContext')
    render(
      <WalletContext.Provider value={{ address: ACCOUNT, account: ACCOUNT, openConnectModal: () => {} }}>
        <TakeChallengePanel
          code="river tiger kite zoo"
          match={{ wagerId: 4n, wager: {}, terms: null, termsUnavailable: true, needsMembership: false }}
          onClose={() => {}}
        />
      </WalletContext.Provider>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(READS_OFF)
    expect(screen.getByRole('button', { name: /accept wager/i })).toBeInTheDocument()
  })
})
