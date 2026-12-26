/**
 * B-040, second part: a key switch is registered, so that no other device opens the earlier key
 * unwarned. What must hold: never two sends for one unanswered question, never a claim that is not
 * confirmed, and this browser switches last.
 */
import { Buffer } from 'node:buffer'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  noteKeyOpened, onOtherKeyRegistered, planRegistration, registeredKeyStatus, registerKey, registrationStore, SEND_AGAIN_AFTER_MS,
} from '../keyRegistration'
import { applyKeySwitch, prepareKeySwitch, registerThenSwitch } from '../keySwitch'
import { resolveMasterSeed, restoreSeedPhrase } from '../encryption'
import { listSavedKeys, seedFromPrfOutput } from '../prfKeys'
import { publicKeyOf } from '../seedChecks'
import { seedToPhrase } from '../recoveryPhrase'
import { seedId } from '../seedId'
import { beginTx, failTx, getSnapshot } from '../txProgressBus'
import { PASSKEY_KINDS } from '../userHandle'
import { membershipChainId } from '../../../config/networks'
import { device, fakePasskey, memStorage } from '../../../test/fixtures/fakePasskey'
import { pendingSendStore } from '../../bitcoin/pendingSends'

const ACCOUNT = '0x00000000000000000000000000000000000000AA'
const NEW = new Uint8Array(32).fill(9)
const OLD_KEY = `0x${'11'.repeat(32)}`
const NEW_KEY = publicKeyOf(NEW)
const NETWORK = { 137: 'Polygon', 80002: 'Amoy', 63: 'Mordor' }
const check = (chainId, state, published) => ({ kind: 'registered-key', chainId, network: NETWORK[chainId], state, ...(published && { published }) })

const yes = () => ({ rail: 'passkey', available: true, reason: null })
const onlyOn = (...ids) => ({ resolveWriteRail: ({ chainId }) => ({ available: ids.includes(chainId) }) })
const free = { getPasskeySupport: () => ({ sponsored: true }), resolveWriteRail: yes }

afterEach(() => vi.restoreAllMocks())

describe('which networks a switch must write to', () => {
  const plan = (checks, deps = {}) => planRegistration({ account: ACCOUNT, checks, deps: { ...free, ...deps } })
  const chains = ({ targets }) => targets.map((t) => t.chainId)

  it('one transaction where the one registry holds another key, and it says which key that was', async () => {
    const p = await plan([check(137, 'differs', OLD_KEY), { kind: 'backup', state: 'match' }])
    expect(p).toMatchObject({ state: 'needed', left: [], targets: [{ chainId: 137, network: 'Polygon', published: OLD_KEY, sponsored: true, symbol: 'POL' }] })
    expect(p.targets).toHaveLength(1)
  })

  it('one where none is registered, though two networks could take it', async () => {
    expect(chains(await plan([check(63, 'none'), check(membershipChainId(), 'none')]))).toEqual([membershipChainId()])
  })

  it('every network that holds another key, so that none contradicts this one', async () => {
    expect(chains(await plan([check(80002, 'differs', OLD_KEY), check(63, 'differs', OLD_KEY)]))).toEqual([80002, 63])
    expect(chains(await plan([check(80002, 'match', NEW_KEY), check(63, 'differs', OLD_KEY)]))).toEqual([63])
    expect(chains(await plan([check(80002, 'none'), check(63, 'differs', OLD_KEY)]))).toEqual([63])
  })

  it('one that cannot be written to is named, and another one still carries the sign', async () => {
    const p = await plan([check(63, 'differs', OLD_KEY), check(80002, 'none')], onlyOn(80002))
    expect(chains(p)).toEqual([80002])
    expect(p.left).toEqual(['Mordor'])
  })

  it('nothing to send where it is registered already', async () => {
    expect(await plan([check(137, 'match', NEW_KEY)])).toMatchObject({ state: 'registered', targets: [], left: [] })
    expect(await plan([check(80002, 'match', NEW_KEY), check(63, 'none')])).toMatchObject({ state: 'registered', targets: [] })
  })

  it.each([
    ['the registry could not be read', [check(137, 'unreadable')], {}, /could not check which key is registered on Polygon/],
    ['passkeys cannot send there', [check(137, 'differs', OLD_KEY)], onlyOn(), /Passkeys cannot send transactions on Polygon/],
    ['the member would pay and has nothing', [check(137, 'differs', OLD_KEY)], { getPasskeySupport: () => ({ sponsored: false }), readBalance: async () => 0n }, /no POL on Polygon/],
  ])('says so before the switch when %s', async (_why, checks, deps, reason) => {
    const p = await plan(checks, deps)
    expect(p).toMatchObject({ state: 'unavailable', targets: [] })
    expect(p.reasons.join(' ')).toMatch(reason)
  })

  it('an unread balance is not an empty one, and an unsponsored one is never called sponsored', async () => {
    const p = await plan([check(137, 'none')], { getPasskeySupport: () => ({ sponsored: false }), readBalance: async () => { throw new Error('rpc') } })
    expect(p.targets).toMatchObject([{ chainId: 137, sponsored: false }])
  })
})

describe('sending one registration', () => {
  let registry, storage, store, clock, sendCalls
  const target = { chainId: 137, network: 'Polygon', published: OLD_KEY }
  const go = (extra = {}) =>
    registerKey({
      account: ACCOUNT, target, seedId: seedId(NEW), publicKey: NEW_KEY, sendCalls, ...extra,
      deps: { registrations: store, now: () => clock, readRegisteredKey: async () => registry(), ...extra.deps },
    })
  const code = (promise) => promise.then(() => 'done', (e) => e.code)
  /** A wallet that gets as far as the member's confirmation `signs` times. */
  const wallet = (then, signs = 1) =>
    vi.fn(async (_calls, { beforeSend, onState }) => {
      onState({ state: 'draft' })
      for (let i = 0; i < signs; i += 1) beforeSend()
      return then()
    })
  const fails = (message, extra) => () => { throw Object.assign(new Error(message), extra) }

  beforeEach(() => {
    registry = () => OLD_KEY
    storage = memStorage()
    store = registrationStore(storage)
    clock = 1_000_000
    sendCalls = wallet(() => ({ state: 'included' }))
  })

  it('goes to the named network, once, and is written down before it leaves', async () => {
    let atSend
    sendCalls = vi.fn(async (_c, { beforeSend }) => {
      expect(store.sent(ACCOUNT)).toEqual([])
      beforeSend()
      atSend = store.sent(ACCOUNT)
      return { state: 'included' }
    })
    await go()
    expect(atSend).toEqual([{ chainId: 137, seedId: seedId(NEW), publicKey: NEW_KEY, at: clock }])
    expect(store.sent(ACCOUNT)).toEqual([])
    const [[calls, opts]] = sendCalls.mock.calls
    expect(opts.chainId).toBe(137)
    expect(calls).toHaveLength(1)
    expect(calls[0].data).toContain(NEW_KEY.slice(2))
  })

  it('two taps are one registration', async () => {
    await Promise.all([go(), go()])
    expect(sendCalls).toHaveBeenCalledTimes(1)
  })

  it('sends nothing when it is registered already, and forgets the sent one', async () => {
    store.addSent(ACCOUNT, { chainId: 137, seedId: 'x', publicKey: NEW_KEY, at: 1 })
    registry = () => NEW_KEY
    await go()
    expect(sendCalls).not.toHaveBeenCalled()
    expect(store.sent(ACCOUNT)).toEqual([])
  })

  it('sends nothing when the registry cannot be read, or changed since the member looked', async () => {
    registry = () => { throw new Error('rpc') }
    expect(await code(go())).toBe('unread')
    registry = () => `0x${'22'.repeat(32)}`
    expect(await code(go())).toBe('changed')
    registry = () => new Promise(() => {})
    expect(await code(go({ deps: { deadlineMs: 5 } }))).toBe('unread')
    expect(sendCalls).not.toHaveBeenCalled()
  })

  it.each([
    ['the prompt was closed', () => wallet(fails('x', { cause: { name: 'CeremonyCancelled' } }), 0), 'not-sent'],
    ['there is no way to send', () => wallet(fails('No submission path'), 0), 'not-sent'],
    ['the network refused it', () => wallet(fails("AA21 didn't pay prefund")), 'refused'],
    ['it failed on chain', () => wallet(() => ({ state: 'failed' })), 'reverted'],
  ])('%s: known not to be registered, and can be tried again at once', async (_why, make, expected) => {
    sendCalls = make()
    expect(await code(go())).toBe(expected)
    expect(store.sent(ACCOUNT)).toEqual([])
    sendCalls = wallet(() => ({ state: 'included' }))
    expect(await code(go())).toBe('done')
  })

  it.each([
    ['it was not confirmed in time', () => wallet(() => ({ state: 'stalled' }))],
    ['the answer was lost', () => wallet(fails('fetch failed'))],
    ['a repeat was told the nonce is used', () => wallet(fails('FailedOp(0, "AA25")'))],
    ['the answer was lost, and the error text spells a code', () => wallet(fails('HTTP request failed. AA21', { cause: Object.assign(new Error('x'), { name: 'HttpRequestError' }) }))],
    ['an error nobody knows quotes hex that spells one', () => wallet(fails('Unknown answer to {"signature":"0xaa21"} from 12aa31'))],
    ['the sender itself says it does not know', () => wallet(fails('AA21', { code: 'OUTCOME_UNRESOLVED' }))],
    [
      'the answer to a sponsored one was lost, and its replacement was refused before it was signed',
      () =>
        vi.fn(async (_calls, { beforeSend, onState }) => {
          onState({ state: 'draft' })
          beforeSend()
          onState({ state: 'draft', sponsored: false })
          throw new Error("AA21 didn't pay prefund")
        }),
    ],
    ['a second operation was refused, and the first one said nothing', () => wallet(fails("AA21 didn't pay prefund"), 2)],
  ])('%s: unknown, survives a reload, and is never sent a second time by itself', async (_why, make) => {
    sendCalls = make()
    beginTx()
    failTx('fetch failed')
    expect(await code(go())).toBe('unsettled')
    // Nothing on screen may say "Nothing was sent. You can try again."
    if (sendCalls.mock.settledResults[0].type === 'rejected') expect(getSnapshot()).toBe(null)
    store = registrationStore(storage) // a reload
    sendCalls = wallet(() => ({ state: 'included' }))
    for (const again of [false, true]) {
      clock += 1000
      const err = await go({ again }).catch((e) => e)
      expect(err).toMatchObject({ code: 'unsettled', canSendAgain: false })
      expect(err.message).toMatch(/do not know yet.*do not send it again/i)
    }
    expect(sendCalls).not.toHaveBeenCalled()
    // Much later it is still only their choice.
    clock += SEND_AGAIN_AFTER_MS
    const later = await go().catch((e) => e)
    expect(later).toMatchObject({ code: 'unsettled', canSendAgain: true })
    expect(later.message).toMatch(/paid twice/)
    expect(sendCalls).not.toHaveBeenCalled()
    expect(await code(go({ again: true }))).toBe('done')
    expect(store.sent(ACCOUNT)).toEqual([])
  })

  it('an unknown one also holds back a different key on that network, and no other network', async () => {
    store.addSent(ACCOUNT, { chainId: 80002, seedId: 'b'.repeat(16), publicKey: OLD_KEY, at: clock })
    expect(await code(go())).toBe('done')
    store.addSent(ACCOUNT, { chainId: 137, seedId: 'b'.repeat(16), publicKey: OLD_KEY, at: clock })
    await expect(go()).rejects.toThrow(/registration of Key bbbb bbbb on Polygon/)
  })

  it('one that another tab sent during the prompt stops this one', async () => {
    sendCalls = vi.fn(async (_c, { beforeSend }) => {
      store.addSent(ACCOUNT, { chainId: 137, seedId: 'b'.repeat(16), publicKey: NEW_KEY, at: 5 })
      try {
        beforeSend()
      } catch (cause) {
        throw new Error('signer failed', { cause }) // as viem does
      }
      return { state: 'included' }
    })
    expect(await code(go())).toBe('unsettled')
    expect(store.sent(ACCOUNT)).toHaveLength(1)
  })

  it('a record that cannot be read or written stops the send', async () => {
    storage.setItem('fairwins.passkey.keyRegistration.v1', '{broken')
    expect(await code(go())).toBe('not-sent')
    storage.removeItem('fairwins.passkey.keyRegistration.v1')
    const reached = vi.fn(() => ({ state: 'included' }))
    sendCalls = wallet(reached)
    storage.setItem = () => { throw new Error('full') }
    expect(await code(go())).toBe('not-sent')
    expect(reached).not.toHaveBeenCalled()
  })
})

/** Two devices, one passkey, one registry between them. */
describe('a switch and the other devices', () => {
  const gateway = { getTxStatus: async () => ({ ok: true, found: true, confirmed: false }) }
  let passkey, first, chain, wallet

  const onChain = (d) => {
    const published = async () => chain.key
    const compare = async ({ publicKey }) => [
      chain.key === '0x' ? check(137, 'none') : check(137, chain.key === publicKey ? 'match' : 'differs', chain.key),
    ]
    Object.assign(d.deps, free, {
      gateway,
      pendingSends: pendingSendStore(d.storage),
      findSeedEvidence: async () => (chain.key === '0x' ? 'not-found' : 'exists-elsewhere'),
      checkSeed: async ({ seed }) => [...(await compare({ publicKey: publicKeyOf(seed) })), ...(d.backup ? [{ kind: 'backup', state: d.backup }] : [])],
      checkRegisteredKeys: compare,
      readRegisteredKey: published,
      noteKeyOpened: ({ account, seed, others }) =>
        noteKeyOpened({ account, seed, others, deps: { storage: d.storage, checkRegisteredKeys: compare } }),
    })
    return d
  }
  const newDevice = (opts) => onChain(device(passkey, opts))
  const prepare = async (d, seed) => prepareKeySwitch({ ...d.args, ref: seedId(seed) })
  const save = (d, seed) => restoreSeedPhrase({ ...d.args, phrase: seedToPhrase({ account: passkey.account, seed }).join(' ') })
  const switchTo = async (d, seed) => registerThenSwitch({ prepared: await prepare(d, seed), sendCalls: wallet, deps: d.deps })
  const inUse = (d) => listSavedKeys(d.args).inUse?.seedId

  beforeEach(async () => {
    passkey = fakePasskey({ kind: PASSKEY_KINDS.FIRST })
    first = await seedFromPrfOutput(Uint8Array.from(passkey.prf))
    chain = { key: publicKeyOf(first) }
    wallet = vi.fn(async (calls, { beforeSend }) => {
      beforeSend()
      chain.key = calls[0].data.includes(NEW_KEY.slice(2)) ? NEW_KEY : publicKeyOf(first)
      return { state: 'included' }
    })
  })

  it('this browser switches only after the network confirmed', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    let during
    const inner = wallet
    wallet = vi.fn(async (...args) => {
      const out = await inner(...args)
      during = inUse(a)
      return out
    })
    expect(await switchTo(a, NEW)).toEqual({ switched: true })
    expect(during).toBe(seedId(first))
    expect(inUse(a)).toBe(seedId(NEW))
    expect(chain.key).toBe(NEW_KEY)
  })

  it.each([
    ['refused', () => async () => { throw Object.assign(new Error('x'), { name: 'CeremonyCancelled' }) }],
    ['unknown', () => async (_c, { beforeSend }) => { beforeSend(); return { state: 'stalled' } }],
  ])('%s: this browser keeps its key, both stay saved, and it can still switch alone', async (_why, make) => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    wallet = make()
    const prepared = await prepare(a, NEW)
    await expect(registerThenSwitch({ prepared, sendCalls: wallet, deps: a.deps })).rejects.toMatchObject({ name: 'KeyRegistrationError' })
    expect(inUse(a)).toBe(seedId(first))
    await applyKeySwitch({ plan: prepared.plan, deps: a.deps })
    expect(inUse(a)).toBe(seedId(NEW))
    expect(listSavedKeys(a.args).saved.map((k) => k.seedId)).toContain(seedId(first))
    // What the card says from then on: registered is the other one, which is saved here.
    const status = await registeredKeyStatus({ account: passkey.account, seedId: seedId(NEW), deps: { ...a.deps, registrations: registrationStore(a.storage) } })
    expect(status.checks).toMatchObject([{ state: 'differs', seedId: seedId(first) }])
    expect(status.sent).toHaveLength(_why === 'unknown' ? 1 : 0)
  })

  it.each([[undefined], ['match']])("a new device does not open the first key again, though a backup (%s) still fits it", async (backup) => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    await switchTo(a, NEW)
    const b = newDevice()
    b.backup = backup
    b.deps.bitcoinLedger.set(passkey.account, 'bitcoin', { issued: [{}], seedId: seedId(first) })
    await expect(resolveMasterSeed(b.args)).rejects.toMatchObject({ code: 'passkey-key-differs' })
    expect(inUse(b)).toBeUndefined()
  })

  it('a device that already used the first key goes on, and the member hears about the other one', async () => {
    const heard = vi.fn()
    const stop = onOtherKeyRegistered(heard)
    const a = newDevice({ fresh: true })
    const b = newDevice({ evidence: 'exists-elsewhere' })
    await resolveMasterSeed(a.args)
    await resolveMasterSeed(b.args)
    await resolveMasterSeed(b.args)
    await new Promise((r) => setTimeout(r))
    expect(heard).not.toHaveBeenCalled()
    await save(a, NEW)
    await switchTo(a, NEW)
    expect(await resolveMasterSeed(b.args)).toEqual(first)
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ seedId: seedId(first), networks: ['Polygon'] }))
    await resolveMasterSeed(b.args)
    await new Promise((r) => setTimeout(r))
    stop()
    expect(heard).toHaveBeenCalledTimes(1)
    expect(chain.key).toBe(NEW_KEY) // it noticed, and did not register its own again
  })

  it('switching back registers again, and then a new device opens the first key', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    await switchTo(a, NEW)
    await switchTo(a, first)
    expect(chain.key).toBe(publicKeyOf(first))
    expect(wallet).toHaveBeenCalledTimes(2)
    expect(await resolveMasterSeed(newDevice().args)).toEqual(first)
  })

  it('a switch meets a later one from another device: nothing is sent over it unseen', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    const prepared = await prepare(a, NEW)
    chain.key = `0x${'33'.repeat(32)}`
    await expect(registerThenSwitch({ prepared, sendCalls: wallet, deps: a.deps })).rejects.toMatchObject({ code: 'changed' })
    expect(wallet).not.toHaveBeenCalled()
  })

  it('a Bitcoin send on its way stops it before anything is registered', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    const prepared = await prepare(a, NEW)
    a.deps.pendingSends.add(passkey.account, { networkId: 'bitcoin', txid: 'ab'.repeat(32) })
    await expect(registerThenSwitch({ prepared, sendCalls: wallet, deps: a.deps })).rejects.toMatchObject({ code: 'bitcoin-pending' })
    expect(wallet).not.toHaveBeenCalled()
  })

  it('two networks: one per step, the switch follows the last, and a done one is not sent again', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    const prepared = await prepare(a, NEW)
    prepared.registration = { targets: [80002, 137].map((chainId) => ({ chainId, network: NETWORK[chainId], published: chain.key })) }
    const registered = []
    const keys = { 80002: chain.key, 137: chain.key }
    a.deps.readRegisteredKey = async (_a, id) => keys[id]
    wallet = vi.fn(async (_c, { chainId, beforeSend }) => { beforeSend(); keys[chainId] = NEW_KEY; return { state: 'included' } })
    const step = () => registerThenSwitch({ prepared, registered, sendCalls: wallet, onRegistered: (id) => registered.push(id), deps: a.deps })
    expect(await step()).toEqual({ switched: false })
    expect(inUse(a)).toBe(seedId(first))
    expect(await step()).toEqual({ switched: true })
    expect(wallet.mock.calls.map(([, o]) => o.chainId)).toEqual([80002, 137])
  })

  it('keeps names and public keys only', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    await switchTo(a, NEW)
    const text = a.storage.getItem('fairwins.passkey.keyRegistration.v1')
    expect(text).toContain(NEW_KEY)
    for (const secret of [NEW, first, passkey.prf]) {
      for (const form of [Buffer.from(secret).toString('hex'), Buffer.from(secret).toString('base64'), [...secret].join(',')]) {
        expect(text).not.toContain(form)
      }
    }
  })
})
