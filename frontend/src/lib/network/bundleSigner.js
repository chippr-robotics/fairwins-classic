/**
 * Spec 128 — a single-network bundle signs for its network only.
 *
 * Every check here is on the value that is SIGNED: the typed data's own domain, the transaction a
 * key or a device is about to sign, and for a browser wallet (which writes the chain id itself) the
 * network the wallet is on. Personal messages carry no network and are left alone.
 *
 * In every other build a signer and an account are returned untouched.
 */
import { bundleNetworkId, namedNetworkRefusal, otherNetworkRefusal, otherWalletNetworkRefusal } from '../../config/bundle'

/**
 * Why a payload naming `chainId` may not be signed here, or `null`.
 *
 * The id must be a number or a bigint. A missing one is valid on every network, and viem leaves a
 * chain id that is a STRING out of the EIP-712 domain it hashes, which is the same thing.
 */
export function signedNetworkRefusal(chainId) {
  const own = bundleNetworkId()
  if (own === null) return null
  if ((typeof chainId === 'number' || typeof chainId === 'bigint') && Number(chainId) === own) return null
  return (
    otherNetworkRefusal(chainId, 'This signature') ??
    'This request does not say which network it is for, so its signature could be used on any. Nothing has been signed.'
  )
}

const assertSigned = (chainId) => {
  const reason = signedNetworkRefusal(chainId)
  if (reason) throw new Error(reason)
}

/** A wallet's ethers-shaped signer, bound to the bundle's network. */
export function bundleSigner(signer, walletChainId) {
  if (!signer || bundleNetworkId() === null) return signer
  const assertWallet = (chainId) => {
    const reason = otherWalletNetworkRefusal(chainId)
    if (reason) throw new Error(reason)
  }
  return {
    ...signer,
    async signTypedData(domain, types, value) {
      assertSigned(domain?.chainId)
      assertWallet(walletChainId())
      return signer.signTypedData(domain, types, value)
    },
    async sendTransaction(tx) {
      const named = namedNetworkRefusal(tx?.chainId, 'This signature')
      if (named) throw new Error(named)
      assertWallet(walletChainId())
      // `walletChainId` is the app's record and can lag the wallet. A signer built for a chain is
      // checked against the wallet by viem as it sends; one built for none asks the wallet here.
      assertWallet((await signer.provider?.getNetwork())?.chainId)
      return signer.sendTransaction(tx)
    },
  }
}

/**
 * A viem local account (a key this app holds), bound the same way. The check is inside the account
 * because viem takes the chain id from the node where the node answers `eth_fillTransaction`, so
 * the transaction asked for and the one signed can differ.
 */
export function bundleAccount(account) {
  if (!account || bundleNetworkId() === null) return account
  return {
    ...account,
    async signTransaction(tx, options) {
      assertSigned(tx?.chainId)
      return account.signTransaction(tx, options)
    },
    async signTypedData(typedData) {
      assertSigned(typedData?.domain?.chainId)
      return account.signTypedData(typedData)
    },
  }
}
