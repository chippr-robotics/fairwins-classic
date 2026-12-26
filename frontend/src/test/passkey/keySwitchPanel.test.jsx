/**
 * B-042: the switch as a member makes it, with the real key store, crypto and checks. Only the
 * passkey prompt, the chain reads and the backup are stood in for.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { bytesToHex } from 'viem'

const h = vi.hoisted(() => ({
  wallet: {},
  getAssertion: vi.fn(),
  readContract: vi.fn(),
  sendCalls: vi.fn(),
  buildRegisterKeyCalls: vi.fn(),
  registerEncryptionKey: vi.fn(),
  getTxStatus: vi.fn(),
  networks: [], // by name, where passkeys can send
  sponsored: true,
}))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => h.wallet }))
vi.mock('../../lib/passkey/credentials', async (original) => ({ ...(await original()), getAssertion: h.getAssertion }))
vi.mock('../../lib/chains/readContract', async (original) => ({ ...(await original()), readContract: h.readContract }))
vi.mock('../../lib/backup/backupRegistry', async (original) => ({ ...(await original()), isBackupAvailable: () => true, readPointer: async () => null }))
vi.mock('../../config/passkeySupport', () => ({
  getPasskeySupport: (id) => ({ supported: h.networks.some((n) => getNetwork(id).name.includes(n)), sponsored: h.sponsored }),
  isPasskeySupported: () => false,
}))
vi.mock('../../lib/chains/publicClient', async (original) => ({ ...(await original()), getPublicClient: () => ({ getBalance: async () => 5n }) }))
vi.mock('../../lib/bitcoin/gatewayClient', () => ({ createBitcoinGatewayClient: () => ({ getTxStatus: h.getTxStatus }) }))
vi.mock('../../utils/keyRegistryService', async (original) => ({
  ...(await original()),
  buildRegisterKeyCalls: h.buildRegisterKeyCalls,
  registerEncryptionKey: h.registerEncryptionKey,
}))

import { axe } from 'vitest-axe'
import { getNetwork } from '../../config/networks'
import { registrationStore } from '../../lib/passkey/keyRegistration'
import EncryptionPhrasePanel from '../../components/account/EncryptionPhrasePanel'
import { rememberCredential } from '../../lib/passkey/credentials'
import { heldSeedStore, restoreMasterSeed, unwrapMasterSeed } from '../../lib/passkey/prfKeys'
import { seedId } from '../../lib/passkey/seedId'
import { pendingSendStore } from '../../lib/bitcoin/pendingSends'
import { deriveKeyPairFromSeed } from '../../utils/crypto/envelopeEncryption'

const ACCOUNT = '0x00000000000000000000000000000000000000AA'
const at = { account: ACCOUNT, credentialId: 'c' }
const OLD = new Uint8Array(32).fill(1)
const NEW = new Uint8Array(32).fill(2)
const name = (seed) => `Key ${seedId(seed).slice(0, 4)} ${seedId(seed).slice(4, 8)}`
const button = (label) => screen.getByRole('button', { name: label })
const inUse = async () => Array.from(await unwrapMasterSeed(at))

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  h.networks = []
  h.sponsored = true
  for (const fn of Object.values(h)) fn.mockReset?.()
  h.getAssertion.mockImplementation(async () => ({ prfOutput: new Uint8Array(32).fill(5) }))
  h.readContract.mockResolvedValue(bytesToHex(deriveKeyPairFromSeed(OLD).publicKey)) // OLD is registered
  h.wallet = { address: ACCOUNT, account: ACCOUNT, loginMethod: 'passkey', sendCalls: h.sendCalls }
  rememberCredential({ credentialId: 'c', address: ACCOUNT, publicKey: { x: '0x1', y: '0x2' }, prfCapable: true })
  await restoreMasterSeed({ ...at, seed: OLD })
})

const openReview = async () => {
  fireEvent.click(button(`Switch to ${name(NEW)}`))
  fireEvent.click(button(/check both with my passkey/i))
  return screen.findByText(/nothing has changed yet/i)
}

describe('switching keys from Recovery', () => {
  it('offers nothing to a member with one key', () => {
    render(<EncryptionPhrasePanel />)
    expect(screen.queryByText(/keys saved in this browser/i)).toBeNull()
  })

  it('shows both checks and what changes; where nothing can be registered it says so, and switches this browser alone', async () => {
    await restoreMasterSeed({ ...at, seed: NEW })
    h.getAssertion.mockClear()
    render(<EncryptionPhrasePanel />)
    const list = screen.getByRole('list', { name: /keys saved in this browser/i })
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(`${name(OLD)}In use`)

    expect(await openReview()).toHaveFocus()
    const now = within(screen.getByRole('region', { name: 'In use now' }))
    const then = within(screen.getByRole('region', { name: 'Switch to' }))
    expect(now.getAllByText(/^it is the encryption key registered on/i).length).toBeGreaterThan(0)
    expect(then.getAllByText(/^it is not the encryption key registered on/i).length).toBeGreaterThan(0)
    expect(now.getByText(/could not check it against your backup/i)).toBeInTheDocument()
    for (const topic of [/^bitcoin: /i, /^backup: /i, /^private terms and saved codes: /i]) {
      expect(screen.getByText(topic)).toBeInTheDocument()
    }
    expect(await inUse()).toEqual(Array.from(OLD))
    h.getAssertion.mockClear()

    expect(screen.getByText(/cannot be registered now/i)).toHaveTextContent(/passkeys cannot send transactions on/i)
    expect(screen.getByText(/^your other devices do not learn of it/i)).toHaveTextContent(/without a warning/i)
    fireEvent.click(button('Switch this browser only'))
    const done = await screen.findByText(/this browser now uses/i)
    expect(done).toHaveFocus()
    expect(done).toHaveTextContent(name(NEW))
    expect(done).toHaveTextContent(/still saved here/i)
    expect(done).toHaveTextContent(/it is not registered, so your other devices do not know about it/i)
    expect(h.getAssertion).not.toHaveBeenCalled() // the one prompt was for the check
    fireEvent.click(button('Done'))
    expect(button(`Switch to ${name(OLD)}`)).toBeInTheDocument()
    expect(await inUse()).toEqual(Array.from(NEW))

    expect(h.sendCalls).not.toHaveBeenCalled()
    expect(h.buildRegisterKeyCalls).not.toHaveBeenCalled()
    expect(h.registerEncryptionKey).not.toHaveBeenCalled()
  })

  it('cancelling after the checks changes nothing', async () => {
    await restoreMasterSeed({ ...at, seed: NEW })
    render(<EncryptionPhrasePanel />)
    await openReview()
    const before = { ...localStorage }
    fireEvent.click(button('Cancel'))
    expect({ ...localStorage }).toEqual(before)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    [{ ok: true, found: true, confirmed: false }, /^A Bitcoin send has not confirmed\. It can still go through\. You will not see it while the other key is in use; do not send it again\.$/],
    [{ ok: false, error: 'timeout' }, /^We could not check whether an earlier Bitcoin send has confirmed\. You will not see it.*do not send it again\.$/],
  ])('an unsettled Bitcoin send (%o) stops both steps until the member goes on', async (answer, text) => {
    await restoreMasterSeed({ ...at, seed: NEW })
    render(<EncryptionPhrasePanel />)
    await openReview()
    // First seen between the two steps.
    const txid = 'ab'.repeat(32)
    pendingSendStore().add(ACCOUNT, { networkId: 'bitcoin', txid })
    h.getTxStatus.mockResolvedValue(answer)
    fireEvent.click(button('Switch this browser only'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(text)
    expect(alert).toHaveFocus()
    expect(await inUse()).toEqual(Array.from(OLD))
    // Another one turns up while they read: consent to the first does not cover it.
    pendingSendStore().add(ACCOUNT, { networkId: 'bitcoin', txid: 'cd'.repeat(32) })
    fireEvent.click(button('Switch anyway'))
    await waitFor(() => expect(button('Switch anyway')).toBeEnabled())
    expect(await inUse()).toEqual(Array.from(OLD))
    fireEvent.click(button('Switch anyway'))
    expect(await screen.findByText(/this browser now uses/i)).toHaveTextContent(/do not send it again/i)
    expect(await inUse()).toEqual(Array.from(NEW))
    expect(pendingSendStore().list(ACCOUNT)).toHaveLength(2)
  })

  it.each([
    ['one is registered', () => bytesToHex(deriveKeyPairFromSeed(OLD).publicKey), /the key registered on .+ stays registered/i],
    ['none is registered', () => '0x', null],
  ])('what stays true without a registration: %s', async (_, answer, says) => {
    await restoreMasterSeed({ ...at, seed: NEW })
    h.readContract.mockImplementation(async () => answer())
    render(<EncryptionPhrasePanel />)
    await openReview()
    if (says) expect(screen.getByText(says)).toBeInTheDocument()
    else expect(screen.queryByText(/stays registered/i)).toBeNull()
  })

  it('saved keys without a name can be told apart, in the list and in the sheet', () => {
    for (const ct of ['a', 'b']) heldSeedStore().append(ACCOUNT, 'c', { v: 1, iv: 'x', ct, seedId: null })
    render(<EncryptionPhrasePanel />)
    expect(screen.getAllByRole('button', { name: /^switch to/i }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Switch to Unnamed key 1',
      'Switch to Unnamed key 2',
    ])
    fireEvent.click(button('Switch to Unnamed key 2'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Unnamed key 2')
  })

  it('a pending Bitcoin send is the reason given, and there is no prompt', async () => {
    await restoreMasterSeed({ ...at, seed: NEW })
    pendingSendStore().add(ACCOUNT, { networkId: 'bitcoin', txid: 'ab'.repeat(32) })
    h.getTxStatus.mockResolvedValue({ ok: true, found: true, confirmed: false })
    h.getAssertion.mockClear()
    render(<EncryptionPhrasePanel />)
    fireEvent.click(button(`Switch to ${name(NEW)}`))
    fireEvent.click(button(/check both with my passkey/i))
    expect(await screen.findByRole('alert')).toHaveTextContent(/a bitcoin send has not confirmed/i)
    expect(h.getAssertion).not.toHaveBeenCalled()
  })

  it('says when the key in use cannot be opened, and that it is kept', async () => {
    await restoreMasterSeed({ ...at, seed: NEW })
    const BLOBS = 'fairwins.passkey.wrappedSeeds.v1'
    const all = JSON.parse(localStorage.getItem(BLOBS))
    for (const blob of Object.values(all)) blob.ct = btoa('damaged')
    localStorage.setItem(BLOBS, JSON.stringify(all))
    render(<EncryptionPhrasePanel />)
    await openReview()
    expect(screen.getByRole('region', { name: 'In use now' })).toHaveTextContent(/cannot open this key any more\. it is kept/i)
  })

  it('a list that cannot be read is not "one key"', () => {
    localStorage.setItem('fairwins.passkey.heldSeeds.v1', '{broken')
    render(<EncryptionPhrasePanel />)
    expect(screen.getByRole('note')).toHaveTextContent(/could not be read/i)
  })

  it('a switch in another tab updates the list', async () => {
    await restoreMasterSeed({ ...at, seed: NEW })
    render(<EncryptionPhrasePanel />)
    const [{ v, iv, ct }] = heldSeedStore().list(ACCOUNT, 'c')
    const BLOBS = 'fairwins.passkey.wrappedSeeds.v1'
    window.dispatchEvent(new StorageEvent('storage', { key: BLOBS })) // this tab has seen the first copy
    const [old] = Object.values(JSON.parse(localStorage.getItem(BLOBS)))
    heldSeedStore().append(ACCOUNT, 'c', old)
    localStorage.setItem(BLOBS, JSON.stringify({ [`${ACCOUNT.toLowerCase()}:c`]: { v, iv, ct, seedId: seedId(NEW) } }))
    window.dispatchEvent(new StorageEvent('storage', { key: BLOBS }))
    await waitFor(() => expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(`${name(NEW)}In use`))
  })
})

/** Networks that take a passkey transaction, and a registry that remembers what it is told. */
describe('a switch that is registered (B-040)', () => {
  const key = (seed) => bytesToHex(deriveKeyPairFromSeed(seed).publicKey)
  let registered
  const included = async (_calls, { beforeSend }) => {
    beforeSend()
    registered = key(NEW)
    return { state: 'included' }
  }
  const go = () => button(/^register on .+ and switch$/i)

  beforeEach(async () => {
    h.networks = ['Amoy']
    registered = key(OLD)
    h.readContract.mockImplementation(async () => registered)
    h.buildRegisterKeyCalls.mockImplementation((publicKey) => [{ target: '0x1', data: bytesToHex(publicKey) }])
    h.sendCalls.mockImplementation(included)
    await restoreMasterSeed({ ...at, seed: NEW })
  })

  it('says what is sent, that it is public and who pays; then registers, switches, and says who knows', async () => {
    const { baseElement } = render(<EncryptionPhrasePanel />)
    await openReview()
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent(/one transaction on .*amoy.* registers key .+ in place of the key registered there now/i)
    expect(dialog).toHaveTextContent(/registering is public\. anyone can see/i)
    expect(dialog).toHaveTextContent(/fairwins pays the network fee\. if that is not possible, your account pays it in/i)
    expect(dialog).toHaveTextContent(/they do not switch by themselves/i)
    expect((await axe(baseElement)).violations).toEqual([])
    expect(h.sendCalls).not.toHaveBeenCalled()

    fireEvent.click(go())
    const done = await screen.findByText(/this browser now uses/i)
    expect(done).toHaveTextContent(/it is the registered key, so your other devices can see it/i)
    expect(h.sendCalls).toHaveBeenCalledTimes(1)
    expect(await inUse()).toEqual(Array.from(NEW))
    fireEvent.click(button('Done'))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Registered key' })).toBeNull())
  })

  it('a member who pays is told so, and not that FairWins does', async () => {
    h.sponsored = false
    render(<EncryptionPhrasePanel />)
    await openReview()
    expect(screen.getByRole('dialog')).toHaveTextContent(/your account pays the network fee, in/i)
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/fairwins pays/i)
  })

  it('a closed prompt changes nothing here, and the member can switch this browser alone', async () => {
    h.sendCalls.mockRejectedValue(Object.assign(new Error('x'), { name: 'CeremonyCancelled' }))
    render(<EncryptionPhrasePanel />)
    await openReview()
    fireEvent.click(go())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(/nothing was sent.*this browser has not switched.*may then still open the earlier key/i)
    expect(alert).toHaveFocus()
    expect(await inUse()).toEqual(Array.from(OLD))
    expect(go()).toBeEnabled()
    fireEvent.click(button('Switch this browser only'))
    expect(await screen.findByText(/this browser now uses/i)).toHaveTextContent(/it is not registered/i)
  })

  it('an unknown result is not sent again: the button asks the network, and switches once it is there', async () => {
    h.sendCalls.mockImplementation(async (_c, { beforeSend }) => {
      beforeSend()
      return { state: 'stalled' }
    })
    render(<EncryptionPhrasePanel />)
    await openReview()
    fireEvent.click(go())
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not know yet whether it went through.*do not send it again/i)
    const check = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Check again' })
    fireEvent.click(check())
    await waitFor(() => expect(check()).toBeEnabled())
    expect(await inUse()).toEqual(Array.from(OLD))
    registered = key(NEW)
    fireEvent.click(check())
    expect(await screen.findByText(/this browser now uses/i)).toHaveTextContent(/it is the registered key/i)
    expect(h.sendCalls).toHaveBeenCalledTimes(1)
  })

  it('switched alone while unknown: says so now, and on the card after a reload until it is confirmed', async () => {
    h.sendCalls.mockImplementation(async (_c, { beforeSend }) => {
      beforeSend()
      return { state: 'stalled' }
    })
    const first = render(<EncryptionPhrasePanel />)
    await openReview()
    fireEvent.click(go())
    await screen.findByRole('alert')
    fireEvent.click(button('Switch this browser only'))
    expect(await screen.findByText(/this browser now uses/i)).toHaveTextContent(/we do not know yet whether it was registered/i)
    first.unmount()

    render(<EncryptionPhrasePanel />)
    const card = await screen.findByRole('group', { name: 'Registered key' })
    expect(card).toHaveTextContent(new RegExp(`we sent a registration of ${name(NEW)} on .*amoy.*check again before you send another`, 'i'))
    expect(card).toHaveTextContent(new RegExp(`${name(OLD)} is registered for your account`, 'i'))
    registered = key(NEW)
    fireEvent.click(within(card).getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Registered key' })).toBeNull())
  })

  it('a local failure after the registration says which half is done', async () => {
    render(<EncryptionPhrasePanel />)
    await openReview()
    h.sendCalls.mockImplementation(async (calls, opts) => {
      const out = await included(calls, opts)
      // Another tab switched to something else while the member confirmed.
      const BLOBS = 'fairwins.passkey.wrappedSeeds.v1'
      const all = JSON.parse(localStorage.getItem(BLOBS))
      for (const blob of Object.values(all)) blob.ct = `${blob.ct}x`
      localStorage.setItem(BLOBS, JSON.stringify(all))
      return out
    })
    fireEvent.click(go())
    expect(await screen.findByText(/is registered, but this browser still uses the key it had/i)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/nothing was switched/i)
  })

  describe('the card', () => {
    const FOREIGN = `0x${'44'.repeat(32)}`
    const card = () => screen.findByRole('group', { name: 'Registered key' })
    beforeEach(async () => {
      // This browser opened both keys before, so it can name them.
      registrationStore().rememberKey(ACCOUNT, seedId(OLD), key(OLD))
      registrationStore().rememberKey(ACCOUNT, seedId(NEW), key(NEW))
    })

    it('another device switched to a saved key: names it and points at Switch', async () => {
      registered = key(NEW)
      render(<EncryptionPhrasePanel />)
      expect(await card()).toHaveTextContent(new RegExp(`${name(NEW)} is registered .+ choose switch beside it`, 'i'))
    })

    it('to a key this browser does not have: says so, and can register the one in use instead', async () => {
      registered = FOREIGN
      const { baseElement } = render(<EncryptionPhrasePanel />)
      expect(await card()).toHaveTextContent(/another encryption key is registered .+ restore that key here from its phrase/i)
      h.sendCalls.mockImplementation(async (_c, { beforeSend }) => {
        beforeSend()
        registered = key(OLD)
        return { state: 'included' }
      })
      fireEvent.click(button(`Register ${name(OLD)}`))
      const dialog = await screen.findByRole('dialog', { name: 'Register this key' })
      expect(dialog).toHaveTextContent(/registering is public/i)
      expect((await axe(baseElement)).violations).toEqual([])
      fireEvent.click(within(dialog).getByRole('button', { name: /^register on/i }))
      expect(await screen.findByText(/is now registered on/i)).toHaveTextContent(name(OLD))
      expect(await inUse()).toEqual(Array.from(OLD))
      fireEvent.click(button('Done'))
      await waitFor(() => expect(screen.queryByRole('group', { name: 'Registered key' })).toBeNull())
    })

    it('an unread registry is said, not guessed', async () => {
      h.readContract.mockRejectedValue(new Error('rpc'))
      render(<EncryptionPhrasePanel />)
      const status = await card()
      expect(status).toHaveTextContent(/could not check which key is registered/i)
      expect(status).not.toHaveTextContent(/is registered for your account|not registered/i)
      expect(within(status).queryByRole('button', { name: /^register/i })).toBeNull()
    })

    it('says nothing when the key in use is the registered one', async () => {
      render(<EncryptionPhrasePanel />)
      await waitFor(() => expect(h.readContract).toHaveBeenCalled())
      await new Promise((r) => setTimeout(r, 20))
      expect(screen.queryByRole('group', { name: 'Registered key' })).toBeNull()
    })
  })
})
