import { useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { getCurrentChainId } from '../../config/networks'
import { declaredNetworkName } from '../../config/networkBound'
import { isSameOriginDefault } from '../../config/sameOriginRpc'
import { resolveRpcEndpoints } from '../../lib/network/rpcEndpoints'
import {
  NODE_STATES,
  checkNode,
  getNodeVerdict,
  subscribeNodeVerdicts,
} from '../../lib/network/nodeCheck'
import { useEndpointsRevision } from '../../hooks/useRpcEndpoints'
import './NodeCheckNotice.css'

// A single-network build does not hold its sibling in `NETWORKS`, and this still names it.
const nameOf = (chainId) => declaredNetworkName(chainId)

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
 * An `ok` verdict is kept, not polled: the node was asked before anything was read, and asking
 * before every read would double the traffic. The cost is that the ethers providers are static
 * networks and the viem ones never re-ask, so a node repointed while the page is open IS read as
 * though it were this network until it is asked again. That happens when the tab is hidden and
 * shown; nothing notices while it stays in front.
 */
function NodeCheckNotice() {
  useEndpointsRevision()
  const chainId = getCurrentChainId()
  const applies = isSameOriginDefault(chainId) && resolveRpcEndpoints(chainId).source !== 'member'
  const verdict = useSyncExternalStore(subscribeNodeVerdicts, () => getNodeVerdict(chainId))

  useEffect(() => {
    if (!applies) return undefined
    checkNode(chainId)
    const onVisible = () => {
      if (document.visibilityState === 'visible') checkNode(chainId, { revalidate: true })
    }
    // Capture, so the re-ask is under way (and holding requests) before anything that refetches
    // on the same event gets to run.
    document.addEventListener('visibilitychange', onVisible, true)
    return () => document.removeEventListener('visibilitychange', onVisible, true)
  }, [applies, chainId])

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
