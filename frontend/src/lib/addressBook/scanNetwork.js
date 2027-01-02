/**
 * Spec 128 (FR-002) — the network a scanned code says it is for, and the refusal a single-network
 * bundle shows for another one. Apart from `scanAddress.js` so that a screen can ask for the
 * sentence while a suite replaces the extraction.
 */
import { otherNetworkRefusal } from '../../config/bundle'
import { CHAIN_SHORTNAMES } from '../custody/safeVault'

/**
 * The chain a scanned string says it is for, or `null` when it says none: an EIP-681
 * `ethereum:…@<chain>` URI, a link with a `chain=` parameter, or an EIP-3770 `<name>:0x…` prefix.
 */
export function scannedChainId(decodedText) {
  if (typeof decodedText !== 'string') return null
  const text = decodedText.trim()
  const eip681 = /^ethereum:[^/?]*@(0x[0-9a-fA-F]+|\d+)/i.exec(text)
  if (eip681) return Number(eip681[1])
  if (/^https?:/i.test(text)) {
    try {
      const chain = new URL(text).searchParams.get('chain')
      return /^\d+$/.test(chain ?? '') ? Number(chain) : null
    } catch {
      return null
    }
  }
  const prefixed = /^([a-z0-9-]+):0x[a-fA-F0-9]{40}$/i.exec(text)
  return prefixed ? (CHAIN_SHORTNAMES[prefixed[1].toLowerCase()] ?? null) : null
}

/**
 * The sentence an address field shows for a scan it refuses, or `null`. Always `null` in a build
 * that carries all of its networks.
 */
export function scanRefusal(decodedText) {
  const refusal = otherNetworkRefusal(scannedChainId(decodedText), 'This code')
  return refusal ? `${refusal} Nothing was filled in.` : null
}
