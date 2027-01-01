import { NETWORKS } from '../../config/networks'
import { walletHostFor } from '../../config/sameOriginRpc'
import { usePasskeySession } from '../../lib/network/usePasskeySession'

/**
 * Said beside an offer to switch networks in a `same-origin` build (spec 128), where the wallet
 * would be given a host other than the node serving this app. Renders nothing otherwise, and
 * nothing for a passkey session, which has no wallet to give a host to.
 */
function WalletRpcDisclosure({ chainId, className }) {
  const passkey = usePasskeySession()
  const host = walletHostFor(chainId)
  if (host === null || passkey) return null
  const name = NETWORKS[chainId]?.name ?? `chain ${chainId}`
  return (
    <span className={className}>
      {`If your wallet does not already know ${name}, it will be given ${host} to reach it.`}
    </span>
  )
}

export default WalletRpcDisclosure
