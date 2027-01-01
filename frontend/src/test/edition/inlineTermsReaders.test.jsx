// Spec 128 — every reader opens terms carried in the on-chain reference, on every tenant, with IPFS
// reading off and with no request; and one it cannot decode is said so, never shown as the text.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { x25519 } from '@noble/curves/ed25519.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import { buildAs, readManifest, restoreBuild, stubServices } from './editionHarness'
import { decryptEnvelope, encryptEnvelope, encryptEnvelopeCode } from '../../utils/crypto/envelopeEncryption'
import { encodeInlineEnvelope } from '../../utils/crypto/inlineEnvelope'
import { deriveFromCode } from '../../utils/claimCode/deriveFromCode'

const CREATOR = '0x1111111111111111111111111111111111111111'
const ACCOUNT = '0x2222222222222222222222222222222222222222'
const TEXT = 'Café closes before Friday 🎲'
const CODE = 'river tiger kite zoo'
const UNREADABLE = /These terms could not be read/

const keys = [CREATOR, ACCOUNT].map((address) => ({ address, privateKey: randomBytes(32) }))
const envelope = encryptEnvelope({ description: TEXT }, keys.map((k) => ({ address: k.address, publicKey: x25519.getPublicKey(k.privateKey) })), 2)
const INLINE = encodeInlineEnvelope(envelope)
const OPEN_INLINE = encodeInlineEnvelope(encryptEnvelopeCode({ description: TEXT }, deriveFromCode(CODE).symKey))
const BAD = [`${INLINE}AAAA`, INLINE.replace(':v1:', ':v9:'), `${INLINE}${'A'.repeat(2000)}`]

const h = vi.hoisted(() => ({ wager: null }))
const web3 = { signer: null, provider: {}, chainId: 63, isCorrectNetwork: true, address: '0x2222222222222222222222222222222222222222', account: '0x2222222222222222222222222222222222222222', switchNetwork: () => {} }
vi.mock('../../hooks', () => ({ useWallet: () => ({ isConnected: true, account: web3.account }), useWeb3: () => web3 }))
vi.mock('../../hooks/useWeb3', () => ({ useWeb3: () => web3 }))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ isVault: false, canActAsVault: false, identity: { mode: 'personal' }, submit: () => {}, operateAsPersonal: () => {} }),
}))
const encryption = {
  decryptMetadata: async (sealed) => decryptEnvelope(sealed, ACCOUNT, keys[1].privateKey),
  canUserDecrypt: (sealed) => sealed.keys.some((k) => k.address === ACCOUNT),
  isInitialized: true, isInitializing: false, initializeKeys: () => {},
}
vi.mock('../../hooks/useEncryption', () => ({ useEncryption: () => encryption }))
vi.mock('../../lib/relay/useGaslessWrite', () => ({ useGaslessWrite: () => ({ run: () => {}, check: () => {} }) }))
vi.mock('../../hooks/useOpenChallengeCodeVault', () => ({ useOpenChallengeCodeVault: () => ({ saveCode: async () => {}, canUse: false }) }))
vi.mock('../../lib/chains/readContract', async (importOriginal) => ({
  ...(await importOriginal()),
  readContract: async (_chainId, { functionName }) => {
    if (functionName === 'getWager') return h.wager
    if (functionName === 'openWagerIdForClaim') return 4n
    if (functionName === 'hasActiveRole') return true
    throw new Error(`unexpected read ${functionName}`)
  },
}))

const wager = (metadataUri) => ({
  creator: CREATOR, opponent: ACCOUNT, arbitrator: `0x${'0'.repeat(40)}`, winner: `0x${'0'.repeat(40)}`, token: CREATOR,
  creatorStake: 10n, opponentStake: 10n, status: 1, resolutionType: 0, creatorIsYes: true, metadataUri, metadataHash: '0x',
  acceptDeadline: BigInt(Math.floor(Date.now() / 1000) + 3600), resolveDeadline: BigInt(Math.floor(Date.now() / 1000) + 86400),
})

let fetchSpy
beforeEach(() => { fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy) })
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled()
  cleanup()
  vi.unstubAllGlobals()
  restoreBuild()
})

// An endpoint is not needed to read, and neither is this tenant's own writing mode.
describe.each([
  ['classic', 'classic', {}],
  ['classic, IPFS reading off', 'classic', { VITE_IPFS_GATEWAY: 'off' }],
  ['the default tenant', 'fairwins', {}],
])('%s', (_label, tenant, services) => {
  beforeEach(() => {
    buildAs(readManifest(tenant), 63)
    stubServices(services)
  })

  async function renderPage(metadataUri, query = '') {
    h.wager = wager(metadataUri)
    const { default: MarketAcceptancePage } = await import('../../pages/MarketAcceptancePage')
    render(<MemoryRouter initialEntries={[`/friend-market/accept?marketId=7${query}`]}><MarketAcceptancePage /></MemoryRouter>)
  }

  it('the acceptance link opens the terms, and never follows a CID in the link instead', async () => {
    await renderPage(INLINE, '&cid=bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi')
    expect(await screen.findByText(TEXT)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('encrypted:inline')
  })

  it('the acceptance link offers to decrypt them while keys are locked, whatever CID the link names', async () => {
    encryption.isInitialized = false
    try {
      await renderPage(INLINE, '&cid=bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi')
      expect(await screen.findByRole('button', { name: /Decrypt Wager Details/ })).toBeInTheDocument()
    } finally {
      encryption.isInitialized = true
    }
  })

  it.each(BAD)('the acceptance link says a bad one could not be read: %#', async (bad) => {
    await renderPage(bad)
    expect(await screen.findByText(UNREADABLE)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Decrypt Wager Details/ })).toBeNull()
    expect(document.body.textContent).not.toContain('encrypted:inline')
  })

  async function lookup(metadataUri) {
    h.wager = wager(metadataUri)
    const { useOpenChallengeAccept } = await import('../../hooks/useOpenChallengeAccept')
    const { result } = renderHook(() => useOpenChallengeAccept())
    let out
    await act(async () => { out = await result.current.lookup(CODE) })
    return out.payload
  }

  it('an open challenge opens with its four words', async () => {
    expect(await lookup(OPEN_INLINE)).toMatchObject({ terms: { description: TEXT }, termsUnavailable: false })
  })

  it('an open challenge that cannot be read says so, and can still be accepted', async () => {
    const match = await lookup(`${OPEN_INLINE}AAAA`)
    expect(match).toMatchObject({ terms: null, termsUnavailable: true, termsUnreadable: true })
    const { default: TakeChallengePanel } = await import('../../components/fairwins/TakeChallengePanel')
    const { WalletContext } = await import('../../contexts/WalletContext')
    render(
      <WalletContext.Provider value={{ address: ACCOUNT, account: ACCOUNT, openConnectModal: () => {} }}>
        <TakeChallengePanel code={CODE} match={match} onClose={() => {}} />
      </WalletContext.Provider>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(UNREADABLE)
    expect(screen.getByRole('alert')).not.toHaveTextContent(/IPFS|retrieved|Keep your code/)
    expect(screen.getByRole('button', { name: /accept wager/i })).toBeInTheDocument()
  })

  it('My Wagers holds the reference, and its envelope loads without a request', async () => {
    const { toWagerShape } = await import('../../utils/blockchainService')
    const shaped = toWagerShape('7', wager(INLINE), 63)
    expect(shaped).toMatchObject({ isEncrypted: true, needsIpfsFetch: false, ipfsCid: null, termsReference: INLINE, description: 'Encrypted Wager' })
    expect(shaped.termsUnreadable).toBeUndefined()

    const { useLazyIpfsEnvelope } = await import('../../hooks/useIpfs')
    const markets = [shaped]
    const { result } = renderHook(() => useLazyIpfsEnvelope(markets))
    let loaded
    await act(async () => { loaded = await result.current.fetchEnvelope('7') })
    expect(decryptEnvelope(loaded, ACCOUNT, keys[1].privateKey)).toEqual({ description: TEXT })
  })

  it.each(BAD)('My Wagers marks a bad one unavailable: %#', async (bad) => {
    const { toWagerShape } = await import('../../utils/blockchainService')
    const shaped = toWagerShape('7', wager(bad), 63)
    expect(shaped).toMatchObject({ isEncrypted: true, termsUnreadable: true, description: 'Encrypted Wager' })
    const { buildWagerVm } = await import('../../components/fairwins/wagerVm')
    expect(buildWagerVm(shaped, { account: ACCOUNT, getTimeRemaining: () => '', getStatusClass: () => '', getStatusLabel: () => '', formatDate: () => '' }).encState).toBe('unavailable')
  })
})

describe('one resolver', () => {
  beforeEach(() => buildAs(readManifest('fairwins'), 137))

  it.each([
    ['an inline reference', INLINE, { kind: 'envelope', inline: true }],
    ['an inline reference it cannot decode', BAD[0], { kind: 'unreadable', inline: true }],
    ['an older wager\'s JSON envelope', JSON.stringify(envelope), { kind: 'envelope', inline: false }],
    ['an IPFS reference', 'encrypted:ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi', { kind: 'ipfs' }],
    ['a plain description', 'Rain on Friday', { kind: 'plain' }],
    ['JSON that is not an envelope', '{"version":1}', { kind: 'plain' }],
    ['nothing', undefined, { kind: 'plain' }],
  ])('%s', async (_label, reference, expected) => {
    const { readTermsReference } = await import('../../utils/wagerTerms')
    expect(readTermsReference(reference)).toMatchObject(expected)
  })
})
