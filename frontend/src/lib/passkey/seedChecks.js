/**
 * Is this seed the one the account has used? (B-041)
 *
 * A phrase can be valid, for the right account, and still not be the key behind the member's backup:
 * an account can have had two (B-038). So before a restore is saved, the seed is compared with every
 * public trace a seed leaves, and the member is told what matched, what did not, and what could not
 * be read. A Bitcoin wallet leaves none, so nothing here speaks for it.
 */
import { deriveKeyPairFromSeed } from '../../utils/crypto/envelopeEncryption'
import { getNetwork } from '../../config/networks'
import { fetchByCid } from '../../utils/ipfsService'
import { isBackupAvailable, readPointer } from '../backup/backupRegistry'
import { BACKUP_FORMAT, BACKUP_VERSION, decryptBundle, deriveKeyFromSeed } from '../backup/backupCrypto'
import { keyRegistryChains, readRegisteredKey } from './seedEvidence'

export const CHECK_DEADLINE_MS = 10_000

const toHex = (bytes) => `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`

/** The key others lock private terms with, as the registry holds it. Public. */
export const publicKeyOf = (seed) => toHex(deriveKeyPairFromSeed(seed).publicKey)

async function checkRegisteredKey(account, publicKey, { id, address }) {
  const published = (await readRegisteredKey(account, id, address)).toLowerCase()
  if (published === '0x') return 'none'
  if (published.length !== 66) return 'unreadable'
  return { state: published === publicKey ? 'match' : 'differs', published }
}

async function checkBackup(account, key) {
  const cid = await readPointer(account)
  if (cid === null) return 'unreadable'
  if (!cid) return 'none'
  const envelope = await fetchByCid(cid)
  // Not a backup we can read at all is a failed check, not a different key.
  if (envelope?.format !== BACKUP_FORMAT || envelope.version !== BACKUP_VERSION) return 'unreadable'
  try {
    decryptBundle(key, envelope)
    return 'match'
  } catch {
    return 'differs'
  }
}

const registeredKeyChecks = (account, publicKey, chains) =>
  chains.map((chain) => ({
    about: { kind: 'registered-key', network: getNetwork(chain.id)?.name ?? `chain ${chain.id}`, chainId: chain.id },
    run: () => checkRegisteredKey(account, publicKey, chain),
  }))

/**
 * @returns {Promise<Array<{kind: 'registered-key'|'backup', network?: string, chainId?: number,
 *   state: 'match'|'differs'|'none'|'unreadable', published?: string}>>} never rejects; a late answer is
 *   `unreadable`. `published` is the registered key itself, where there is one
 */
export async function checkSeed({ account, seed, deadlineMs = CHECK_DEADLINE_MS }) {
  const backupKey = deriveKeyFromSeed(seed)
  const checks = registeredKeyChecks(account, publicKeyOf(seed), keyRegistryChains())
  if (isBackupAvailable()) checks.push({ about: { kind: 'backup' }, run: () => checkBackup(account, backupKey) })
  return runChecks(checks, deadlineMs)
}

/** The registered-key half of `checkSeed`, for a public key alone. Needs no passkey. */
export const checkRegisteredKeys = ({ account, publicKey, deadlineMs = CHECK_DEADLINE_MS }) =>
  runChecks(registeredKeyChecks(account, publicKey, keyRegistryChains()), deadlineMs)

/**
 * May this key be registered on `chainId`, where the account has none, without asking the member?
 * Not when another network holds a different one: the account would then have a different key
 * depending on where others look (B-042). `fresh`: the account was made in this tab moments ago, and
 * then an unanswered read is no reason to stop, as in `resolveMasterSeed`.
 * @returns {Promise<{ok: true} | {ok: false, why: 'differs'|'unreadable', networks: string}>}
 */
export async function mayRegisterUnasked({ account, publicKey, chainId, fresh = false, deadlineMs = CHECK_DEADLINE_MS }) {
  const others = keyRegistryChains().filter(({ id }) => id !== Number(chainId))
  const checks = await runChecks(registeredKeyChecks(account, toHex(publicKey), others), deadlineMs)
  for (const why of fresh ? ['differs'] : ['differs', 'unreadable']) {
    const found = checks.filter((c) => c.state === why)
    if (found.length > 0) return { ok: false, why, networks: found.map((c) => c.network).join(' and ') }
  }
  return { ok: true }
}

function runChecks(checks, deadlineMs) {
  return Promise.all(
    checks.map(async ({ about, run }) => {
      let timer
      const late = new Promise((resolve) => {
        timer = setTimeout(() => resolve('unreadable'), deadlineMs)
      })
      const found = await Promise.race([Promise.resolve().then(run).catch(() => 'unreadable'), late])
      clearTimeout(timer)
      return { ...about, ...(typeof found === 'string' ? { state: found } : found) }
    })
  )
}
