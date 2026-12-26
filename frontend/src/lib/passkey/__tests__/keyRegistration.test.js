/**
 * B-040, second part: a key switch is registered, so that no other device opens the earlier key
 * unwarned. What must hold: never two sends for one unanswered question, never a claim that is not
 * confirmed, and this browser switches last.
 */
import { Buffer } from 'node:buffer'
import { decodeFunctionData, parseAbi } from 'viem'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  noteKeyOpened, onOtherKeyRegistered, planRegistration, registeredKeyStatus, registerKey, registrationStore, SEND_AGAIN_AFTER_MS,
  stopShowingSent,
} from '../keyRegistration'
import { applyKeySwitch, prepareKeySwitch, registerThenSwitch } from '../keySwitch'
import { resolveMasterSeed, restoreSeedPhrase } from '../encryption'
import { listSavedKeys, seedFromPrfOutput } from '../prfKeys'
import { publicKeyOf } from '../seedChecks'
import { seedToPhrase } from '../recoveryPhrase'
import { seedId } from '../seedId'
import { sendPasskeyBatch } from '../sendBatch'
import { CeremonyCancelled } from '../credentials'
import { PASSKEY_KINDS } from '../userHandle'
import { getCurrentDocument } from '../../../utils/legalDocs'
import { membershipChainId } from '../../../config/networks'
import { bundlerRail, httpAnswer, rpcAnswer } from '../../../test/fixtures/bundler'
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
const free = { getPasskeySupport: () => ({ sponsored: true }), resolveWriteRail: yes, readBalance: async () => 5n }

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

  it('a sponsored one says when the account could not pay by itself, and only if that is known', async () => {
    const empty = async (readBalance) => (await plan([check(137, 'none')], { readBalance })).targets[0].empty
    expect(await empty(async () => 0n)).toBe(true)
    expect(await empty(async () => 5n)).toBe(false)
    expect(await empty(async () => { throw new Error('rpc') })).toBe(false)
  })
})

describe('sending one registration', () => {
  let registry, storage, store, clock, sendCalls
  const target = { chainId: 137, network: 'Polygon', published: OLD_KEY }
  const go = (extra = {}) =>
    registerKey({
      account: ACCOUNT, target, seedId: seedId(NEW), publicKey: NEW_KEY, sendCalls, ...extra,
      deps: { registrations: store, now: () => clock, readRegisteredKey: async () => registry(), readBalance: async () => 5n, ...extra.deps },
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
  /** The bundler's own word, as the app reads it. */
  const refuses = () => { throw rpcAnswer(-32500, "UserOperation reverted during simulation with reason: AA21 didn't pay prefund") }
  /** What `sendBatch` throws when any attempt may have landed. */
  const unresolved = (cause) => () => { throw Object.assign(new Error('This may have gone through.', { cause }), { code: 'OUTCOME_UNRESOLVED' }) }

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

  it('records the Terms in force with the key, as both sheets tell the member', async () => {
    await go()
    const [[[{ data }]]] = sendCalls.mock.calls
    const abi = parseAbi(['function registerKeyWithEligibility(bytes publicKey, bytes32 termsVersionHash)'])
    const { args } = decodeFunctionData({ abi, data }) // throws for any other function
    expect([...args]).toEqual([NEW_KEY, `0x${getCurrentDocument('terms').hash.replace(/^0x/, '')}`])
  })

  it('a registration of another key at the same moment does not borrow the answer of the first', async () => {
    const answers = await Promise.all([code(go()), code(go({ seedId: 'b'.repeat(16), publicKey: `0x${'bb'.repeat(32)}` }))])
    // The second stops before it leaves, because the first one is on its way.
    expect(answers).toEqual(['done', 'unsettled'])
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
    ['the network refused it', () => wallet(refuses), 'refused'],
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
    ['the sender does not know', () => wallet(unresolved(httpAnswer(503, 'down')))],
    ['the sender does not know, though the last attempt was refused', () => wallet(unresolved(rpcAnswer(-32500, 'AA21')), 2)],
    ['the sender does not know, and the prompt for the last attempt was closed', () => wallet(unresolved(new CeremonyCancelled()))],
    ['an error that says neither', () => wallet(fails('Unknown answer to {"signature":"0xaa21"}, AA21'))],
  ])('%s: unknown, survives a reload, and is never sent a second time by itself', async (_why, make) => {
    sendCalls = make()
    expect(await code(go())).toBe('unsettled')
    store = registrationStore(storage) // a reload
    sendCalls = wallet(() => ({ state: 'included' }))
    for (const again of [false, true]) {
      clock += 1000
      const err = await go({ again }).catch((e) => e)
      expect(err).toMatchObject({ code: 'unsettled', canSendAgain: false })
      expect(err.message).toMatch(/do not know yet.*do not send another one now/i)
    }
    expect(sendCalls).not.toHaveBeenCalled()
    // Much later it is still only their choice.
    clock += SEND_AGAIN_AFTER_MS
    const later = await go().catch((e) => e)
    expect(later).toMatchObject({ code: 'unsettled', canSendAgain: true })
    expect(later.message).toMatch(/fee is paid for each/)
    expect(sendCalls).not.toHaveBeenCalled()
    expect(await code(go({ again: true }))).toBe('done')
    expect(store.sent(ACCOUNT)).toEqual([])
  })

  describe('through the real sender', () => {
    const through = (answers, account) => {
      const { sent, buildAccount } = bundlerRail({ 'a.test': answers })
      sendCalls = vi.fn((calls, { beforeSend, onState }) =>
        sendPasskeyBatch({
          chainId: 137, address: ACCOUNT, calls, beforeSend, onState,
          deps: {
            knownCredentials: () => [{ address: ACCOUNT, credentialId: 'c', publicKey: { x: '0x1', y: '0x2' } }],
            probeRelayer: async () => ({ healthy: false }),
            probeBundler: async () => ({ healthy: true }),
            resolveOwnerIndex: async () => 0,
            buildAccount: buildAccount(account),
          },
        })
      )
      return sent
    }
    const NO_DEPOSIT = { rpc: [-32500, 'AA31 paymaster deposit too low'] }
    const NO_COIN = { rpc: [-32500, "AA21 didn't pay prefund"] }
    const closedAtSecond = { sign: (pays) => { if (!pays) throw new CeremonyCancelled() } }
    afterEach(() => vi.unstubAllGlobals())

    it.each([
      ['both refused', [NO_DEPOSIT, NO_COIN], {}, 'refused', 0],
      ['refused, then the second prompt closed', [NO_DEPOSIT], closedAtSecond, 'refused', 0],
      ['no answer, then refused', ['silent', NO_COIN], {}, 'unsettled', 1],
      ['no answer, then the second prompt closed', ['silent'], closedAtSecond, 'unsettled', 1],
      ['a page that spells a refusal', [{ page: [502, '8c AA21 b0'] }], { sponsored: false }, 'unsettled', 1],
      ['the nonce is used already', [{ rpc: [-32500, 'AA25 invalid account nonce'] }], { sponsored: false }, 'unsettled', 1],
      ['refused, then taken', [NO_DEPOSIT, { hash: '0x1' }], {}, 'done', 0],
    ])('%s', async (_name, answers, account, expected, kept) => {
      const sent = through([...answers], account)
      expect(await code(go())).toBe(expected)
      expect(store.sent(ACCOUNT)).toHaveLength(kept)
      expect(new Set(sent.map((s) => s.nonce)).size).toBe(1) // two attempts, and only one can count
    })
  })

  it('an unknown one also holds back a different key on that network, and no other network', async () => {
    store.addSent(ACCOUNT, { chainId: 80002, seedId: 'b'.repeat(16), publicKey: OLD_KEY, at: clock })
    expect(await code(go())).toBe('done')
    store.addSent(ACCOUNT, { chainId: 137, seedId: 'b'.repeat(16), publicKey: `0x${'bb'.repeat(32)}`, at: clock })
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
    for (const damaged of ['{broken', '[]', ...[{ sent: 5 }, { sent: [null] }, { keys: [] }].map((mine) => JSON.stringify({ [ACCOUNT.toLowerCase()]: mine }))]) {
      storage.setItem('fairwins.passkey.keyRegistration.v1', damaged)
      await expect(go()).rejects.toMatchObject({ code: 'not-sent', message: expect.stringMatching(/record of key registrations is damaged/) })
    }
    expect(sendCalls).not.toHaveBeenCalled()
    storage.removeItem('fairwins.passkey.keyRegistration.v1')
    const reached = vi.fn(() => ({ state: 'included' }))
    sendCalls = wallet(reached)
    storage.setItem = () => { throw new Error('full') }
    expect(await code(go())).toBe('not-sent')
    expect(reached).not.toHaveBeenCalled()
  })

  it('a record that breaks during the send does not deny what the network confirmed', async () => {
    sendCalls = wallet(() => {
      storage.setItem('fairwins.passkey.keyRegistration.v1', '{broken')
      return { state: 'included' }
    })
    expect(await code(go())).toBe('done')
    registry = () => NEW_KEY
    expect(await code(go())).toBe('done')
  })

  const sentBefore = (facts) => store.addSent(ACCOUNT, { chainId: 137, seedId: 'b'.repeat(16), publicKey: `0x${'bb'.repeat(32)}`, at: clock, ...facts })

  it('every unanswered one must be old before another may be sent', async () => {
    sentBefore({ at: clock - SEND_AGAIN_AFTER_MS })
    sentBefore({ at: clock })
    expect(await go({ again: true }).catch((e) => e)).toMatchObject({ code: 'unsettled', canSendAgain: false })
    clock += SEND_AGAIN_AFTER_MS
    expect(await code(go({ again: true }))).toBe('done')
  })

  it('an unanswered one for another key: says that it can undo the new one, and is not forgotten after it', async () => {
    sentBefore()
    clock += SEND_AGAIN_AFTER_MS
    const err = await go().catch((e) => e)
    expect(err).toMatchObject({ code: 'unsettled', canSendAgain: true, otherKey: true })
    expect(err.message).toMatch(/can also go through after a newer one\. Then Key bbbb bbbb is the registered key again/)
    expect(err.message).not.toMatch(/fee is paid/)
    expect(await code(go({ again: true }))).toBe('done')
    expect(store.sent(ACCOUNT)).toMatchObject([{ seedId: 'b'.repeat(16) }])
  })

  it('a clock that was set back does not hold the member for good', async () => {
    sentBefore({ at: clock + SEND_AGAIN_AFTER_MS * 100, sponsored: true })
    expect(await go().catch((e) => e)).toMatchObject({ code: 'unsettled', canSendAgain: true })
  })

  it('one that arrived holds nothing back, whichever key it was for', async () => {
    sentBefore({ publicKey: OLD_KEY })
    expect(await code(go())).toBe('done')
  })

  it.each([
    ['closed prompt', () => wallet(fails('x', { name: 'CeremonyCancelled' }), 0)],
    ['nothing to send with', () => wallet(fails('No submission path'), 0)],
    ['refused', () => wallet(refuses)],
    ['reverted', () => wallet(() => ({ state: 'failed' }))],
  ])('%s: speaks about this one only, and says that the earlier one is still out', async (_why, make) => {
    sendCalls = make()
    const alone = await go().catch((e) => e)
    expect(alone.message).toMatch(/this registration/i)
    expect(alone.message).not.toMatch(/nothing was|earlier/i)
    sentBefore()
    clock += SEND_AGAIN_AFTER_MS
    expect((await go({ again: true }).catch((e) => e)).message).toMatch(/this registration.*The earlier one can still go through\.$/i)
  })

  it.each([
    [{ sponsored: true, symbol: 'POL' }, 0n, /no POL on Polygon, so this works only when FairWins pays/],
    [{ sponsored: false, symbol: 'POL' }, 0n, /no POL on Polygon to pay the network fee/],
    [{ sponsored: true, symbol: 'POL' }, 5n, null],
  ])('says that the account cannot pay when that is known (%o, %s)', async (terms, balance, says) => {
    for (const signs of [0, 1]) {
      sendCalls = wallet(refuses, signs)
      const { message } = await go({ target: { ...target, ...terms }, deps: { readBalance: async () => balance } }).catch((e) => e)
      if (says) expect(message).toMatch(says)
      else expect(message).not.toMatch(/has no POL/)
    }
  })

  describe('one that never arrives', () => {
    const states = { 137: 'differs' }
    const status = () =>
      registeredKeyStatus({
        account: ACCOUNT,
        seedId: seedId(NEW),
        deps: { registrations: store, now: () => clock, checkRegisteredKeys: async () => [check(137, states[137], states[137] === 'differs' ? OLD_KEY : undefined)] },
      })
    const ages = async () => (await status()).sent.map((s) => s.age)
    /** Sent, and never confirmed. `sponsored`: what the sender said about it when it left. */
    const stall = async (sponsored) => {
      sendCalls = vi.fn(async (_c, { beforeSend, onState }) => {
        onState({ state: 'draft' })
        beforeSend()
        onState({ state: 'submitted', sponsored })
        return { state: 'stalled', sponsored }
      })
      expect(await code(go())).toBe('unsettled')
    }
    beforeEach(() => {
      states[137] = 'differs'
      store.rememberKey(ACCOUNT, seedId(NEW), NEW_KEY)
    })

    it('sponsored: it expires, and then nothing holds the next one back', async () => {
      await stall(true)
      expect(await ages()).toEqual(['waiting'])
      clock += SEND_AGAIN_AFTER_MS
      expect(await ages()).toEqual(['expired'])
      states[137] = 'unreadable' // it may have arrived in time
      expect(await ages()).toEqual(['late'])
      sendCalls = wallet(() => ({ state: 'included' }))
      expect(await code(go())).toBe('done')
      expect(store.sent(ACCOUNT)).toEqual([])
    })

    it('self-paid: never called expired; the member may stop looking at it, and still hears of it before the next', async () => {
      await stall(false)
      clock += SEND_AGAIN_AFTER_MS * 100
      expect(await ages()).toEqual(['late'])
      stopShowingSent({ account: ACCOUNT, sent: (await status()).sent, deps: { registrations: store } })
      expect(await ages()).toEqual([])
      expect(store.sent(ACCOUNT)).toHaveLength(1)
      expect(await go().catch((e) => e)).toMatchObject({ code: 'unsettled', canSendAgain: true })
    })

    it('one that is still young cannot be waved away, and an expired one is forgotten', async () => {
      await stall(true)
      const stop = async () => stopShowingSent({ account: ACCOUNT, sent: (await status()).sent, deps: { registrations: store } })
      await stop()
      expect(await ages()).toEqual(['waiting'])
      clock += SEND_AGAIN_AFTER_MS
      await stop()
      expect(store.sent(ACCOUNT)).toEqual([])
    })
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

  it('a damaged record of registrations stops the registration, not the switch, and not the warning', async () => {
    const a = newDevice({ fresh: true })
    await resolveMasterSeed(a.args)
    await save(a, NEW)
    a.storage.setItem('fairwins.passkey.keyRegistration.v1', '{broken')
    const prepared = await prepare(a, NEW)
    expect(prepared.registration.state).toBe('needed')
    await expect(registerThenSwitch({ prepared, sendCalls: wallet, deps: a.deps })).rejects.toMatchObject({ code: 'not-sent' })
    expect(wallet).not.toHaveBeenCalled()
    await applyKeySwitch({ plan: prepared.plan, deps: a.deps })
    expect(inUse(a)).toBe(seedId(NEW))
    const heard = vi.fn()
    const stop = onOtherKeyRegistered(heard)
    await resolveMasterSeed(a.args)
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith({ seedId: seedId(NEW), networks: ['Polygon'] }))
    stop()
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
