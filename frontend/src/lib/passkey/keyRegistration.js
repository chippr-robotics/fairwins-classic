/**
 * Publishing the key in use, so the account's other devices can see that it changed (B-040).
 *
 * The KeyRegistry holds one key per account per network, and the later registration wins. Every device
 * reads the registry on EVERY network of its cohort, and one that differs is enough to stop it. So a
 * switch needs no more than: no network where we can write still holds another key, and at least one
 * holds this one. On a mainnet build that is one transaction, on Polygon.
 *
 * A registration is written down before it is sent and forgotten only when its outcome is known. While
 * it is not, nothing is sent again: the registry itself is asked.
 *
 * Everything kept here is public: key names, public keys, networks and times.
 */
import { getContractAddressForChain } from '../../config/contracts'
import { getNetwork, membershipChainId } from '../../config/networks'
import { getPasskeySupport } from '../../config/passkeySupport'
import { buildRegisterKeyCalls, clearKeyCache, hexToBytes } from '../../utils/keyRegistryService'
import { getCurrentDocument } from '../../utils/legalDocs'
import { getPublicClient } from '../chains/publicClient'
import { OUTCOME_UNRESOLVED } from '../chains/receiptOutcome'
import { resolveWriteRail } from '../chains/writeRail'
import { keyName } from './keyName'
import { CHECK_DEADLINE_MS, checkRegisteredKeys, publicKeyOf } from './seedChecks'
import { readRegisteredKey } from './seedEvidence'
import { seedId } from './seedId'
import { dismissTx } from './txProgressBus'

const STORE_KEY = 'fairwins.passkey.keyRegistration.v1'
/**
 * When a member may choose to send an unanswered registration again. Never done for them. It is also
 * when a sponsored one is over: the gateway signs a sponsorship for 3 minutes (`PM_APPROVAL_TTL_SEC`),
 * and the paymaster refuses it later. A self-paid one never expires.
 */
export const SEND_AGAIN_AFTER_MS = 10 * 60 * 1000

/** Which of these a sent registration is, once its network was read and does not show it. */
function ageOf({ at, sponsored }, now) {
  if (sponsored === true && now - at >= SEND_AGAIN_AFTER_MS) return 'expired'
  // Either way round: a clock that was set back must not hold the member for good.
  return Math.abs(now - at) >= SEND_AGAIN_AFTER_MS ? 'late' : 'waiting'
}
const sameSent = (a) => (b) => a.at === b.at && a.chainId === b.chainId && a.publicKey === b.publicKey

/** Its message is for the member. `code`: not-sent | refused | reverted | unsettled | unread | changed */
export class KeyRegistrationError extends Error {
  constructor(message, code, extra = {}) {
    super(message)
    this.name = 'KeyRegistrationError'
    this.code = code
    Object.assign(this, extra)
  }
}

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

/** Unreadable is an error, not "nothing was sent". */
export function registrationStore(storage = globalThis.localStorage) {
  const unreadable = () =>
    new KeyRegistrationError(
      'This browser’s record of key registrations is damaged, so it cannot register a key. You can do it from another browser.',
      'not-sent'
    )
  const read = () => {
    let all
    try {
      all = JSON.parse(storage.getItem(STORE_KEY) || '{}')
    } catch {
      all = null
    }
    if (!isObject(all)) throw unreadable()
    return all
  }
  const of = (all, account) => {
    const mine = { keys: {}, sent: [], ...all[account.toLowerCase()] }
    if (!isObject(mine.keys) || !Array.isArray(mine.sent) || !mine.sent.every(isObject)) throw unreadable()
    return mine
  }
  const update = (account, change) => {
    const all = read()
    storage.setItem(STORE_KEY, JSON.stringify({ ...all, [account.toLowerCase()]: change(of(all, account)) }))
  }
  return {
    sent: (account, chainId) => of(read(), account).sent.filter((s) => chainId === undefined || s.chainId === chainId),
    addSent: (account, entry) => update(account, (mine) => ({ ...mine, sent: [...mine.sent, entry] })),
    dropSent: (account, matches) => update(account, (mine) => ({ ...mine, sent: mine.sent.filter((s) => !matches(s)) })),
    /** Adds what was learned about one. */
    noteSent: (account, entry, facts) =>
      update(account, (mine) => ({ ...mine, sent: mine.sent.map((s) => (sameSent(entry)(s) ? { ...s, ...facts } : s)) })),
    /** Which registered key belongs to which saved one, learned whenever a key is opened here. */
    keys: (account) => of(read(), account).keys,
    rememberKey(account, id, publicKey) {
      if (this.keys(account)[id] !== publicKey) update(account, (mine) => ({ ...mine, keys: { ...mine.keys, [id]: publicKey } }))
    },
  }
}

/** The saved key with this public key, if it was ever opened in this browser. */
function nameOfPublished(account, publicKey, store) {
  return Object.entries(store.keys(account)).find(([, key]) => key === publicKey)?.[0] ?? null
}

/** Can this account write on `chainId` from here, and who pays? Asked before anything is offered. */
async function writeTerms(account, { chainId, network }, deps) {
  const rail = (deps.resolveWriteRail ?? resolveWriteRail)({ chainId, signer: null, loginMethod: 'passkey', chainName: network })
  if (!rail.available) return { can: false, reason: `Passkeys cannot send transactions on ${network} from this app.` }
  const symbol = getNetwork(chainId).nativeCurrency.symbol
  const { sponsored } = (deps.getPasskeySupport ?? getPasskeySupport)(chainId)
  const empty = await hasNoCoin(account, chainId, deps)
  if (sponsored) return { can: true, sponsored: true, symbol, empty }
  if (empty) return { can: false, reason: `Your account has no ${symbol} on ${network} to pay the network fee.` }
  return { can: true, sponsored: false, symbol }
}

const readBalance = (chainId, account) => getPublicClient(chainId).getBalance({ address: account })

/** Known to be empty. An unread balance is not: the network answers for itself when it is sent. */
const hasNoCoin = (account, chainId, deps) =>
  withDeadline((async () => (deps.readBalance ?? readBalance)(chainId, account))(), deps).then((b) => b === 0n, () => false)

/** Why a registration that did not leave, or was refused, may not work next time either. */
async function feeNote(account, { chainId, network, sponsored }, deps) {
  if (!(await hasNoCoin(account, chainId, deps))) return ''
  const none = ` Your account has no ${getNetwork(chainId).nativeCurrency.symbol} on ${network}`
  return sponsored ? `${none}, so this works only when FairWins pays the network fee.` : `${none} to pay the network fee.`
}

/**
 * What it takes for other devices to see this key, from the checks of `checkSeed`.
 * @returns {Promise<{state: 'registered'|'needed'|'unavailable', targets: object[], reasons: string[],
 *   left: string[]}>} `targets`: one transaction each, in order. `left`: networks that keep another key
 */
export async function planRegistration({ account, checks, deps = {} }) {
  const registries = checks.filter((c) => c.kind === 'registered-key')
  const terms = new Map(await Promise.all(registries.map(async (c) => [c.chainId, await writeTerms(account, c, deps)])))
  const canWrite = (c) => terms.get(c.chainId).can
  const target = (c) => ({ ...terms.get(c.chainId), chainId: c.chainId, network: c.network, published: c.published ?? '0x' })

  const others = registries.filter((c) => c.state === 'differs')
  const left = others.filter((c) => !canWrite(c)).map((c) => c.network)
  const reasons = registries.filter((c) => !canWrite(c)).map((c) => terms.get(c.chainId).reason)
  // Where we could write but not read, we cannot say what a registration would replace.
  const unread = registries.filter((c) => c.state === 'unreadable' && canWrite(c)).map((c) => c.network)
  if (unread.length > 0) {
    reasons.unshift(`We could not check which key is registered on ${unread.join(' and ')}.`)
    return { state: 'unavailable', targets: [], reasons, left }
  }
  const targets = others.filter(canWrite)
  if (targets.length === 0 && !registries.some((c) => c.state === 'match')) {
    const free = registries.filter((c) => c.state === 'none' && canWrite(c))
    targets.push(...[free.find((c) => c.chainId === membershipChainId()) ?? free[0]].filter(Boolean))
  }
  if (targets.length > 0) return { state: 'needed', targets: targets.map(target), reasons: [], left }
  const registered = registries.some((c) => c.state === 'match')
  return { state: registered ? 'registered' : 'unavailable', targets: [], reasons: registered ? [] : reasons, left }
}

const inFlight = new Map()

/**
 * Register one key on one network, and return only when the network has confirmed it.
 *
 * @param {object} p `target` from `planRegistration`; `sendCalls` of the wallet; `again`: the member was
 *   told that an earlier one may still go through, waited, and chose to send another
 * @throws {KeyRegistrationError} `unsettled` is the only code after which something may still happen
 */
export function registerKey(p) {
  const slot = `${p.account.toLowerCase()}:${p.target.chainId}:${p.publicKey}`
  // Two taps in one render are one registration.
  if (!inFlight.has(slot)) inFlight.set(slot, send(p).finally(() => inFlight.delete(slot)))
  return inFlight.get(slot)
}

async function send({ account, target, seedId: id, publicKey, sendCalls, again = false, deps = {} }) {
  const { chainId, network } = target
  const store = deps.registrations ?? registrationStore()
  const now = deps.now ?? Date.now
  const mine = () => store.sent(account, chainId)
  /** The network has spoken. A record that cannot be changed must not deny what it said. */
  const forget = (settled) => {
    try {
      store.dropSent(account, (s) => s.chainId === chainId && settled(s))
    } catch {
      /* Damaged or full. It stays, and is checked again. */
    }
  }

  const published = await readNow(account, chainId, deps).catch(() => {
    throw new KeyRegistrationError(`We could not check which key is registered on ${network}, so this registration was not sent. Try again in a moment.`, 'unread')
  })
  // Arrived, or can no longer arrive.
  forget((s) => s.publicKey === published || ageOf(s, now()) === 'expired')
  if (published === publicKey) {
    clearKeyCache(account)
    return
  }
  const waiting = mine()
  const old = waiting.every((s) => ageOf(s, now()) !== 'waiting')
  if (waiting.length > 0 && !(again && old)) throw unsettled(network, waiting, { id, canSendAgain: old })
  // Every sentence below is about THIS registration. An earlier one can still go through.
  const failed = (message, code) =>
    new KeyRegistrationError(waiting.length > 0 ? `${message} The earlier one can still go through.` : message, code)
  if (published !== target.published) {
    throw failed(
      `Another key was registered on ${network} in the meantime, maybe from another device. This registration was not sent. Close this and start again.`,
      'changed'
    )
  }

  const entry = { chainId, seedId: id, publicKey, at: now() }
  let signed = 0
  let startedOver = false
  let result
  try {
    result = await sendCalls(buildRegisterKeyCalls(hexToBytes(publicKey), chainId, getCurrentDocument('terms')?.hash ?? null), {
      chainId,
      onState: ({ state, sponsored }) => {
        // The sender gave up on an operation that was signed, and prepares another one.
        if (state === 'draft' && signed > 0) startedOver = true
        // Then it is the only operation there is, and it expires.
        if (state === 'submitted' && sponsored === true && !startedOver) store.noteSent(account, entry, { sponsored })
      },
      // After the member confirmed, before anything leaves. What it throws stops the send.
      beforeSend: () => {
        if (signed === 0) {
          const newer = mine().filter((s) => !waiting.some(sameSent(s)))
          if (newer.length > 0) throw unsettled(network, newer, { id })
          store.addSent(account, entry)
        }
        signed += 1
      },
    })
  } catch (err) {
    if (signed === 0) {
      const stop = causeOf(err, (e) => e instanceof KeyRegistrationError) // ours, wrapped by the signer's library
      if (stop) throw stop
      if (causeOf(err, (e) => e.name === 'CeremonyCancelled')) throw failed('The passkey prompt was closed. This registration was not sent.', 'not-sent')
      throw failed(`This registration could not be sent to ${network}. Try again in a moment.${await feeNote(account, target, deps)}`, 'not-sent')
    }
    // This error is about the last operation. We know nothing about one before it.
    if (startedOver || signed > 1 || !refusedOutright(err)) {
      dismissTx() // the progress overlay reads every error as "Nothing was sent. You can try again."
      throw unsettled(network, [entry], { id })
    }
    forget(sameSent(entry))
    const why = (await feeNote(account, target, deps)) || ' Your account may not have enough to pay the network fee.'
    throw failed(`${network} did not accept this registration.${why}`, 'refused')
  }
  if (result?.state === 'included') {
    // Not one for another key: it has its own nonce, so it can still land and replace this one.
    forget((s) => s.publicKey === publicKey)
    clearKeyCache(account)
    return
  }
  if (result?.state !== 'failed') throw unsettled(network, [entry], { id })
  forget(sameSent(entry))
  throw failed(`This registration failed on ${network} and changed nothing there.`, 'reverted')
}

const namesOf = (sent) => [...new Set(sent.map((s) => keyName(s.seedId)))].join(' and ')

/** `id`: the key the member wants to register now. The ones already sent can be for another. */
function unsettled(network, sent, { id, canSendAgain = false }) {
  const others = sent.filter((s) => s.seedId !== id)
  const twice = 'If you send it again and both go through, a network fee is paid for each.'
  // Passkey operations are not ordered among each other (sendBatch.js: a nonce key for each one).
  const undone = `It can also go through after a newer one. Then ${namesOf(others)} is the registered key again, and this browser tells you.`
  return new KeyRegistrationError(
    `We sent a registration of ${namesOf(sent)} on ${network} and do not know yet whether it went through. ` +
      (canSendAgain ? `It has been a while. ${others.length > 0 ? undone : twice}` : 'Do not send another one now. Check again in a moment.'),
    'unsettled',
    { canSendAgain, otherKey: others.length > 0 }
  )
}

function causeOf(err, found) {
  for (let e = err, depth = 0; e && depth < 6; e = e.cause, depth += 1) if (found(e)) return e
  return null
}

/**
 * The network's word that the operation was not taken. Everything else is unknown.
 *  - A transport error is never such a word, whatever its text says.
 *  - Two EntryPoint codes are left out: "nonce used" and "account already created". The sender can put
 *    one operation to several bundlers, and the later ones say this when the first one took it.
 *  - viem puts the request in its message, and the hex of a signature can spell a code ("…aa21…").
 *    So a code counts only as a word of its own.
 */
function refusedOutright(err) {
  const chain = []
  for (let e = err; e && chain.length < 8; e = e.cause) chain.push(e)
  if (chain.some((e) => e.code === OUTCOME_UNRESOLVED || /^(HttpRequest|Timeout|WebSocketRequest|SocketClosed)Error$/.test(e.name))) return false
  const text = chain.map((e) => [e.details, e.shortMessage, e.message].join(' ')).join(' ')
  if (/\bAA(25|10)\b|invalid account nonce|already known/i.test(text)) return false
  return /\bAA[123]\d\b|execution reverted|reverted during simulation/i.test(text)
}

async function readNow(account, chainId, deps) {
  const read = deps.readRegisteredKey ?? readRegisteredKey
  const key = await withDeadline(read(account, chainId, getContractAddressForChain('keyRegistry', chainId)), deps)
  return key.toLowerCase()
}

function withDeadline(work, { deadlineMs = CHECK_DEADLINE_MS } = {}) {
  let timer
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('no answer in time')), deadlineMs)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * Is the key in use here the registered one? Needs no passkey, but only knows keys that were opened in
 * this browser before. Also forgets a sent registration once the registry shows it.
 * @returns {Promise<{checks: object[], publicKey: string, sent: object[]}|null>} each check that differs
 *   has `seedId`, the saved key it is, or null. Each of `sent` has `age`: `waiting`, `late` (may still
 *   arrive, the member may stop looking at it) or `expired`. `null`: this key was never opened here
 */
export async function registeredKeyStatus({ account, seedId: id, deps = {} }) {
  const store = deps.registrations ?? registrationStore()
  const publicKey = store.keys(account)[id]
  if (!publicKey) return null
  const checks = await (deps.checkRegisteredKeys ?? checkRegisteredKeys)({ account, publicKey })
  const on = (s) => checks.find((c) => c.chainId === s.chainId)
  const arrived = (s) => on(s)?.published === s.publicKey
  if (store.sent(account).some(arrived)) store.dropSent(account, arrived)
  const now = (deps.now ?? Date.now)()
  // Unread, it may have arrived in time, so it has not expired as far as we know.
  const age = (s) => (['match', 'differs', 'none'].includes(on(s)?.state) ? ageOf(s, now) : ageOf({ at: s.at }, now))
  return {
    publicKey,
    sent: store.sent(account).filter((s) => !s.hidden).map((s) => ({ ...s, age: age(s) })),
    checks: checks.map((c) => (c.state === 'differs' ? { ...c, seedId: nameOfPublished(account, c.published, store) } : c)),
  }
}

/**
 * The member does not want to see these any more. One that can still arrive is kept: before another
 * one is sent on its network, the member hears about it again.
 */
export function stopShowingSent({ account, sent, deps = {} }) {
  const store = deps.registrations ?? registrationStore()
  for (const s of sent) {
    if (s.age === 'expired') store.dropSent(account, sameSent(s))
    if (s.age === 'late') store.noteSent(account, s, { hidden: true })
  }
}

const listeners = new Set()
const told = new Set()

/** Told when a key opened here is not the registered one. @returns {() => void} unsubscribe */
export function onOtherKeyRegistered(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** So that a registered key can be named later. Naming is a comfort: a damaged record stops nothing. */
export function rememberOpenedKeys({ account, seeds, store = registrationStore() }) {
  try {
    for (const seed of seeds) store.rememberKey(account, seedId(seed), publicKeyOf(seed))
  } catch {
    /* Damaged or full. The card in Recovery says that it could not check. */
  }
}

/**
 * A saved key was opened here. If another one is registered the account may have moved on, on another
 * device, and the member hears it (once per page). It does not stop them: this key can hold their
 * bitcoin, and an earlier version never registered a switch. Never rejects, and nothing waits for it.
 */
export async function noteKeyOpened({ account, seed, others = [], deps = {} }) {
  try {
    const id = seedId(seed)
    const publicKey = publicKeyOf(seed)
    rememberOpenedKeys({ account, seeds: [seed, ...others], store: deps.registrations ?? registrationStore(deps.storage) })
    const checks = await (deps.checkRegisteredKeys ?? checkRegisteredKeys)({ account, publicKey })
    const networks = checks.filter((c) => c.state === 'differs').map((c) => c.network)
    const about = `${account.toLowerCase()}:${id}:${networks}`
    if (networks.length === 0 || told.has(about) || listeners.size === 0) return
    told.add(about)
    for (const listener of [...listeners]) listener({ seedId: id, networks })
  } catch {
    /* A check that failed says nothing either way. The card in Recovery shows that it did. */
  }
}
