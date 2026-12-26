/**
 * An encryption key that the account's first passkey makes (B-040).
 *
 * The master seed used to be random, with its only copies in one browser. For an account made with a
 * FIRST mark (userHandle.js) it is a function of that passkey's PRF output, so every device the
 * passkey syncs to can make the same seed. The price, which the member is told before the account is
 * made: whoever has the passkey has the seed, and removing the passkey from the account does not
 * take it back.
 *
 * What decides is never the mark alone. A copy in this browser always wins, so a key switch (B-042)
 * stays. Without one, the seed is compared with everything the account shows before it is used:
 *
 *   another key anywhere          → refused, and this one is set aside in the saved keys
 *   something could not be read   → refused, retryable, set aside too
 *   a published key or backup fits → used, and the member is told
 *   nothing to compare with       → the member is asked. A switch on another device leaves no trace
 *                                   unless its key was registered or made a backup, so "nothing" can
 *                                   mean a switch we cannot see
 *
 * An account made in this tab moments ago skips the comparison, as its random seed did.
 */
import { deriveVaultKeyFromSeed, hasLockedEntries, hasVault } from '../openChallenge/codeVault'
import { ledgerStore } from '../bitcoin/wallet'
import { knownCredentials, passkeyKind, upsertCredential } from './credentials'
import { recoverCandidateKeys } from './crossDevice'
import { isNewAccount } from './newAccount'
import { announcePasskeyKeyUsed } from './passkeyKeyEvents'
import { blobStore, derivePasskeySeed, EncryptionUnavailable, heldSeedStore } from './prfKeys'
import { checkSeed } from './seedChecks'
import { findSeedEvidence, SEED_STATES } from './seedEvidence'
import { seedId } from './seedId'
import { computeAccountAddress, publicKeyToOwnerBytes } from './smartAccount'
import { PASSKEY_KINDS, UNSUPPORTED } from './userHandle'

const WHY = {
  asked:
    'nothing this account has published shows which encryption key it uses, so this browser has not opened one. ' +
    'To use the key this passkey makes, open Recovery ▸ Encryption key and choose Register Encryption Key. If you switched to another key on a ' +
    'different device, restore that one under Recovery ▸ Encryption key phrase',
  differs:
    'we found another encryption key for this account, so the one this passkey makes was not used. Restore the ' +
    'other key from its phrase, or use the device or browser that has it. To compare the passkey’s key and use it ' +
    'anyway, open Recovery ▸ Encryption key phrase',
  unread:
    'we could not check everything that shows which encryption key this account uses, so the one this passkey ' +
    'makes was not used. Try again in a moment. If this keeps happening, compare the key and use it under ' +
    'Recovery ▸ Encryption key phrase',
  newer:
    'this passkey was made by a newer version of FairWins. Update or reload FairWins and try again. No key was created',
  'not-its-account':
    'this passkey makes the encryption key of a different account, so none was created here. Restore this ' +
    'account’s key under Recovery ▸ Encryption key phrase, or use the device or browser that has it',
  'no-proof': 'your passkey’s answer cannot be used to make its encryption key. Nothing was created. Try again',
  added:
    'this account’s encryption key comes from its first passkey, and this passkey has no copy of it here. Sign in ' +
    'with the first passkey, or restore the key for this one under Recovery ▸ Encryption key phrase',
}

const refusal = (why, opts) => new EncryptionUnavailable(WHY[why], `passkey-key-${why}`, opts)

/** The codes for which the member may be asked whether to use the passkey's own key. */
export const ASK_ABOUT_PASSKEY_KEY = 'passkey-key-asked'

/** Does this session's account have a key that its first passkey makes? As far as this passkey says. */
export const accountKeyIsPasskeys = (credentialId, storage) =>
  [PASSKEY_KINDS.FIRST, PASSKEY_KINDS.ADDED].includes(passkeyKind(credentialId, storage))

/** Does a passkey this browser knows say that this account's key is made by its first passkey? */
export const accountHasPasskeyKey = (account, storage) =>
  knownCredentials(storage).some(
    (c) => c.address?.toLowerCase() === account?.toLowerCase() && accountKeyIsPasskeys(c.credentialId, storage)
  )

/**
 * Why an unmarked passkey may still belong to an account whose key a passkey makes. The question
 * about a first key must say so: a wrong yes there makes a second key.
 *   later-passkey: it is not the one the account was made with (recovered or added). Nothing on the
 *                  chain says how that one was marked
 *   no-mark:       its provider never told us its user handle, so it may have a mark we cannot see
 */
export function doubtAbout(account, credentialId, storage) {
  const { publicKey, userId } = knownCredentials(storage).find((c) => c.credentialId === credentialId) ?? {}
  if (publicKey?.x && publicKey?.y && !isFirstPasskey(account, publicKeyToOwnerBytes(publicKey))) return 'later-passkey'
  return userId ? null : 'no-mark'
}

/** Is this owner the passkey the account was made with? True for any account made in this app. */
export function isFirstPasskey(account, ownerBytes) {
  try {
    return computeAccountAddress({ ownersBytes: [ownerBytes] }).toLowerCase() === account.toLowerCase()
  } catch {
    return false
  }
}

/** The public name of the key this passkey makes, where this browser has made it. */
export const passkeyKeyName = (credentialId, storage) =>
  knownCredentials(storage).find((c) => c.credentialId === credentialId)?.keyId ?? null

/**
 * Good enough to make a key from? The user was verified (an authenticator has a second PRF secret for
 * when they were not), the output is whole, and the signature is by the key that owns this account.
 */
function requireOwn(assertion, ownerBytes) {
  const verified = Boolean(assertion.authenticatorData?.[32] & 0x04)
  const whole = assertion.prfOutput instanceof Uint8Array && assertion.prfOutput.length === 32
  if (!verified || !whole) throw refusal('no-proof')
  let signers = []
  try {
    signers = recoverCandidateKeys(assertion)
  } catch {
    /* not a signature */
  }
  if (!signers.includes(ownerBytes.toLowerCase())) throw refusal('no-proof')
}

/**
 * Does anything saved in this browser belong to another key? One we cannot identify counts as one. A
 * damaged list throws, and nothing is used: what it hides may be the key the member switched to.
 */
function anotherKeyHere({ account, credentialId, seed, deps }) {
  const id = seedId(seed)
  const store = deps.store ?? blobStore()
  const held = deps.held ?? heldSeedStore()
  const named = [credentialId, ...store.listCredentials(account), ...held.credentials(account)].flatMap((c) =>
    [store.get(account, c), ...held.all(account, c)].filter(Boolean).map((copy) => copy.seedId ?? null)
  )
  const ledgers = (deps.bitcoinLedger ?? ledgerStore()).seedIds(account)
  if ([...named, ...ledgers].some((other) => other !== id)) return true
  return (deps.hasVault ?? hasVault)(account) && (deps.hasLockedEntries ?? hasLockedEntries)(account, deriveVaultKeyFromSeed(seed))
}

/**
 * The seed of an account whose session passkey is marked FIRST and has no copy here.
 * @param {boolean} [create] the member was asked and chose the passkey's key
 * @returns {Promise<Uint8Array|null>} `null`: a record in this browser is damaged, and the caller says so
 * @throws {EncryptionUnavailable}
 */
export async function openPasskeyKey({ account, credentialId, create = false, deps = {} }) {
  const publicKey = knownCredentials(deps.storage).find((c) => c.credentialId === credentialId)?.publicKey
  if (!publicKey?.x || !publicKey?.y) throw new EncryptionUnavailable('the record of this passkey is incomplete. Sign in again')
  const ownerBytes = publicKeyToOwnerBytes(publicKey)
  // Not `isFirstPasskey`: a build without a factory address must fail loudly here.
  if (computeAccountAddress({ ownersBytes: [ownerBytes] }).toLowerCase() !== account.toLowerCase()) throw refusal('not-its-account')

  const evidence = await (deps.findSeedEvidence ?? findSeedEvidence)(account, deps.evidence)
  const othersHere = (deps.store ?? blobStore()).listCredentials(account).length > 0
  const fresh = (deps.isNewAccount ?? isNewAccount)(account, credentialId)
  if (evidence === SEED_STATES.RECORDS_UNREADABLE && !fresh) return null
  const nothingFound = evidence === SEED_STATES.NOT_FOUND && !othersHere
  // Asked before the ceremony: with nothing to compare, a prompt would settle nothing.
  if (nothingFound && !fresh && !create) throw refusal('asked', { canCreate: true })

  const made = await derivePasskeySeed({
    account,
    credentialId,
    requireOwn: (assertion) => requireOwn(assertion, ownerBytes),
    deps,
  })
  let kept = false
  try {
    upsertCredential({ credentialId, keyId: seedId(made.seed) }, deps.storage)
    const skip = fresh && !othersHere && evidence !== SEED_STATES.EXISTS_ELSEWHERE
    const found = skip ? 'new' : await compare({ account, credentialId, seed: made.seed, deps })
    if (found === 'differs' || found === 'unread') {
      await made.setAside()
      throw refusal(found)
    }
    if (found === 'nothing' && !create) throw refusal('asked', { canCreate: true })
    const own = seedId(made.seed) // `use` wipes it when another tab saved a different key meanwhile
    const seed = await made.use()
    kept = true
    if (found === 'match' && seedId(seed) === own) announcePasskeyKeyUsed({ seedId: own })
    return seed
  } finally {
    if (!kept) made.seed.fill(0)
  }
}

/** One sign of another key outweighs any number that fit: that is what a switch leaves behind. */
async function compare({ account, credentialId, seed, deps }) {
  if (anotherKeyHere({ account, credentialId, seed, deps })) return 'differs'
  const states = (await (deps.checkSeed ?? checkSeed)({ account, seed })).map((c) => c.state)
  if (states.includes('differs')) return 'differs'
  if (states.includes('unreadable')) return 'unread'
  return states.includes('match') ? 'match' : 'nothing'
}

/** Why a passkey must not fall through to the random-seed path, or `null`. Unmarked, another one here can still say. */
export function refuseByKind({ kind, account, storage }) {
  if (kind === UNSUPPORTED) return refusal('newer')
  if (kind === PASSKEY_KINDS.ADDED || accountHasPasskeyKey(account, storage)) return refusal('added')
  return null
}
