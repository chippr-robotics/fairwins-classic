import { useContext, useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { NETWORKS, getCurrentChainId } from '../../config/networks'
import { WalletContext } from '../../contexts/WalletContext.js'
import {
  getPendingSwitch,
  hasNoBuildEndpoint,
  isSameOriginDefault,
  subscribePendingSwitch,
} from '../../config/sameOriginRpc'
import { resolveRpcEndpoints } from '../../lib/network/rpcEndpoints'
import {
  NODE_STATES,
  checkNode,
  getNodeVerdict,
  subscribeNodeVerdicts,
} from '../../lib/network/nodeCheck'
import { useEndpointsRevision } from '../../hooks/useRpcEndpoints'
import WalletRpcDisclosure from './WalletRpcDisclosure'
import './NodeCheckNotice.css'

const nameOf = (chainId) => NETWORKS[chainId]?.name ?? `chain ${chainId}`

function sentence(verdict, chainId) {
  if (verdict.state === NODE_STATES.MISMATCH) {
    return `This node is on ${nameOf(verdict.reportedChainId)}, this app is built for ${nameOf(chainId)}. Nothing is read from it.`
  }
  if (verdict.state === NODE_STATES.NOT_RPC) {
    return 'This copy of the app is served by a host that does not answer chain requests.'
  }
  return 'The node serving this app did not answer, so the chain cannot be read.'
}

/**
 * Says why nothing can be read, in a `same-origin` build whose serving host is not a node for its
 * network (spec 128). Renders nothing in every other build, while the node is being asked, once it
 * has answered correctly, and where the member has set their own endpoint (spec 069).
 *
 * It also says so when the wallet is on a network such a build has no endpoint for, and, while the
 * wallet is being asked to switch, which host it will be given where that is not this node.
 *
 * An `ok` verdict is kept, not polled: the node was asked before anything was read, and asking
 * before every read would double the traffic. The cost is that the ethers providers are static
 * networks and the viem ones never re-ask, so a node repointed while the page is open IS read as
 * though it were this network until it is asked again. That happens when the tab is hidden and
 * shown; nothing notices while it stays in front.
 */
function NodeCheckNotice() {
  useEndpointsRevision()
  const walletChainId = useContext(WalletContext)?.chainId
  const chainId = getCurrentChainId()
  const applies = isSameOriginDefault(chainId) && resolveRpcEndpoints(chainId).source !== 'member'
  const verdict = useSyncExternalStore(subscribeNodeVerdicts, () => getNodeVerdict(chainId))

  const pendingSwitch = useSyncExternalStore(subscribePendingSwitch, getPendingSwitch)

  useEffect(() => {
    if (!applies) return undefined
    checkNode(chainId)
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkNode(chainId, { revalidate: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [applies, chainId])

  if (pendingSwitch !== null) {
    return (
      <div className="node-check-notice" role="status" data-node-state="wallet-host">
        <WalletRpcDisclosure chainId={pendingSwitch} />
      </div>
    )
  }

  const unserved =
    hasNoBuildEndpoint(walletChainId) && !resolveRpcEndpoints(walletChainId).primary
  if (unserved) {
    return (
      <div className="node-check-notice" role="alert" data-node-state="no-endpoint">
        <span>{`This copy of the app has no endpoint for ${nameOf(walletChainId)}.`}</span>
        <span>
          Set one in <Link to="/wallet?tab=network">Network settings</Link>.
        </span>
      </div>
    )
  }

  if (!applies || !verdict || verdict.state === NODE_STATES.OK) return null

  return (
    <div className="node-check-notice" role="alert" data-node-state={verdict.state}>
      <span>{sentence(verdict, chainId)}</span>
      <span>
        Set an endpoint in <Link to="/wallet?tab=network">Network settings</Link>.
      </span>
      <button type="button" onClick={() => checkNode(chainId, { again: true })}>
        Try again
      </button>
    </div>
  )
}

export default NodeCheckNotice
