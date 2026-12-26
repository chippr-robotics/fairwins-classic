/**
 * A passkey that signs and answers PRF like a real one, for tests of keys that a passkey makes (B-040).
 * `device()` gives the storages of one browser. The passkey object is what syncs between them.
 */
import { p256 } from '@noble/curves/nist.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { rememberCredential, bytesToBase64url } from '../../lib/passkey/credentials'
import { computeAccountAddress, publicKeyToOwnerBytes } from '../../lib/passkey/smartAccount'
import { makeUserHandle } from '../../lib/passkey/userHandle'
import { blobStore, heldSeedStore } from '../../lib/passkey/prfKeys'
import { registrationStore } from '../../lib/passkey/keyRegistration'
import { ledgerStore } from '../../lib/bitcoin/wallet'

const hex = (bytes) => `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`

export function memStorage() {
  const m = new Map()
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => JSON.stringify([...m]),
  }
}

export function fakePasskey({ kind, prf = new Uint8Array(32).fill(5), id = 'cred-1', secret = 7 } = {}) {
  const privateKey = new Uint8Array(32).fill(secret)
  const point = p256.getPublicKey(privateKey, false)
  const publicKey = { x: hex(point.slice(1, 33)), y: hex(point.slice(33, 65)) }
  const ownerBytes = publicKeyToOwnerBytes(publicKey)
  const passkey = {
    credentialId: id,
    publicKey,
    ownerBytes,
    account: computeAccountAddress({ ownersBytes: [ownerBytes] }),
    userId: bytesToBase64url(makeUserHandle(kind)),
    /** Overrides for one test: `prf`, `flags`, `returnsHandle`, `signWith`. */
    prf,
    flags: 0x05,
    returnsHandle: true,
    signWith: privateKey,
    prompts: 0,
    lastPrf: null,
  }
  passkey.getAssertion = async () => {
    passkey.prompts += 1
    const authenticatorData = new Uint8Array(37)
    authenticatorData[32] = passkey.flags
    const clientDataJSON = new TextEncoder().encode(`{"n":${passkey.prompts}}`)
    const signed = sha256(new Uint8Array([...authenticatorData, ...sha256(clientDataJSON)]))
    const compact = p256.sign(signed, passkey.signWith, { prehash: false })
    passkey.lastPrf = passkey.prf && Uint8Array.from(passkey.prf)
    return {
      credentialId: id,
      authenticatorData,
      clientDataJSON,
      signature: p256.Signature.fromBytes(compact, 'compact').toBytes('der'),
      prfOutput: passkey.lastPrf ?? undefined,
      userHandle: passkey.returnsHandle ? passkey.userId : undefined,
    }
  }
  return passkey
}

/** One browser signed in with `passkey`. `published`: what `checkSeed` finds there, as states. */
export function device(passkey, { evidence = 'not-found', published = [], fresh = false, knowsHandle = true } = {}) {
  const storage = memStorage()
  rememberCredential(
    { credentialId: passkey.credentialId, address: passkey.account, publicKey: passkey.publicKey, ...(knowsHandle && { userId: passkey.userId }) },
    storage
  )
  const deps = {
    storage,
    store: blobStore(storage),
    held: heldSeedStore(storage),
    bitcoinLedger: ledgerStore(storage),
    hasVault: () => false,
    getAssertion: passkey.getAssertion,
    findSeedEvidence: async () => evidence,
    checkSeed: async () => published.map((state) => ({ kind: 'registered-key', state })),
    noteKeyOpened: async () => {}, // the registry read after opening; tests of it put theirs here
    registrations: registrationStore(storage),
    isNewAccount: () => fresh,
    clearNewAccount: () => {},
  }
  return { storage, deps, args: { account: passkey.account, credentialId: passkey.credentialId, deps } }
}
