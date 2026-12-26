/**
 * Spec 102: the iOS plugin has no PRF, so no passkey can open an encryption key in that app. Every
 * place that offers to must say so before the member acts, and nothing may start a passkey prompt.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const h = vi.hoisted(() => ({ wallet: {}, pointer: 'cid' }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => h.wallet }))
vi.mock('../../hooks/useConnectorAvailability', () => ({
  useConnectorAvailability: () => ({ isChecking: false, isAvailable: () => true, unavailableReason: () => undefined }),
}))
vi.mock('../../lib/backup/backupRegistry', async (original) => ({
  ...(await original()), isBackupAvailable: () => true, readPointer: async () => h.pointer,
}))
vi.mock('../../hooks/useUI', async (original) => ({ ...(await original()), useNotification: () => ({ showNotification: () => {} }) }))

import BackupPanel from '../../components/account/BackupPanel'
import RecoveryCodesPanel from '../../components/account/RecoveryCodesPanel'
import ClaimCodeResultPanel from '../../components/fairwins/ClaimCodeResultPanel'
import { WalletContext } from '../../contexts/WalletContext'
import EncryptionPhrasePanel from '../../components/account/EncryptionPhrasePanel'
import ConnectModal from '../../components/wallet/ConnectModal'
import { __resetRuntimeForTests } from '../../lib/native/runtime'
import { bytesToBase64url, rememberCredential } from '../../lib/passkey/credentials'
import { makeUserHandle, PASSKEY_KINDS } from '../../lib/passkey/userHandle'
import { createMasterSeed, readSeedPhrase, resolveMasterSeed, restoreSeedPhrase } from '../../lib/passkey/encryption'
import { capability, derivePasskeySeed, initMasterSeed, planSwitch } from '../../lib/passkey/prfKeys'
import { encryptLegacySecretWithPasskey } from '../../lib/recovery/legacyKeys'

const ACCOUNT = '0x00000000000000000000000000000000000000AA'
const GAP = /iPhone and iPad app, a passkey cannot unlock Bitcoin, private wagers or encrypted data yet/

function runOn(platform) {
  vi.unstubAllGlobals()
  if (platform === 'ios') vi.stubGlobal('webkit', { messageHandlers: { bridge: { postMessage() {} } } })
  __resetRuntimeForTests()
}

beforeEach(() => {
  localStorage.clear()
  h.pointer = 'cid'
  h.wallet = {
    address: ACCOUNT, account: ACCOUNT, loginMethod: 'passkey', isConnected: true, chainId: 137,
    isConnectModalOpen: true, closeConnectModal() {}, connectWallet: vi.fn(), connectors: [],
  }
  rememberCredential({ credentialId: 'c', address: ACCOUNT, publicKey: { x: '0x1', y: '0x2' } })
})
afterEach(() => {
  runOn('web')
})

describe.each([['ios', true], ['web', false]])('on %s', (platform, gap) => {
  const offered = (name) => expect(screen.queryByRole('button', { name }) === null).toBe(gap)
  const said = () => expect(screen.queryAllByText(GAP)).toHaveLength(gap ? 1 : 0)

  it('Encryption key phrase', () => {
    runOn(platform)
    render(<EncryptionPhrasePanel />)
    said()
    offered('Show my phrase')
    offered('Restore from a phrase')
    expect(screen.queryByText(/this passkey cannot hold an encryption key/i)).toBeNull()
  })

  it('Data backup', async () => {
    runOn(platform)
    render(<BackupPanel defaultOpen />)
    // Removing a stored backup needs no key, so it stays.
    expect(await screen.findByRole('button', { name: 'Remove stored backup' })).toBeInTheDocument()
    said()
    offered('Back up my data')
    offered('Restore my data')
  })

  it('Data backup never calls "Not backed up" a warning the member cannot act on', async () => {
    h.pointer = ''
    h.wallet.chainId = 1 // not where the pointer is recorded
    runOn(platform)
    render(<BackupPanel defaultOpen />)
    expect(await screen.findByText('None found')).toBeInTheDocument() // the fact itself stays
    expect(screen.queryByText('Not backed up') === null).toBe(gap)
    expect(screen.queryByText(/You’ll be asked to switch networks/) === null).toBe(gap)
  })

  it('Recovery codes', () => {
    runOn(platform)
    render(<WalletContext.Provider value={h.wallet}><RecoveryCodesPanel defaultOpen /></WalletContext.Provider>)
    said()
    offered('Unlock my saved codes')
    expect(screen.queryByText(/save its four words yourself/) !== null).toBe(gap)
  })

  it('a new open challenge: the member is told to keep the code, or it is backed up', async () => {
    runOn(platform)
    render(
      <WalletContext.Provider value={h.wallet}>
        <ClaimCodeResultPanel result={{ code: 'river tiger kite zoo', wagerId: 1n }} onDone={() => {}} />
      </WalletContext.Provider>
    )
    // On the web the backup starts by itself (and here has no authenticator to finish with).
    if (!gap) expect(await screen.findByRole('button', { name: /save encrypted backup/i })).toBeInTheDocument()
    expect(screen.queryByText(/cannot keep a copy of the code for you/) !== null).toBe(gap)
    offered(/save encrypted backup/i)
    if (gap) expect(screen.queryByText(/encrypted features are unavailable/i)).toBeNull()
  })

  it('sign-up says it, and still offers the account', () => {
    runOn(platform)
    render(<ConnectModal />)
    said()
    fireEvent.click(screen.getByRole('button', { name: 'Create a new account' }))
    expect(h.wallet.connectWallet).toHaveBeenCalledTimes(1)
  })
})

it('says nothing to a wallet that is not a passkey: its key does not come from one', async () => {
  runOn('ios')
  h.wallet.loginMethod = 'injected'
  render(<BackupPanel defaultOpen />)
  expect(await screen.findByRole('button', { name: 'Back up my data' })).toBeInTheDocument()
  expect(screen.queryByText(GAP)).toBeNull()
})

it('refuses with the app’s reason before any prompt or question, whatever calls it', async () => {
  runOn('ios')
  const getAssertion = vi.fn()
  const findSeedEvidence = vi.fn()
  const at = { account: ACCOUNT, credentialId: 'c', deps: { getAssertion, findSeedEvidence } }
  const refusal = { name: 'EncryptionUnavailable', message: expect.stringMatching(GAP) }
  await expect(resolveMasterSeed(at)).rejects.toMatchObject(refusal)
  await expect(readSeedPhrase(at)).rejects.toMatchObject(refusal)
  await expect(restoreSeedPhrase({ ...at, phrase: 'x' })).rejects.toMatchObject(refusal)
  await expect(initMasterSeed(at)).rejects.toMatchObject(refusal)
  await expect(
    encryptLegacySecretWithPasskey({ secret: 's', kind: 'privateKey', address: ACCOUNT, credentialId: 'c', deps: { getAssertion } })
  ).rejects.toMatchObject(refusal)
  expect(getAssertion).not.toHaveBeenCalled()
  expect(findSeedEvidence).not.toHaveBeenCalled()
  expect(capability({ account: ACCOUNT, credentialId: 'c' })).toEqual({ state: 'unavailable', reason: expect.stringMatching(GAP) })
})

describe('a passkey that makes its account’s key, in the iOS app (B-040)', () => {
  const KEY = { v: 1, iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA', seedId: 'a1b2c3d4' }
  beforeEach(() => {
    rememberCredential({
      credentialId: 'c', address: ACCOUNT, publicKey: { x: '0x1', y: '0x2' }, userId: bytesToBase64url(makeUserHandle(PASSKEY_KINDS.FIRST)),
    })
    // No key can get into this app today. A screen must not count on that.
    localStorage.setItem('fairwins.passkey.wrappedSeeds.v1', JSON.stringify({ [`${ACCOUNT.toLowerCase()}:c`]: KEY }))
    localStorage.setItem('fairwins.passkey.keyRegistration.v1', '{') // the card says so without a network read
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each([['ios', true], ['web', false]])('%s: the card offers no switch and no registration it cannot do', async (platform, gap) => {
    runOn(platform)
    render(<EncryptionPhrasePanel />)
    expect(screen.queryAllByText(GAP)).toHaveLength(gap ? 1 : 0)
    if (gap) {
      await new Promise((done) => setTimeout(done, 50))
      expect(screen.queryByRole('group', { name: 'Registered key' })).toBeNull()
      expect(screen.queryByRole('button', { name: /switch|register|check again|phrase$/i })).toBeNull()
    } else expect(await screen.findByRole('group', { name: 'Registered key' })).toBeInTheDocument()
  })

  it('sign-up says what the app cannot do and what the passkey still opens elsewhere, and marks it', () => {
    vi.stubEnv('VITE_PASSKEY_MAKES_KEY_ENABLED', 'true')
    runOn('ios')
    render(<ConnectModal />)
    expect(screen.getByText(GAP)).toBeInTheDocument()
    expect(screen.getByTestId('passkey-key-disclosure')).toHaveTextContent(/on any device where it syncs and that supports this/)
    fireEvent.click(screen.getByRole('button', { name: 'Create a new account' }))
    expect(h.wallet.connectWallet.mock.calls[0][1]).toEqual({ mode: 'sign-up', passkeyMakesKey: true })
  })

  it('no way to the key starts a passkey prompt', async () => {
    runOn('ios')
    const getAssertion = vi.fn()
    const deps = { getAssertion, held: { list: () => [KEY] } }
    const at = { account: ACCOUNT, credentialId: 'c', deps }
    const refusal = { name: 'EncryptionUnavailable', message: expect.stringMatching(GAP) }
    await expect(derivePasskeySeed({ ...at, requireOwn: vi.fn() })).rejects.toMatchObject(refusal)
    await expect(resolveMasterSeed(at)).rejects.toMatchObject(refusal)
    await expect(createMasterSeed(at)).rejects.toMatchObject(refusal)
    await expect(planSwitch({ ...at, ref: KEY.seedId })).rejects.toMatchObject(refusal)
    expect(getAssertion).not.toHaveBeenCalled()
  })
})
