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
/** When a member may choose to send an unanswered registration again. Never done for them. */
export const SEND_AGAIN_AFTER_MS = 10 * 60 * 1000

/** Its message is for the member. `code`: not-sent | refused | reverted | unsettled | unread | changed */
export class KeyRegistrationError extends Error {
  constructor(message, code, extra = {}) {
    super(message)
    this.name = 'KeyRegistrationError'
    this.code = code
    Object.assign(this, extra)
  }
}

/** Unreadable is an error, not "nothing was sent". */
export function registrationStore(storage = globalThis.localStorage) {
  const read = () => {
    let all
    try {
      all = JSON.parse(storage.getItem(STORE_KEY) || '{}')
    } catch {
      all = null
    }
    if (!all || typeof all !== 'object' || Array.isArray(all)) {
      throw new KeyRegistrationError(
        'This browser’s record of registrations could not be read, so nothing was sent. You can register from another browser.',
        'not-sent'
      )
    }
    return all
  }
  const of = (all, account) => ({ keys: {}, sent: [], ...all[account.toLowerCase()] })
  const update = (account, change) => {
    const all = read()
    storage.setItem(STORE_KEY, JSON.stringify({ ...all, [account.toLowerCase()]: change(of(all, account)) }))
  }
  return {
    sent: (account, chainId) => of(read(), account).sent.filter((s) => chainId === undefined || s.chainId === chainId),
    addSent: (account, entry) => update(account, (mine) => ({ ...mine, sent: [...mine.sent, entry] })),
    dropSent: (account, matches) => update(account, (mine) => ({ ...mine, sent: mine.sent.filter((s) => !matches(s)) })),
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
  if (sponsored) return { can: true, sponsored, symbol }
  // An unread balance is not an empty one: the network answers for itself when it is sent.
  const balance = await withDeadline((deps.readBalance ?? readBalance)(chainId, account), deps).catch(() => null)
  if (balance === 0n) return { can: false, reason: `Your account has no ${symbol} on ${network} to pay the network fee.` }
  return { can: true, sponsored: false, symbol }
}

const readBalance = (chainId, account) => getPublicClient(chainId).getBalance({ address: account })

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
  const slot = `${p.account.toLowerCase()}:${p.target.chainId}`
  // Two taps in one render are one registration.
  if (!inFlight.has(slot)) inFlight.set(slot, send(p).finally(() => inFlight.delete(slot)))
  return inFlight.get(slot)
}

async function send({ account, target, seedId: id, publicKey, sendCalls, again = false, deps = {} }) {
  const { chainId, network } = target
  const store = deps.registrations ?? registrationStore()
  const now = deps.now ?? Date.now
  const mine = () => store.sent(account, chainId)

  const published = await readNow(account, chainId, deps).catch(() => {
    throw new KeyRegistrationError(`We could not check which key is registered on ${network}, so nothing was sent now. Try again in a moment.`, 'unread')
  })
  if (published === publicKey) {
    store.dropSent(account, (s) => s.chainId === chainId)
    clearKeyCache(account)
    return
  }
  const waiting = mine()
  const old = waiting.every((s) => now() - s.at >= SEND_AGAIN_AFTER_MS)
  if (waiting.length > 0 && !(again && old)) throw unsettled(network, waiting.at(-1).seedId, old)
  if (published !== target.published) {
    throw new KeyRegistrationError(
      `Another key was registered on ${network} in the meantime, maybe from another device. Nothing was sent. Close this and start again.`,
      'changed'
    )
  }

  const entry = { chainId, seedId: id, publicKey, at: now() }
  const isEntry = (s) => s.at === entry.at && s.chainId === chainId && s.publicKey === publicKey
  let signed = 0
  let startedOver = false
  let result
  try {
    result = await sendCalls(buildRegisterKeyCalls(hexToBytes(publicKey), chainId, getCurrentDocument('terms')?.hash ?? null), {
      chainId,
      // The sender gave up on an operation that was signed, and prepares another one.
      onState: ({ state }) => {
        if (state === 'draft' && signed > 0) startedOver = true
      },
      // After the member confirmed, before anything leaves. What it throws stops the send.
      beforeSend: () => {
        if (signed === 0) {
          if (mine().length > waiting.length) throw unsettled(network, mine().at(-1).seedId, false)
          store.addSent(account, entry)
        }
        signed += 1
      },
    })
  } catch (err) {
    if (signed === 0) throw notSent(err, network)
    // This error is about the last operation. We know nothing about one before it.
    if (startedOver || signed > 1 || !refusedOutright(err)) {
      dismissTx() // the progress overlay reads every error as "Nothing was sent. You can try again."
      throw unsettled(network, id, false)
    }
    store.dropSent(account, isEntry)
    throw new KeyRegistrationError(
      `${network} did not accept the registration, so nothing was registered. Your account may not have enough to pay the network fee.`,
      'refused'
    )
  }
  if (result?.state === 'included') {
    store.dropSent(account, (s) => s.chainId === chainId)
    clearKeyCache(account)
    return
  }
  if (result?.state !== 'failed') throw unsettled(network, id, false)
  store.dropSent(account, isEntry)
  throw new KeyRegistrationError(`The registration failed on ${network}. The key registered there did not change.`, 'reverted')
}

function unsettled(network, id, canSendAgain) {
  return new KeyRegistrationError(
    `We sent a registration of ${keyName(id)} on ${network} and do not know yet whether it went through. ` +
      (canSendAgain
        ? 'It has been a while. If you send it again and both go through, the network fee is paid twice.'
        : 'Do not send it again. Check again in a moment.'),
    'unsettled',
    { canSendAgain }
  )
}

function notSent(err, network) {
  for (let e = err, depth = 0; e && depth < 6; e = e.cause, depth += 1) {
    if (e instanceof KeyRegistrationError) return e // our own stop, wrapped by the signer's library
    if (e.name === 'CeremonyCancelled') return new KeyRegistrationError('The passkey prompt was closed. Nothing was sent.', 'not-sent')
  }
  return new KeyRegistrationError(`The registration could not be sent to ${network}. Nothing was registered. Try again in a moment.`, 'not-sent')
}

/**
 * The network's word that the operation was not taken. Everything else is unknown.
 *  - A transport error is never such a word, whatever its text says.
 *  - Two EntryPoint codes are left out: "nonce used" and "account already created" are also what a
 *    repeat of an operation that DID arrive is told.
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
 *   has `seedId`, the saved key it is, or null. `null`: this key was never opened here
 */
export async function registeredKeyStatus({ account, seedId: id, deps = {} }) {
  const store = deps.registrations ?? registrationStore()
  const publicKey = store.keys(account)[id]
  if (!publicKey) return null
  const checks = await (deps.checkRegisteredKeys ?? checkRegisteredKeys)({ account, publicKey })
  const arrived = (s) => checks.some((c) => c.chainId === s.chainId && c.published === s.publicKey)
  if (store.sent(account).some(arrived)) store.dropSent(account, arrived)
  return {
    publicKey,
    sent: store.sent(account),
    checks: checks.map((c) => (c.state === 'differs' ? { ...c, seedId: nameOfPublished(account, c.published, store) } : c)),
  }
}

const listeners = new Set()
const told = new Set()

/** Told when a key opened here is not the registered one. @returns {() => void} unsubscribe */
export function onOtherKeyRegistered(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * A saved key was opened here. If another one is registered the account may have moved on, on another
 * device, and the member hears it (once per page). It does not stop them: this key can hold their
 * bitcoin, and an earlier version never registered a switch. Never rejects, and nothing waits for it.
 */
export async function noteKeyOpened({ account, seed, others = [], deps = {} }) {
  try {
    const store = deps.registrations ?? registrationStore(deps.storage)
    const id = seedId(seed)
    for (const s of [seed, ...others]) store.rememberKey(account, seedId(s), publicKeyOf(s))
    const status = await registeredKeyStatus({ account, seedId: id, deps: { ...deps, registrations: store } })
    const networks = status.checks.filter((c) => c.state === 'differs').map((c) => c.network)
    const about = `${account.toLowerCase()}:${id}:${networks}`
    if (networks.length === 0 || told.has(about) || listeners.size === 0) return
    told.add(about)
    for (const listener of [...listeners]) listener({ seedId: id, networks })
  } catch {
    /* A check that failed says nothing either way. The card in Recovery shows that it did. */
  }
}
