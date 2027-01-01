import { useContext, useEffect, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { NETWORKS, getCurrentChainId } from '../../config/networks'
import { WalletContext } from '../../contexts/WalletContext.js'
import { hasNoBuildEndpoint, isSameOriginDefault } from '../../config/sameOriginRpc'
import { resolveRpcEndpoints } from '../../lib/network/rpcEndpoints'
import {
  NODE_STATES,
  checkNode,
  getNodeVerdict,
  subscribeNodeVerdicts,
} from '../../lib/network/nodeCheck'
import { useEndpointsRevision } from '../../hooks/useRpcEndpoints'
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
 * It also says so when the wallet is on a network such a build has no endpoint for.
 */
function NodeCheckNotice() {
  useEndpointsRevision()
  const walletChainId = useContext(WalletContext)?.chainId
  const chainId = getCurrentChainId()
  const applies = isSameOriginDefault(chainId) && resolveRpcEndpoints(chainId).source !== 'member'
  const verdict = useSyncExternalStore(subscribeNodeVerdicts, () => getNodeVerdict(chainId))

  useEffect(() => {
    if (applies) checkNode(chainId)
  }, [applies, chainId])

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
      {verdict.state !== NODE_STATES.MISMATCH && (
        <button type="button" onClick={() => checkNode(chainId, { again: true })}>
          Try again
        </button>
      )}
    </div>
  )
}

export default NodeCheckNotice
