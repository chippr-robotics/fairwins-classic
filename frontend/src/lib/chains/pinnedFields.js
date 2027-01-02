/**
 * Does a prepared transaction still carry what the caller asked for?
 *
 * Both signers for a held key (`localKeySigner`, `HardwareSigner`) have viem prepare the
 * transaction, and viem asks the node for `eth_fillTransaction`. A node's answer can replace values
 * the caller pinned: a `gasPrice` is dropped when the answer says type 2, and an answer with a
 * `feePayerSignature` is taken whole. The recovered-account sweep sizes its reserve from those pins
 * (issues #1301/#1327), so each signer compares before it signs and refuses a difference.
 */
const FEE_FIELDS = { legacy: ['gasPrice'], eip2930: ['gasPrice'], eip1559: ['maxFeePerGas', 'maxPriorityFeePerGas'] }
const PINNABLE = [
  ['nonce', 'nonce'],
  ['gas', 'gas limit'],
  ['gasPrice', 'gas price'],
  ['maxFeePerGas', 'maximum fee'],
  ['maxPriorityFeePerGas', 'priority fee'],
]

// Blank is blank however it was written: viem drops an empty string, null and undefined alike.
const lower = (v) => String(v || '0x').toLowerCase()

/**
 * The first field of `prepared` that is not what `asked` said, as a member would read it, or null.
 *
 * Recipient, amount and call data are compared always: blank means none, and is never the node's to
 * fill. Nonce, gas and fees are compared only where pinned. Fees are read by the transaction's TYPE,
 * because that decides which of them is signed: a node may report a `gasPrice` on a type 2
 * transaction, and a pinned `gasPrice` on one is not signed at all.
 *
 * @param {object} asked - the request as given to viem (viem's spellings)
 * @param {object} prepared - the transaction about to be signed
 * @returns {string|null}
 */
export function changedField(asked, prepared) {
  if (lower(asked.to) !== lower(prepared.to)) return 'recipient'
  if (BigInt(asked.value ?? 0) !== BigInt(prepared.value ?? 0)) return 'amount'
  if (lower(asked.data) !== lower(prepared.data)) return 'call data'
  const signedFees = FEE_FIELDS[prepared.type] ?? []
  for (const [field, name] of PINNABLE) {
    if (asked[field] == null) continue
    const signed = field === 'nonce' || field === 'gas' || signedFees.includes(field)
    if (!signed || prepared[field] == null || BigInt(prepared[field]) !== BigInt(asked[field])) return name
  }
  return null
}
