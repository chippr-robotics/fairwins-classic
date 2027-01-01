# Contract: wager terms stored in the on-chain reference

Code: `frontend/src/utils/crypto/inlineEnvelope.js` (bytes), `frontend/src/utils/termsReference.js`
(what a reference is), `frontend/src/utils/termsBody.js` (what decrypted terms may hold),
`frontend/src/utils/wagerTerms.js` (where new terms are put). Fixed vectors: `frontend/src/test/crypto/inlineEnvelope.test.js`.

A wager stores one string, `metadataUri`, and its hash. Elsewhere that string names a file on IPFS
holding the encrypted terms. Where a deployment has no upload endpoint, the string carries the
encrypted terms themselves. The keys, the ciphers and the associated data are the same in both.
`metadataHash` is `keccak256` of the whole string in both.

## When it is written

| Build | New terms go to |
| :-- | :-- |
| Built-in service accounts (the default tenant) | IPFS. Never on chain. With IPFS reading off, creation is refused as before. |
| `settings.serviceAccounts: "deployment"`, upload endpoint set and IPFS reading on | IPFS |
| `settings.serviceAccounts: "deployment"`, anything else | the reference |

Every build reads both forms, with no request for this one, whatever it writes.

## Version 1

```
encrypted:inline:v1:<body>
```

`<body>` is base64url without padding. Unused bits in the last character must be zero, so an
envelope has exactly one reference. The bytes, in order, integers big-endian:

| Field | Bytes | Present | Value |
| :-- | --: | :-- | :-- |
| kind | 1 | always | 1 = `code-xchacha20poly1305`, 2 = `x25519-chacha20poly1305` |
| flags | 1 | always | bit 0: a terms version follows. Other bits must be 0. |
| terms hash | 32 | flag bit 0 | `termsVersion.hash`. The id is `terms@` and the hash's first 16 hex digits. |
| signing version | 1 | kind 2 | 1 to 255 |
| reader count | 1 | kind 2 | 1 to 255 |
| readers | 112 each | kind 2 | address 20, ephemeral public key 32, nonce 12, wrapped key 48 |
| content nonce | 24 or 12 | always | 24 for kind 1, 12 for kind 2 |
| ciphertext length | 2 | always | at least 16 |
| ciphertext | as stated | always | includes the 16-byte tag |

The body must end exactly there. The envelope's `version` and `mode` follow from the kind.

A reader refuses any other version, kind or flag, a wrong length, a non-canonical body, and a
reference over 1,400 characters. It then shows "These terms could not be read" and keeps every
action that does not need the terms. It never shows the string as if it were the description.

## What is refused on reading

Every build applies these, to both forms.

- **The reference.** A string starting `encrypted:`, or JSON with `version`, `algorithm` and
  `content`, says it is sealed. If this app cannot open it, it is unreadable, never plain text.
  The same words further into a sentence are plain text.
- **The decrypted terms.** The creator chose every byte, so the result is checked before a screen
  reads it. `description` must be text. Terms from before it had that name may use `text`, `title`,
  `name`, `question` or `terms`. Plaintext that is not JSON is the description. Each field of the
  market block is dropped if it has the wrong type. Unknown fields are ignored.
- **Length.** Text over 2,000 characters is cut there and ends with "[Shortened: the full text is
  longer than this app shows.]". The network form cannot reach that; a file on IPFS can.

An offer to a named opponent cannot be accepted in the app while its terms are unreadable. An open
challenge can, as when its terms are missing, and the app says the terms could not be read.

The writer decodes what it produced and compares it with the envelope, and refuses on any
difference. Version 1 never changes: wagers on chain depend on it. A new layout is `v2`.

**Not carried**: a post-quantum (X-Wing) envelope. Two readers would need about 3,300 characters
before any text. The writer refuses it by name and does not re-encrypt under a weaker key. No
wager in use has one: the key registry holds 32-byte X25519 keys only, so terms for a named
opponent are X25519 on IPFS too.

## Limits

- A description a member types is at most **280 bytes** of UTF-8. Checked in the form and again
  before the first wallet request.
- The app writes the description of an oracle-settled open challenge from the market, so the 280
  bytes do not apply and nothing is counted. The reference limit below does, checked at the same
  two points. A market that does not fit is refused, and the member is told to choose another.
- A reference is at most **1,400 characters**. 280 bytes for three readers always fit, including
  text that JSON escapes to two characters each.
- The sealed body holds the description (and the market of an oracle-settled open challenge)
  and nothing else. The rest of a wager is on chain already.

The contract sets no limit on `metadataUri` on any create path.

Reference length in characters, measured with the terms version present:

| Envelope | 0 bytes | 140 bytes | 280 bytes | JSON in base64, 280 bytes |
| :-- | --: | --: | --: | --: |
| Four-word code | 146 | 332 | 519 | 1,233 |
| X25519, 2 readers | 431 | 618 | 804 | 1,993 |
| X25519, 3 readers | 580 | 767 | 954 | 2,383 |

Gas to create, measured on a local chain with the repository's contracts and solc 0.8.24, after a
first wager by the same account:

| Reference length | Open challenge | 1v1 | 1v1 with an arbitrator |
| --: | --: | --: | --: |
| 75 (an IPFS reference) | 405,157 | 457,731 | 527,861 |
| 332 | 588,875 | 642,115 | 712,245 |
| 519 | 726,606 | 780,347 | 850,477 |
| 804 | 933,239 | 987,732 | 1,057,862 |
| 954 | 1,025,357 | 1,080,183 | 1,150,313 |
| 1,400 | 1,346,821 | 1,402,819 | 1,472,949 |

About 720 gas a character.

## What anyone can see

The ciphertext is public and permanent, and its length shows roughly how long the text is. The
readers' addresses are in it, as they are in the IPFS form; each is already a party named on chain.
