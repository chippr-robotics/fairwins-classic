# Interface Contract: PRF Key Derivation & Master-Seed Wrapping

Provider: `frontend/src/lib/passkey/prfKeys.js`. Consumers: existing
envelope-encryption stack (`utils/crypto/*`, `hooks/useEncryption.js`),
spec-032 encrypted-data-sync (blob transport). Implements research §6,
FR-012, clarification Q1.

## Derivation pipeline (per credential)

```text
WebAuthn get() with prf.eval = { first: SALT_FAIRWINS_V1 }
  → prfOutput (32 bytes, deterministic per credential+salt)
  → KEK = HKDF-SHA256(prfOutput, info="fairwins-kek-v1")
masterSeed (random 32 bytes, generated once per account, in memory only)
  → wrappedSeed = AEAD_encrypt(KEK, masterSeed)      # stored per credential
  → derived keys = existing derivation (x25519 + X-Wing) fed from masterSeed
```

- `SALT_FAIRWINS_V1` is a fixed, versioned constant (same governance as the
  existing `FairWins Market Encryption Terms v2` message).
- Downstream derivation reuses the existing `deriveKeyPairFromSignature`
  input contract (seed bytes in, keypair out) so envelope encryption, key
  publication, and multi-recipient flows are untouched.

## API surface

| Function | Contract |
|---|---|
| `probePrf(credentialId)` | true/false; result cached as `prfCapable` (data-model) |
| `initMasterSeed(account)` | first PRF-capable credential: generate seed, wrap, store blob via sync channel; idempotent (refuses if blobs exist) |
| `unwrapMasterSeed(credentialId)` | ceremony → PRF → KEK → unwrap blob → seed (memory only); typed failure if blob missing/corrupt |
| `wrapForController(controller)` | on controller add: existing session (holding seed) wraps for the new credential's KEK, or for a linked EOA via the legacy signature-derived key |
| `revokeController(controller)` | delete that controller's blob (paired with on-chain owner removal — on-chain is authoritative revocation) |
| `capability(account)` | `'available'` (≥1 PRF-capable controller with blob) / `'unavailable'(reason)` — feeds `accountCapabilities.encryption` (FR-012 degradation UI) |

## Invariants & failure rules

> **Amended 2026-12-25 (B-038).** Blobs are held in local storage only; the sync channel this
> contract assumed was never built. "No blob here" therefore does not mean "no seed exists", and
> `initMasterSeed` runs only for an account created in the current tab or after the member confirms
> first use. `revokeController` runs only after the removal is on chain, and never deletes a
> seed's last copy (amended by B-041 below).

- masterSeed is never persisted, logged, or transmitted — wrapped blobs only.
- Same account ⇒ same masterSeed ⇒ same derived keys on every device and
  every controller that holds a blob (FR-012).
- A non-PRF credential can still fully operate the account (transactions
  unaffected); only encrypted features gate on capability, with explicit
  reason (clarification Q1). No silent key mismatch is ever possible: a
  credential without a blob gets `unavailable`, never wrong keys.
- Blob loss (sync wipe) with a surviving PRF credential is recoverable only
  via a controller that still holds the seed (session or blob); otherwise
  encrypted data is honestly reported unrecoverable — matching the existing
  signature-derived scheme's loss semantics.
- Security review obligation: AEAD choice, HKDF info-strings, and salt
  versioning reviewed with the same rigor as the existing crypto utils
  (constitution I applies to key-handling code, not just Solidity).

## Encryption key phrase (B-041)

Provider: `frontend/src/lib/passkey/recoveryPhrase.js`. The master seed as 28 words of the BIP-39
English list. It is **not** a BIP-39 mnemonic: 28 is not a BIP-39 length, so other wallets refuse it.

308 bits, most significant first, as 28 × 11-bit indexes:

| Bits | Field |
|---|---|
| 4 | version, `1` |
| 16 | account tag: first 2 bytes of SHA-256(`fairwins-seed-phrase-account-v1` ‖ 20-byte address) |
| 256 | master seed |
| 32 | checksum: first 4 bytes of SHA-256(`fairwins-seed-phrase-checksum-v1` ‖ version byte ‖ address ‖ seed) |

`seedId` = HKDF-SHA256(seed, salt = 32 zero bytes, info = `fairwins-seed-id-v1`), 8 bytes, hex. It is
public and names a seed in local storage (held seeds, Bitcoin ledgers).

- The layout, both domains and the `seedId` info string are permanent. Vectors are pinned in
  `recoveryPhrase.test.js`; a change needs a new version number, and version 1 must stay readable.
- Checked offline, before any passkey prompt: word count, unknown word, version, account, checksum.
- Restore never deletes a wrapped seed. No copy for this credential ⇒ it becomes the active one.
  A different one ⇒ appended to `fairwins.passkey.heldSeeds.v1`, wrapped under the same KEK. An active copy this credential cannot
  open ⇒ moved there unopened with `seedId: null`, and the restored one becomes active.
- Before a restore is saved, the seed's X25519 key is compared with the published one on every chain
  that has a registry, and the current backup is trial-opened. Each check is `match`, `differs`,
  `none` or `unreadable`. None blocks; the member decides, and `unreadable` is never shown as a match.
- Every wrapped copy carries its `seedId`, written with it or when it is next opened. `revokeController`
  deletes a copy only when a remaining controller passkey holds the SAME `seedId`,
  active or held, in a copy it has opened in this browser (`openedAt`, removed when an opening
  fails). A name alone is not proof. A copy with no `seedId` counts as a different seed.
- The phrase is shown after a fresh ceremony and is never persisted, transmitted, copied to the
  clipboard by the app, or included in an error.

## Switching between held seeds (B-042)

Providers: `frontend/src/lib/passkey/keySwitch.js`, `keyRegistration.js`. The key in use changes in one
browser for one credential; the registered key changes for the account. No derivation constant or
wrapping format changes.

- Order: one ceremony opens the active and the chosen copy → both are checked and shown → the active
  copy, ciphertext unchanged, is appended to the held list → read back → the chosen copy is written as
  active → read back → holders of derived keys are told. No held entry is ever removed, including the
  chosen one. A stop at any step leaves an extra copy, never one fewer.
- The active copy must still be the one that was opened, or the switch is refused.
- Active copy does not open ⇒ held with `seedId: null`, and the switch goes on. Chosen copy does not
  open ⇒ refused with nothing written.
- Held entries are told apart by ciphertext. One with `seedId: null` is named when it is opened,
  and is never a spare before that.
- Stops while a Bitcoin send from this browser is pending or cannot be checked, before the ceremony
  and again before the write. The member can go on; that covers only the sends they were told about.
- A switch registers the chosen key and then switches this browser, in that order. Written: every
  registry of the cohort that holds another key and takes a passkey transaction; if there is none and no
  registry holds the chosen key, one empty one. Readers treat registries that disagree as a different key.
- A registration is recorded before it leaves, and while it has no known outcome no other is sent unasked.
  Registrations are not ordered: an earlier one can land after a later one and replace its key.
- Without a registration a switch is allowed only as "this browser only", after the member was told that
  other devices may open the earlier key without a warning.
- An active copy that opens while another key is registered stays in use, and the member is told.
- Registration elsewhere happens unasked only
  where the registry answers that the account has none and no other chain's registry holds a different
  key or fails to answer (a new account excepted for the latter).
- Other held seeds of the session's credential may READ (terms, backups, saved codes), from the same
  ceremony. Only the active seed encrypts.

## A seed made by the account's first passkey (B-040)

Providers: `frontend/src/lib/passkey/prfKeys.js` (`seedFromPrfOutput`), `passkeyKey.js`, `userHandle.js`.
Only for accounts created while `VITE_PASSKEY_MAKES_KEY_ENABLED` is on. Every other account keeps the
random seed above. **Everything in the first two tables is wallet-breaking if changed.**

```text
masterSeed = HKDF-SHA256(ikm = prfOutput, salt = 32 zero bytes, info = "fairwins-master-seed-v1", 32 bytes)
```

`prfOutput` is the one from the pipeline above, with the same `SALT_FAIRWINS_V1`. It must be exactly 32
bytes, from an assertion (never the creation ceremony) with the user-verified flag, whose signature is
by the account's initial owner key. The KEK comes from the same output with a different info string, so
neither gives away the other, and the wrapped copy says nothing about the seed beyond its `seedId`.

| PRF output | Seed | X25519 public key |
|---|---|---|
| `000102…1e1f` | `a6450442945f35c1bae8a28c96b561e67912bea255e52bd361252ef7ecd794b7` | `1e98985445ac016a41eced70fa22398bc87acd66e3eb4ba04c4e47dc1869c462` |
| 32 × `ff` | `9c4b6c933c8165392f613baa3ece3cd8a1eb6188b385c72d1d70c6f77ed92abc` | `2c12ef61e36c28beb50060cb7e2f935c04dfc52b712bbd44a86da241880a3205` |

The mark is the WebAuthn `user.id`, 24 bytes. It is not secret, and the password manager can see it.

| Bytes | Field |
|---|---|
| 0-3 | `46 57 50 4b` ("FWPK") |
| 4 | version, `1` |
| 5 | `1` the account's first passkey, makes the seed; `2` added later, never makes one |
| 6-7 | reserved, `0` |
| 8-23 | random |

- No magic ⇒ unmarked ⇒ the random-seed rules. Magic with any other version, kind, length or reserved
  value ⇒ refused as made by a newer version, never read as unmarked.
- A passkey made in wallet recovery gets kind 2 only where this browser holds a marked passkey of that
  account. Otherwise it is unmarked: nothing on chain says how the account was made.
- An unmarked passkey gets no random seed while this browser holds a marked one of the same account. When it
  is not the account's first owner, or its provider never returned a user handle, the question about a first
  key says that another passkey, or this one, may already make the key. An empty user handle counts as none.
- Kinds 1 and 2 never get a random seed. If the mark first shows up in the assertion, `initMasterSeed`
  records it and stops before it makes anything.
- Kind 1 derives only when the session account is the counterfactual address of this passkey as sole
  owner at nonce 0. Traces are compared with it: the registered key on every chain, the backup, Bitcoin
  ledgers, other passkeys' copies, held copies, and codes locked with another key.

| Found | Result |
|---|---|
| account made in this tab, no trace of another key | seed used |
| something fits, nothing differs, everything was read | seed used, member told its name |
| anything differs | refused, copy set aside in the held list |
| nothing differs, something could not be read | refused as retryable, copy set aside |
| the held list or another record here is damaged | refused, nothing saved (an account made in this tab goes on) |
| nothing to compare with | member asked; their yes goes through the same comparison |

- **Known gap.** A switch on another device is seen only if its key was registered, backed up, or used in
  this browser. Switches register since B-040. One made before that, or for this browser only, leaves the
  first key registered: another device opens the first key and says so.
- **Known gap.** A build from before B-040 does not know the mark. It asks "Is this your first time?"
  and makes a random seed after a yes.
- Removing the passkey from the account does not change the seed. Whoever has the passkey can always
  make it again.
