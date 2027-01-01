/**
 * Spec 128 — a single-network bundle signs for its network only.
 *
 * A wallet left on another network (the automatic switch refused) still hands the app a signer,
 * and an injected wallet sends wherever it happens to be. This refuses, before the wallet is asked,
 * a transaction or typed data for any other network, and anything sent while the wallet is on one.
 * Personal messages carry no network and are left alone.
 *
 * In every other build the signer is returned untouched.
 */
import { bundleNetworkId, otherNetworkRefusal, otherWalletNetworkRefusal } from '../../config/bundle'

export function bundleSigner(signer, walletChainId) {
  if (!signer || bundleNetworkId() === null) return signer
  const assertServed = (requested) => {
    const reason = otherNetworkRefusal(requested, 'This signature') ?? otherWalletNetworkRefusal(walletChainId())
    if (reason) throw new Error(reason)
  }
  return {
    ...signer,
    async signTypedData(domain, types, value) {
      assertServed(domain?.chainId)
      return signer.signTypedData(domain, types, value)
    },
    async sendTransaction(tx) {
      assertServed(tx?.chainId)
      return signer.sendTransaction(tx)
    },
  }
}
