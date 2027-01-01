// Decrypted terms on the screens that show them. The envelopes are real and correctly sealed: a
// counterparty can seal anything, so a body that is not terms must end in a sentence, not a crash,
// and must never stand in for having read the terms.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { randomBytes } from '@noble/ciphers/utils.js'
import { encryptEnvelopeCode, encryptMarketMetadata, encryptMarketMetadataXWing } from '../../utils/crypto/envelopeEncryption'
import { encodeInlineEnvelope } from '../../utils/crypto/inlineEnvelope'
import { SHORTENED_MARK, TERMS_UNREADABLE_TEXT } from '../../utils/termsBody'
import { deriveFromCode } from '../../utils/claimCode/deriveFromCode'

const CREATOR = '0x1111111111111111111111111111111111111111'
const ACCOUNT = '0x2222222222222222222222222222222222222222'
const ZERO = `0x${'0'.repeat(40)}`
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'
const CODE = 'river tiger kite zoo'
const hex = (bytes) => Buffer.from(bytes).toString('hex')
const signature = (who) => `0x${hex(who)}`
const MINE = signature(randomBytes(65))
const THEIRS = signature(randomBytes(65))

const h = vi.hoisted(() => ({ wager: null, file: null, signMessage: null }))
const wallet = {
  isConnected: true, account: ACCOUNT, address: ACCOUNT, chainId: 63, provider: {}, isCorrectNetwork: true, switchNetwork: () => {},
  signer: { signMessage: (...args) => h.signMessage(...args), getAddress: async () => ACCOUNT, provider: { getNetwork: async () => ({ chainId: 63n }) } },
}
vi.mock('../../hooks', () => ({ useWallet: () => wallet, useWeb3: () => wallet }))
vi.mock('../../hooks/useWeb3', () => ({ useWeb3: () => wallet }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => wallet }))
vi.mock('../../utils/keyRegistryService.js', async (importOriginal) => ({
  ...(await importOriginal()), hasRegisteredKey: async () => true, ensureKeyRegistered: async () => true,
}))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({ isVault: false, canActAsVault: false, identity: { mode: 'personal' }, submit: () => {}, operateAsPersonal: () => {} }),
}))
vi.mock('../../lib/relay/useGaslessWrite', () => ({ useGaslessWrite: () => ({ run: () => {}, check: () => {} }) }))
vi.mock('../../hooks/useOpenChallengeCodeVault', () => ({ useOpenChallengeCodeVault: () => ({ saveCode: async () => {}, canUse: false }) }))
vi.mock('../../hooks/usePolymarketMarket', () => ({ usePolymarketMarket: () => ({ market: null, isLoading: false, error: null }) }))
vi.mock('../../utils/ipfsService', async (importOriginal) => ({ ...(await importOriginal()), fetchEncryptedEnvelope: async () => h.file }))
vi.mock('../../lib/chains/readContract', async (importOriginal) => ({
  ...(await importOriginal()),
  readContract: async (_chainId, { functionName }) => {
    if (functionName === 'getWager') return h.wager
    if (functionName === 'openWagerIdForClaim') return 4n
    if (functionName === 'hasActiveRole') return true
    throw new Error(`unexpected read ${functionName}`)
  },
}))

import MarketAcceptancePage from '../../pages/MarketAcceptancePage'
import MarketAcceptanceModal from '../../components/fairwins/MarketAcceptanceModal'
import TakeChallengePanel from '../../components/fairwins/TakeChallengePanel'
import OpenChallengeDecryptModal from '../../components/fairwins/OpenChallengeDecryptModal'
import { WalletContext } from '../../contexts/WalletContext'
import { useLazyMarketDecryption } from '../../hooks/useEncryption'
import { useLazyIpfsEnvelope } from '../../hooks/useIpfs'
import { useOpenChallengeAccept } from '../../hooks/useOpenChallengeAccept'
import { toWagerShape } from '../../utils/blockchainService'
import { buildWagerVm } from '../../components/fairwins/wagerVm'

const now = Math.floor(Date.now() / 1000)
const wager = (metadataUri, over = {}) => ({
  creator: CREATOR, opponent: ACCOUNT, arbitrator: ZERO, winner: ZERO, token: CREATOR, creatorStake: 10n, opponentStake: 10n,
  status: 1, resolutionType: 0, creatorIsYes: true, polymarketConditionId: '0xc0', metadataUri, metadataHash: '0x',
  acceptDeadline: BigInt(now + 3600), resolveDeadline: BigInt(now + 86400), ...over,
})
const seal = (body, mine = MINE) => encryptMarketMetadata(body, [{ address: CREATOR, signature: THEIRS }, { address: ACCOUNT, signature: mine }], 2)
const sealCode = (body) => encryptEnvelopeCode(body, deriveFromCode(CODE).symKey)
const acceptButton = () => screen.queryByRole('button', { name: 'Accept Offer' })
// As the app keeps the signature that unlocks terms for the rest of a session.
const cacheSignature = () => sessionStorage.setItem(
  `fairwins_encryption_signature_${ACCOUNT}`, JSON.stringify({ signature: MINE, version: 2 }),
)

beforeEach(() => {
  sessionStorage.clear()
  h.signMessage = vi.fn(async () => MINE)
  h.file = null
  cacheSignature()
})

const places = [
  ['stored on the network', (envelope) => encodeInlineEnvelope(envelope)],
  ['stored on IPFS', (envelope) => { h.file = envelope; return `encrypted:ipfs://${CID}` }],
]
const notTerms = [
  ['an object', { description: { a: 1 } }], ['a list', { description: ['a'] }], ['a number', { description: 7 }], ['null', { description: null }],
]

describe.each(places)('the acceptance screen, terms %s', (_label, put) => {
  const show = (body, query = '') => {
    h.wager = wager(put(seal(body)))
    render(<MemoryRouter initialEntries={[`/friend-market/accept?marketId=7${query}`]}><MarketAcceptancePage /></MemoryRouter>)
  }

  it('shows the description and lets the member accept', async () => {
    show({ description: 'Rain on Friday' })
    expect(await screen.findByText('Rain on Friday')).toBeInTheDocument()
    expect(acceptButton()).toBeInTheDocument()
  })

  it.each(notTerms)('says so when the description is %s, and accepting stays off', async (_what, body) => {
    show(body)
    expect(await screen.findByText(TERMS_UNREADABLE_TEXT)).toBeInTheDocument()
    expect(acceptButton()).toBeNull()
  })

  it('shows text that is not JSON, and markup, as text', async () => {
    show('<img src=x onerror=alert(1)> <b>Rain</b>')
    expect(await screen.findByText('<img src=x onerror=alert(1)> <b>Rain</b>')).toBeInTheDocument()
    expect(document.querySelector('img[src="x"], .ma-description b')).toBeNull()
  })

  it('checks terms opened with an old invitation link the same way', async () => {
    sessionStorage.clear()
    show({ description: { a: 1 } }, `&creator=${CREATOR}&sig=${THEIRS}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Decrypt Wager Details' }))
    expect(await screen.findByText(TERMS_UNREADABLE_TEXT)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /decrypt|unlock/i })).toBeNull()
    expect(h.signMessage).not.toHaveBeenCalled()
  })
})

it('shortens a 2 MB description from IPFS and says so', async () => {
  h.file = seal({ description: 'a'.repeat(2 * 1024 * 1024) })
  h.wager = wager(`encrypted:ipfs://${CID}`)
  render(<MemoryRouter initialEntries={['/friend-market/accept?marketId=7']}><MarketAcceptancePage /></MemoryRouter>)
  const shown = await screen.findByText((text) => text.endsWith(SHORTENED_MARK))
  expect(shown.textContent.length).toBeLessThan(2100)
}, 30_000)

// The signature an old invitation link carries opens the terms with the creator's key.
describe.each([['X-Wing', encryptMarketMetadataXWing], ['X25519', encryptMarketMetadata]])('terms opened with a shared signature, %s', (_label, encrypt) => {
  const open = (body) => {
    sessionStorage.clear()
    h.file = encrypt(body, [{ address: CREATOR, signature: THEIRS }], 2)
    const marketData = {
      description: 'Encrypted Wager', rawDescription: `encrypted:ipfs://${CID}`, ipfsCid: CID, isEncrypted: true,
      creator: CREATOR, participants: [CREATOR, ACCOUNT], acceptances: {}, acceptanceDeadline: Date.now() + 3600_000,
      stakePerParticipant: '10', stakeTokenSymbol: 'USDC', sharedSignature: THEIRS,
    }
    render(<MemoryRouter><MarketAcceptanceModal isOpen onClose={() => {}} marketId="7" marketData={marketData} onAccepted={() => {}} contractAddress={CREATOR} contractABI={[]} /></MemoryRouter>)
  }

  it('shows the description, asking for no signature', async () => {
    open({ description: 'Rain on Friday' })
    expect(await screen.findByText('Rain on Friday')).toBeInTheDocument()
    expect(h.signMessage).not.toHaveBeenCalled()
  })

  it('says so when the description is an object, and accepting stays off', async () => {
    open({ description: { a: 1 } })
    expect(await screen.findByText(TERMS_UNREADABLE_TEXT)).toBeInTheDocument()
    expect(acceptButton()).toBeNull()
  })

  it('shortens a 2 MB description and says so', async () => {
    open({ description: 'a'.repeat(2 * 1024 * 1024) })
    const shown = await screen.findByText((text) => text.endsWith(SHORTENED_MARK))
    expect(shown.textContent.length).toBeLessThan(2100)
  }, 30_000)
})

it.each([
  JSON.stringify({ ...seal({ description: 'x' }), algorithm: 'mlkem1024-aes' }), 'encrypted:inline:v2:AAAA', 'encrypted:somethingelse',
])('the acceptance screen names a sealed form it does not know, and accepting stays off: %#', async (reference) => {
  h.wager = wager(reference)
  render(<MemoryRouter initialEntries={[`/friend-market/accept?marketId=7&cid=${CID}`]}><MarketAcceptancePage /></MemoryRouter>)
  expect(await screen.findByText(TERMS_UNREADABLE_TEXT)).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/mlkem|encrypted:/)
  expect(acceptButton()).toBeNull()
})

it('does so for a file on IPFS too, and asks for no signature', async () => {
  sessionStorage.clear()
  h.file = { ...seal({ description: 'x' }), algorithm: 'mlkem1024-aes' }
  h.wager = wager(`encrypted:ipfs://${CID}`)
  render(<MemoryRouter initialEntries={['/friend-market/accept?marketId=7']}><MarketAcceptancePage /></MemoryRouter>)
  expect(await screen.findByText(TERMS_UNREADABLE_TEXT)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /decrypt|unlock/i })).toBeNull()
  expect(h.signMessage).not.toHaveBeenCalled()
  expect(acceptButton()).toBeNull()
})

describe('My Wagers', () => {
  async function unlock(envelope) {
    const markets = [{ id: '7', creator: CREATOR, participants: [CREATOR, ACCOUNT], metadata: envelope }]
    const { result } = renderHook(() => useLazyMarketDecryption(markets))
    let error
    await act(async () => { await result.current.decryptMarket('7', envelope).catch((e) => { error = e }) })
    return { market: result.current.markets[0], error }
  }

  it('loads an envelope stored on the network from the reference, with no file to fetch', async () => {
    const envelope = seal({ description: 'Rain' })
    const reference = encodeInlineEnvelope(envelope)
    const markets = [toWagerShape('7', wager(reference), 63)]
    expect(markets[0]).toMatchObject({ isEncrypted: true, needsIpfsFetch: false, ipfsCid: null, termsReference: reference, description: 'Encrypted Wager' })
    const { result } = renderHook(() => useLazyIpfsEnvelope(markets))
    let loaded
    await act(async () => { loaded = await result.current.fetchEnvelope('7') })
    expect(loaded).toEqual(envelope)
  })

  it.each(['encrypted:inline:v2:AAAA', JSON.stringify({ version: 9, algorithm: 'new', content: 'x' })])('lists a sealed form it does not know as unavailable: %#', (reference) => {
    const row = toWagerShape('7', wager(reference), 63)
    expect(row).toMatchObject({ isEncrypted: true, termsUnreadable: true, description: 'Encrypted Wager' })
    const context = { account: ACCOUNT, getTimeRemaining: () => '', getStatusClass: () => '', getStatusLabel: () => '', formatDate: () => '' }
    expect(buildWagerVm(row, context).encState).toBe('unavailable')
  })

  it('holds only the checked terms', async () => {
    expect((await unlock(seal({ description: 'Rain', attributes: [{}] }))).market.decryptedMetadata).toEqual({ description: 'Rain' })
  })

  it.each(notTerms)('marks the wager unreadable when the description is %s', async (_what, body) => {
    const { market, error } = await unlock(seal(body))
    expect(error.message).toBe(TERMS_UNREADABLE_TEXT)
    expect(market).toMatchObject({ termsUnreadable: true, decryptedMetadata: null })
  })

  it('does so for a sealed form it does not know, and asks for no signature', async () => {
    sessionStorage.clear()
    const { market } = await unlock({ ...seal({ description: 'x' }), algorithm: 'mlkem1024-aes' })
    expect(market).toMatchObject({ termsUnreadable: true, decryptedMetadata: null })
    expect(h.signMessage).not.toHaveBeenCalled()
  })

  it('lists a wager whose envelope names a reader that is nothing', () => {
    const markets = [{ id: '7', creator: CREATOR, participants: [CREATOR, ACCOUNT], metadata: { ...seal({ description: 'x' }), keys: [null] } }]
    expect(() => renderHook(() => useLazyMarketDecryption(markets))).not.toThrow()
  })
})

describe('an open challenge', () => {
  async function take(body, over) {
    h.wager = wager(encodeInlineEnvelope(sealCode(body)), over)
    const { result } = renderHook(() => useOpenChallengeAccept())
    let found
    await act(async () => { found = await result.current.lookup(CODE) })
    render(
      <WalletContext.Provider value={{ address: ACCOUNT, account: ACCOUNT, openConnectModal: () => {} }}>
        <TakeChallengePanel code={CODE} match={found.payload} onClose={() => {}} />
      </WalletContext.Provider>,
    )
    return found.payload
  }

  it('opens with its four words', async () => {
    expect(await take({ description: 'Rain on Friday' })).toMatchObject({ terms: { description: 'Rain on Friday' }, termsUnavailable: false })
    expect(screen.getByText('Rain on Friday')).toBeInTheDocument()
  })

  it.each(notTerms)('says so when the description is %s', async (_what, body) => {
    expect(await take(body)).toMatchObject({ terms: null, termsUnavailable: true, termsUnreadable: true })
    expect(screen.getByRole('alert')).toHaveTextContent(TERMS_UNREADABLE_TEXT)
  })

  it('shows a market block whose fields are not text', async () => {
    await take({ description: 'Rain', oracle: { conditionId: '0xc0', question: { a: 1 }, outcomes: [{}, {}], slug: {} } }, { resolutionType: 4 })
    expect(screen.getByText(/Market details unavailable/)).toBeInTheDocument()
    expect(screen.getByText('NO')).toBeInTheDocument()
  })

  it('re-read with its code, says what it found is not terms, not that the code is wrong', () => {
    const onDecrypted = vi.fn()
    render(<OpenChallengeDecryptModal isOpen onClose={() => {}} envelope={sealCode({ description: { a: 1 } })} onDecrypted={onDecrypted} />)
    fireEvent.change(screen.getByLabelText(/word code/i), { target: { value: CODE } })
    fireEvent.click(screen.getByRole('button', { name: /unlock terms/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(TERMS_UNREADABLE_TEXT)
    expect(onDecrypted).not.toHaveBeenCalled()
  })
})
