/**
 * B-040 on screen: what a member is told about a key their passkey makes, with the real key store and
 * derivation. Only the passkey, the chain reads and the backup are stood in for.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { axe } from 'vitest-axe'
import { bytesToHex } from 'viem'

const h = vi.hoisted(() => ({ wallet: {}, account: {}, getAssertion: vi.fn(), readContract: vi.fn(), showNotification: vi.fn() }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => h.wallet }))
vi.mock('../../hooks/usePasskeyAccount', () => ({ usePasskeyAccount: () => h.account }))
vi.mock('../../hooks/useUI', async (original) => ({ ...(await original()), useNotification: () => ({ showNotification: h.showNotification }) }))
vi.mock('../../lib/passkey/credentials', async (original) => ({ ...(await original()), getAssertion: h.getAssertion }))
vi.mock('../../lib/chains/readContract', async (original) => ({ ...(await original()), readContract: h.readContract }))
vi.mock('../../lib/backup/backupRegistry', async (original) => ({ ...(await original()), isBackupAvailable: () => false }))

import ControllersPanel from '../../components/account/ControllersPanel'
import EncryptionPhrasePanel from '../../components/account/EncryptionPhrasePanel'
import PasskeyKeyNotice from '../../components/account/PasskeyKeyNotice'
import PasskeyKeyQuestion from '../../components/account/PasskeyKeyQuestion'
import { writeSession } from '../../connectors/passkey'
import { rememberCredential } from '../../lib/passkey/credentials'
import { resolveMasterSeed } from '../../lib/passkey/encryption'
import { markNewAccount } from '../../lib/passkey/newAccount'
import { restoreMasterSeed, seedFromPrfOutput, unwrapMasterSeed } from '../../lib/passkey/prfKeys'
import { seedId } from '../../lib/passkey/seedId'
import { PASSKEY_KINDS } from '../../lib/passkey/userHandle'
import { deriveKeyPairFromSeed } from '../../utils/crypto/envelopeEncryption'
import { fakePasskey } from '../fixtures/fakePasskey'

const OTHER = new Uint8Array(32).fill(9)
const button = (name) => screen.getByRole('button', { name })
let passkey
let at
let own
const name = (seed) => `Key ${seedId(seed).slice(0, 4)} ${seedId(seed).slice(4, 8)}`
const published = (seed) => h.readContract.mockResolvedValue(seed ? bytesToHex(deriveKeyPairFromSeed(seed).publicKey) : '0x')

async function signIn(kind) {
  passkey = fakePasskey({ kind })
  at = { account: passkey.account, credentialId: passkey.credentialId }
  own = await seedFromPrfOutput(Uint8Array.from(passkey.prf))
  h.getAssertion.mockImplementation(passkey.getAssertion)
  h.wallet = { address: passkey.account, account: passkey.account, loginMethod: 'passkey', provider: {}, sendCalls: vi.fn(async () => ({ state: 'included' })) }
  rememberCredential({ credentialId: passkey.credentialId, address: passkey.account, publicKey: passkey.publicKey, userId: passkey.userId, prfCapable: true })
  writeSession({ address: passkey.account, credentialId: passkey.credentialId, chainId: 137, loginMethod: 'passkey' })
}

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  vi.clearAllMocks()
  published(null)
  await signIn(PASSKEY_KINDS.FIRST)
})

describe('Encryption key phrase', () => {
  const MAKES = /your passkey makes it, on any device where the passkey syncs/i
  const STAYS = /saved only in the browser or app where it was set up/i

  it('says the passkey makes the key, and names the one in use', async () => {
    markNewAccount(at.account, at.credentialId)
    await resolveMasterSeed(at)
    render(<EncryptionPhrasePanel />)
    expect(screen.getByText(MAKES)).toHaveTextContent(/removing the passkey from your account does not undo that/i)
    expect(screen.queryByText(STAYS)).toBeNull()
    expect(screen.getByText(new RegExp(`in use here: ${name(own)}`, 'i'))).toBeInTheDocument()
  })

  it('does not say so of a key it did not make', async () => {
    await restoreMasterSeed({ ...at, seed: OTHER })
    render(<EncryptionPhrasePanel />)
    expect(screen.getByText(STAYS)).toBeInTheDocument()
    expect(screen.queryByText(MAKES)).toBeNull()
  })

  it.each([[undefined], [PASSKEY_KINDS.ADDED]])('keeps the old text for a passkey of kind %s', async (kind) => {
    await signIn(kind)
    render(<EncryptionPhrasePanel />)
    expect(screen.getByText(STAYS)).toBeInTheDocument()
  })

  it('a refused key can be compared and used, and the text does not speak of one in use', async () => {
    published(OTHER)
    await expect(resolveMasterSeed(at)).rejects.toMatchObject({ code: 'passkey-key-differs' })
    render(<EncryptionPhrasePanel />)
    expect(screen.getByText(/no key is in use here yet/i)).toBeInTheDocument()
    fireEvent.click(button(`Switch to ${name(own)}`))
    expect(screen.queryByText(/instead of the key in use/i)).toBeNull()
    expect(screen.queryByText(/have not written down the key in use/i)).toBeNull()
    fireEvent.click(button('Check it with my passkey'))
    await screen.findByText(/nothing has changed yet/i)
    expect(screen.getAllByText(/^it is not the encryption key registered on/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/other devices: they do not learn of this switch/i)).toBeInTheDocument()
    fireEvent.click(button('Switch to this key'))
    await screen.findByText(/this browser now uses/i)
    expect(await unwrapMasterSeed(at)).toEqual(own)
  })

  it('a switch on any other account says nothing about other devices', async () => {
    await signIn(undefined)
    await restoreMasterSeed({ ...at, seed: OTHER })
    await restoreMasterSeed({ ...at, seed: own })
    render(<EncryptionPhrasePanel />)
    fireEvent.click(button(`Switch to ${name(own)}`))
    fireEvent.click(button(/check both with my passkey/i))
    await screen.findByText(/nothing has changed yet/i)
    expect(screen.queryByText(/other devices:/i)).toBeNull()
  })
})

describe('Devices & controllers', () => {
  const show = (controllers, deps = {}) => {
    h.account = { isPasskeySession: true, deployed: true, controllers, controllerCount: controllers.length, refresh: vi.fn() }
    render(<ControllersPanel deps={deps} />)
    fireEvent.click(button(/devices & controllers/i))
  }
  const firstRow = () => ({ index: 0n, kind: 'passkey', label: 'First', ownerBytes: passkey.ownerBytes, credentialId: passkey.credentialId })
  const otherRow = { index: 1n, kind: 'passkey', label: 'Other', ownerBytes: `0x${'2'.repeat(128)}`, credentialId: null }
  const removal = (label) => {
    fireEvent.click(button(`Remove ${label}`))
    return screen.queryByTestId('removal-keeps-key')
  }

  it('says that removing the first passkey does not take the key back, and only for that one', () => {
    show([firstRow(), otherRow])
    expect(removal('First')).toHaveTextContent(/does not take your encryption key back/i)
    fireEvent.click(button('Keep it'))
    expect(removal('Other')).toBeNull()
  })

  it('knows the first passkey by its key when this browser has only the added one', async () => {
    const unknown = { ...firstRow(), credentialId: null }
    rememberCredential({ credentialId: 'cred-2', address: at.account, userId: fakePasskey({ kind: PASSKEY_KINDS.ADDED }).userId })
    writeSession({ address: at.account, credentialId: 'cred-2', chainId: 137, loginMethod: 'passkey' })
    show([unknown, otherRow])
    expect(removal('First')).toBeInTheDocument()
  })

  it.each([[PASSKEY_KINDS.FIRST, PASSKEY_KINDS.ADDED], [PASSKEY_KINDS.ADDED, PASSKEY_KINDS.ADDED], [undefined, undefined]])(
    'a passkey added in a session of kind %s gets kind %s',
    async (session, added) => {
      await signIn(session)
      const createCredential = vi.fn(async () => ({ credentialId: 'cred-new', publicKey: passkey.publicKey }))
      show([firstRow()], { createCredential })
      fireEvent.click(button('Add a passkey'))
      fireEvent.click(button('Create passkey'))
      await waitFor(() => expect(createCredential).toHaveBeenCalled())
      expect(createCredential.mock.calls[0][0].kind).toBe(added)
      await screen.findByText(added ? /keep your first passkey, which can/i : /keep the device that can/i)
    }
  )

  it('says nothing new for any other account', async () => {
    await signIn(undefined)
    show([firstRow(), otherRow])
    expect(removal('First')).toBeNull()
  })
})

it('the question says what we do not know, what to do, and what a passkey gives away', async () => {
  const onUse = vi.fn()
  const { baseElement } = render(<PasskeyKeyQuestion open onClose={() => {}} onUse={onUse} />)
  const sheet = within(screen.getByRole('dialog', { name: 'Use the key your passkey makes?' }))
  for (const said of [/no registered key and no backup/i, /switched to another key/i, /anyone who has this passkey/i, /does not undo that/i]) {
    expect(sheet.getByText(said)).toBeInTheDocument()
  }
  fireEvent.click(sheet.getByRole('button', { name: /use my passkey’s key/i }))
  expect(onUse).toHaveBeenCalled()
  expect((await axe(baseElement)).violations).toEqual([])
})

it('a browser that starts using the key because a published one fits tells the member', async () => {
  render(<PasskeyKeyNotice />)
  published(own)
  await act(() => resolveMasterSeed(at))
  expect(h.showNotification).toHaveBeenCalledWith(expect.stringContaining(name(own)), 'info', 0)
  expect(h.showNotification.mock.calls[0][0]).toMatch(/if you switched to another key on a different device, restore that one/i)
})
