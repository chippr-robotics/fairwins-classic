/**
 * Ask the member before a wallet is handed a public host (spec 128).
 *
 * A `same-origin` build names this node wherever a wallet will take it. Where it will not (the other
 * network, or a node on plain http that is not this machine), adding the network gives the wallet a
 * public host, so the member is told which, and asked, before the wallet is. Everywhere else
 * `walletHostFor` is null and nothing here runs.
 *
 * Every switch reaches this through `useDisclosedSwitchChain`; the dialog is
 * `components/network/WalletSwitchConsent.jsx`. An answer of yes is remembered for the page: the
 * member has been told. A no is not.
 *
 * The question never stands over, or under, the app lock: while the cover is up
 * (`holdSwitchConsent`, called by the lock screen) a pending question is answered no and a new one
 * is refused at once, as a wallet refusal would be.
 */
import { walletHostFor } from '../../config/sameOriginRpc'

const told = new Set()
const listeners = new Set()
const queue = [] // { chainId, promise, resolve }
let holds = 0
let opener = null

const publish = () => {
  for (const listener of listeners) listener()
}

export function needsSwitchConsent(chainId) {
  return walletHostFor(chainId) !== null && !told.has(Number(chainId))
}

/** Resolves true (continue) or false (cancelled). Two asks for one network are one question. */
export function askSwitchConsent(chainId) {
  const id = Number(chainId)
  if (holds > 0) return Promise.resolve(false)
  const open = queue.find((entry) => entry.chainId === id)
  if (open) return open.promise
  const entry = { chainId: id }
  entry.promise = new Promise((resolve) => {
    entry.resolve = resolve
  })
  // Read now: by the time the dialog renders, the caller may have disabled the control pressed.
  if (queue.length === 0) opener = typeof document === 'undefined' ? null : document.activeElement
  queue.push(entry)
  publish()
  return entry.promise
}

/** The network being asked about, or null. */
export function getSwitchConsentRequest() {
  return queue[0]?.chainId ?? null
}

/** What had focus when the first open question was asked. */
export function getSwitchConsentOpener() {
  return opener
}

export function isSwitchConsentHeld() {
  return holds > 0
}

export function answerSwitchConsent(yes) {
  const entry = queue.shift()
  if (!entry) return
  if (yes) told.add(entry.chainId)
  entry.resolve(yes)
  publish()
}

/** No question can be asked or stay open until the returned release is called. */
export function holdSwitchConsent() {
  holds += 1
  const pending = queue.splice(0)
  for (const entry of pending) entry.resolve(false)
  if (pending.length) publish()
  let released = false
  return () => {
    if (!released) holds -= 1
    released = true
  }
}

export function subscribeSwitchConsent(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
