/**
 * B-040: a new account's first passkey makes its encryption key. What must hold: never a second key in
 * silence, a switch wins, and nothing that is unread or unmarked is taken for a yes.
 *
 * The vectors are WALLET-BREAKING if changed. They were computed again outside this code base, with a
 * plain Python HKDF and X25519.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { deriveKeyPairFromSeed } from '../../../utils/crypto/envelopeEncryption'
import { createMasterSeed, readSeedPhrase, resolveMasterSeed, restoreSeedPhrase } from '../encryption'
import { applyKeySwitch, prepareKeySwitch } from '../keySwitch'
import { capability, listSavedKeys, seedFromPrfOutput } from '../prfKeys'
import { onPasskeyKeyUsed } from '../passkeyKeyEvents'
import { seedToPhrase } from '../recoveryPhrase'
import { seedId } from '../seedId'
import { PASSKEY_KINDS } from '../userHandle'
import { device, fakePasskey } from '../../../test/fixtures/fakePasskey'

const first = (opts) => fakePasskey({ kind: PASSKEY_KINDS.FIRST, ...opts })
const seedOf = (passkey) => seedFromPrfOutput(Uint8Array.from(passkey.prf))
const OTHER = new Uint8Array(32).fill(9)

/** Nothing in use and nothing random made: the only seed this browser may hold is the passkey's own. */
async function expectNoKeyInUse({ deps, args }, passkey) {
  const { inUse, saved } = listSavedKeys({ ...args })
  expect(inUse).toBe(null)
  const own = seedId(await seedOf(passkey))
  expect(saved.every((s) => s.seedId === own)).toBe(true)
  expect(deps.store.listCredentials(args.account)).toEqual([])
}

afterEach(() => vi.restoreAllMocks())

describe('the derivation', () => {
  it.each([
    [
      '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      'a6450442945f35c1bae8a28c96b561e67912bea255e52bd361252ef7ecd794b7',
      '1e98985445ac016a41eced70fa22398bc87acd66e3eb4ba04c4e47dc1869c462',
      '6564aabf5bd5abe712bf8411f3dbf1d4963e56c1664b2bb623bdc85f865ad20d',
    ],
    [
      'ff'.repeat(32),
      '9c4b6c933c8165392f613baa3ece3cd8a1eb6188b385c72d1d70c6f77ed92abc',
      '2c12ef61e36c28beb50060cb7e2f935c04dfc52b712bbd44a86da241880a3205',
      '5b40f9f07b92597de54c1b3cbc78bccb5e873fd5603eaa6e9c1d5342969b67d9',
    ],
  ])('PRF %s gives the pinned seed and registered key, and not the wrapping key', async (prf, seed, publicKey, kek) => {
    const made = await seedFromPrfOutput(hexToBytes(prf))
    expect(bytesToHex(made)).toBe(seed)
    expect(bytesToHex(deriveKeyPairFromSeed(made).publicKey)).toBe(publicKey)
    // The key that wraps the saved copy, from the same PRF output: another info string, another key.
    const wrapping = hkdf(sha256, hexToBytes(prf), new Uint8Array(32), new TextEncoder().encode('fairwins-kek-v1'), 32)
    expect(bytesToHex(wrapping)).toBe(kek)
    expect(kek).not.toBe(seed)
  })

  it.each([0, 16, 31, 33, 64])('refuses a PRF output of %i bytes', async (n) => {
    await expect(seedFromPrfOutput(new Uint8Array(n))).rejects.toThrow(/32-byte/)
  })
})

describe('a new account', () => {
  it('gets the key its passkey makes, saved like any other, with one prompt', async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    const seed = await resolveMasterSeed(d.args)
    expect(seed).toEqual(await seedOf(passkey))
    expect(passkey.prompts).toBe(1)
    // The saved copy opens to the same seed.
    expect(await resolveMasterSeed(d.args)).toEqual(seed)
    expect(listSavedKeys(d.args)).toEqual({ inUse: { seedId: seedId(seed) }, saved: [] })
  })

  it.each(['unverified', 'records-unreadable'])('%s does not stop it, as before', async (evidence) => {
    const passkey = first()
    expect(await resolveMasterSeed(device(passkey, { fresh: true, evidence }).args)).toEqual(await seedOf(passkey))
  })

  it('is compared after all when a key is already published', async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true, evidence: 'exists-elsewhere', published: ['differs'] })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-differs' })
    await expectNoKeyInUse(d, passkey)
  })

  it('stores, logs and reports neither the seed nor the PRF output, and wipes the PRF output', async () => {
    const logs = ['log', 'warn', 'error', 'info', 'debug'].map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    const passkey = first()
    const seed = await seedOf(passkey)
    const open = device(passkey, { fresh: true })
    await resolveMasterSeed(open.args)
    expect(passkey.lastPrf).toEqual(new Uint8Array(32))
    const refused = device(passkey, { evidence: 'exists-elsewhere', published: ['differs'] })
    const err = await resolveMasterSeed(refused.args).catch((e) => e)
    expect(passkey.lastPrf).toEqual(new Uint8Array(32))
    const seen = [open.storage.dump(), refused.storage.dump(), JSON.stringify(err), err.message, JSON.stringify(logs.map((l) => l.mock.calls))].join()
    for (const secret of [seed, passkey.prf]) {
      for (const form of [bytesToHex(secret), btoa(String.fromCharCode(...secret)), [...secret].join(',')]) {
        expect(seen).not.toContain(form)
      }
    }
  })
})

describe('the same passkey on another device', () => {
  it('opens the same key when a published one fits, and says so', async () => {
    const passkey = first()
    const told = vi.fn()
    const stop = onPasskeyKeyUsed(told)
    const seed = await resolveMasterSeed(device(passkey, { evidence: 'exists-elsewhere', published: ['match', 'none'] }).args)
    stop()
    expect(seed).toEqual(await seedOf(passkey))
    expect(told).toHaveBeenCalledWith({ seedId: seedId(seed) })
  })

  it('asks the member when nothing is published, without a prompt, and makes nothing', async () => {
    const passkey = first()
    const d = device(passkey)
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ name: 'EncryptionUnavailable', code: 'passkey-key-asked', canCreate: true })
    expect(passkey.prompts).toBe(0)
    await expectNoKeyInUse(d, passkey)
    // Their yes opens the passkey's key. It never makes another.
    expect(await createMasterSeed(d.args)).toEqual(await seedOf(passkey))
  })

  it('asks when a record here proves a key existed but nothing can be compared with it', async () => {
    const d = device(first(), { evidence: 'exists-elsewhere', published: ['none', 'none'] })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-asked', canCreate: true })
  })

  it.each([[['differs']], [['match', 'differs']], [['unreadable', 'differs']]])(
    'refuses on another key (%j), also after a yes, and sets its own aside',
    async (published) => {
      const passkey = first()
      const d = device(passkey, { evidence: 'exists-elsewhere', published })
      for (const open of [resolveMasterSeed, createMasterSeed, resolveMasterSeed]) {
        await expect(open(d.args)).rejects.toMatchObject({ code: 'passkey-key-differs', canCreate: false })
      }
      await expectNoKeyInUse(d, passkey)
      expect(d.deps.held.list(passkey.account, passkey.credentialId)).toHaveLength(1)
    }
  )

  it.each([[['unreadable']], [['match', 'unreadable']]])('a failed read (%j) is neither a yes nor a no, and can be tried again', async (published) => {
    const passkey = first()
    const d = device(passkey, { evidence: 'unverified', published })
    for (const open of [resolveMasterSeed, createMasterSeed]) {
      await expect(open(d.args)).rejects.toMatchObject({ code: 'passkey-key-unread', canCreate: false })
    }
    await expectNoKeyInUse(d, passkey)
    d.deps.checkSeed = async () => [{ state: 'match' }]
    expect(await resolveMasterSeed(d.args)).toEqual(await seedOf(passkey))
    // The copy set aside became the one in use. It is not listed as a second key.
    expect(listSavedKeys(d.args).saved).toEqual([])
  })

  it('shows its phrase there under the same rules', async () => {
    const passkey = first()
    const words = seedToPhrase({ account: passkey.account, seed: await seedOf(passkey) })
    await expect(readSeedPhrase(device(passkey).args)).rejects.toMatchObject({ code: 'passkey-key-asked' })
    expect(await readSeedPhrase(device(passkey, { evidence: 'exists-elsewhere', published: ['match'] }).args)).toEqual(words)
  })

  it('another tab that saved a key during the prompt wins', async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    const phrase = seedToPhrase({ account: passkey.account, seed: OTHER }).join(' ')
    d.deps.getAssertion = async () => {
      d.deps.getAssertion = passkey.getAssertion
      await restoreSeedPhrase({ ...d.args, phrase })
      return passkey.getAssertion()
    }
    expect(await resolveMasterSeed(d.args)).toEqual(OTHER)
  })
})

describe('a key switch wins (B-042)', () => {
  const gateway = { getTxStatus: async () => ({ ok: true }) }
  const pendingSends = { list: () => [], forget: () => {} }

  it('stays on the device that switched, whatever the passkey makes', async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    await resolveMasterSeed(d.args)
    await restoreSeedPhrase({ ...d.args, phrase: seedToPhrase({ account: passkey.account, seed: OTHER }).join(' ') })
    const { plan } = await prepareKeySwitch({ ...d.args, ref: seedId(OTHER), deps: { ...d.deps, gateway, pendingSends } })
    await applyKeySwitch({ plan, deps: { ...d.deps, gateway, pendingSends } })
    expect(await resolveMasterSeed(d.args)).toEqual(OTHER)
    expect(await createMasterSeed(d.args)).toEqual(OTHER)
  })

  it('on a new device a refused key can be compared and used by the member, with none in use before', async () => {
    const passkey = first()
    const d = device(passkey, { evidence: 'exists-elsewhere', published: ['differs'] })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-differs' })
    const [{ ref }] = listSavedKeys(d.args).saved
    const { plan, current, currentUnopened } = await prepareKeySwitch({ ...d.args, ref, deps: { ...d.deps, gateway, pendingSends } })
    expect([current, currentUnopened]).toEqual([null, false])
    await applyKeySwitch({ plan, deps: { ...d.deps, gateway, pendingSends } })
    expect(await resolveMasterSeed(d.args)).toEqual(await seedOf(passkey))
  })

  it.each([
    ['a Bitcoin wallet of another key', (d) => d.deps.bitcoinLedger.set(d.args.account, 'bitcoin', { issued: [{}], seedId: seedId(OTHER) })],
    ['a Bitcoin wallet that names no key', (d) => d.deps.bitcoinLedger.set(d.args.account, 'bitcoin', { issued: [{}] })],
    ['another saved key', (d) => d.deps.held.append(d.args.account, d.args.credentialId, { ct: 'x', iv: 'y', seedId: seedId(OTHER) })],
    ['a key of another passkey', (d) => d.deps.store.set(d.args.account, 'cred-2', { ct: 'x', iv: 'y', seedId: seedId(OTHER) })],
    ['a key nobody identified', (d) => d.deps.store.set(d.args.account, 'cred-2', { ct: 'x', iv: 'y' })],
    ['saved codes locked with another key', (d) => Object.assign(d.deps, { hasVault: () => true, hasLockedEntries: () => true })],
  ])('%s in this browser counts as another key', async (_what, leave) => {
    const passkey = first()
    // Even for an account made moments ago, and even though a published key fits.
    for (const fresh of [true, false]) {
      const d = device(passkey, { evidence: 'exists-elsewhere', published: ['match'], fresh })
      leave(d)
      await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-differs' })
      expect(d.deps.store.get(passkey.account, passkey.credentialId)).toBe(null)
    }
  })

  it('a copy of another passkey alone is enough, though the account is new and nothing is published', async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    d.deps.store.set(passkey.account, 'cred-2', { ct: 'x', iv: 'y', seedId: seedId(OTHER) })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-differs' })
  })

  it("another passkey's copy of the SAME key is no obstacle", async () => {
    const passkey = first()
    const d = device(passkey, { published: ['match'] })
    d.deps.store.set(passkey.account, 'cred-2', { ct: 'x', iv: 'y', seedId: seedId(await seedOf(passkey)) })
    expect(capability({ ...d.args }).state).toBe('uninitialized')
    expect(await resolveMasterSeed(d.args)).toEqual(await seedOf(passkey))
  })
})

describe('an answer that is not good enough makes nothing', () => {
  it.each([
    ['the user was not verified', { flags: 0x01 }],
    ['the PRF output is short', { prf: new Uint8Array(31).fill(5) }],
    ['the PRF output is long', { prf: new Uint8Array(64).fill(5) }],
    ['another key signed it', { signWith: new Uint8Array(32).fill(8) }],
  ])('%s', async (_why, wrong) => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    Object.assign(passkey, wrong)
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'passkey-key-no-proof' })
    expect(listSavedKeys(d.args)).toEqual({ inUse: null, saved: [] })
  })

  it('a passkey that returns no PRF output keeps the answer it always had', async () => {
    const passkey = first()
    passkey.prf = null
    const d = device(passkey, { fresh: true })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ name: 'EncryptionUnavailable', code: 'unavailable' })
    expect(listSavedKeys(d.args)).toEqual({ inUse: null, saved: [] })
  })

  it("in a session on an account that is not this passkey's own", async () => {
    const passkey = first()
    const d = device(passkey, { fresh: true })
    for (const open of [resolveMasterSeed, createMasterSeed]) {
      await expect(open({ ...d.args, account: fakePasskey({ secret: 3 }).account })).rejects.toMatchObject({ code: 'passkey-key-not-its-account' })
    }
    expect(passkey.prompts).toBe(0)
  })
})

describe('passkeys that make no key', () => {
  it('an added one never makes any, not even a random one', async () => {
    const d = device(fakePasskey({ kind: PASSKEY_KINDS.ADDED }), { fresh: true })
    for (const open of [resolveMasterSeed, createMasterSeed]) {
      await expect(open(d.args)).rejects.toMatchObject({ code: 'passkey-key-added', canCreate: false })
    }
    expect(listSavedKeys(d.args)).toEqual({ inUse: null, saved: [] })
  })

  it('one marked by a newer version makes none in this one', async () => {
    const passkey = first()
    passkey.userId = btoa('FWPK\x02\x01\x00\x00' + 'r'.repeat(16))
    const d = device(passkey, { fresh: true })
    for (const open of [resolveMasterSeed, createMasterSeed]) {
      await expect(open(d.args)).rejects.toMatchObject({ code: 'passkey-key-newer' })
    }
    expect(listSavedKeys(d.args)).toEqual({ inUse: null, saved: [] })
  })

  it('a mark this browser did not know is found in the answer, before a random seed is made', async () => {
    const passkey = first()
    const d = device(passkey, { knowsHandle: false })
    await expect(createMasterSeed(d.args)).rejects.toMatchObject({ code: 'marked-passkey' })
    expect(passkey.lastPrf).toEqual(new Uint8Array(32))
    expect(listSavedKeys(d.args)).toEqual({ inUse: null, saved: [] })
    expect(await createMasterSeed(d.args)).toEqual(await seedOf(passkey))
  })

  it('an unmarked one gets a random seed after the same question as before, never its own', async () => {
    const passkey = fakePasskey()
    await expect(resolveMasterSeed(device(passkey).args)).rejects.toMatchObject({ code: 'not-found', canCreate: true })
    const seeds = [await createMasterSeed(device(passkey).args), await resolveMasterSeed(device(passkey, { fresh: true }).args)]
    const own = await seedOf(passkey)
    expect(seeds.map(seedId)).not.toContain(seedId(own))
    expect(seedId(seeds[0])).not.toBe(seedId(seeds[1]))
    // And it is not opened by a published key either: today's answer stands.
    const d = device(passkey, { evidence: 'exists-elsewhere', published: ['match'] })
    await expect(resolveMasterSeed(d.args)).rejects.toMatchObject({ code: 'exists-elsewhere' })
  })
})
