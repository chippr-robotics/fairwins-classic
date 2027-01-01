/**
 * TradeSection — the Trade tab's views: Swap | Wrap | Bridge | Perps | Hashprice.
 *
 * The view derives from `?view=`, so each is a direct link. An unknown value falls back to the first
 * view on offer.
 *
 * Every view is a surface the build must offer (spec 128, `VIEW_SURFACES`). Bridge explains per
 * asset what it cannot do, and keeps its in-progress list. Perps also needs a configured gateway.
 * Hashprice (spec 124) also needs a market recorded on the wallet's network or the build's cohort.
 */
import { useSearchParams } from 'react-router-dom'
import TradePanel from './TradePanel'
import PerpsView from '../perps/PerpsView'
import WrapView from '../wallet/WrapView'
import BridgePanel from '../wallet/BridgePanel'
import { perpsGatewayUrl } from '../../config/perps'
import HashPerpView from '../hashperp/HashPerpView'
import { useHashPerpChainId } from '../../hooks/useHashPerpChainId'
import { isFeatureEnabled } from '../../config/tenant'
import { surfaceForView } from '../../config/appNav'
import { isSurfaceOffered } from '../../config/surfaceAvailability'
import { hiddenReason } from '../../lib/nav/surfaceNotice'
import { SurfaceRedirect } from '../routing/SurfaceRoute'

export default function TradeSection() {
  const [searchParams, setSearchParams] = useSearchParams()
  const perpsPossible = perpsGatewayUrl() !== ''
  const hashpriceChainId = useHashPerpChainId()
  const hashpricePossible = isFeatureEnabled('hashperp') && hashpriceChainId != null

  const TABS = [
    { id: 'swap', label: 'Swap' },
    { id: 'wrap', label: 'Wrap' },
    { id: 'bridge', label: 'Bridge' },
    ...(perpsPossible ? [{ id: 'perps', label: 'Perps' }] : []),
    ...(hashpricePossible ? [{ id: 'hashprice', label: 'Hashprice' }] : []),
  ].filter((t) => isSurfaceOffered(surfaceForView('trade', t.id)))
  const requested = searchParams.get('view')
  const view = TABS.some((t) => t.id === requested) ? requested : TABS[0]?.id

  const setView = (next) => {
    const params = new URLSearchParams(searchParams)
    if (next === TABS[0]?.id) params.delete('view')
    else params.set('view', next)
    setSearchParams(params, { replace: true })
  }

  const requestedSurface = surfaceForView('trade', requested)
  const hiddenView = requestedSurface ? hiddenReason(requestedSurface) : null
  if (hiddenView) return <SurfaceRedirect reason={hiddenView} />

  return (
    <div className="trade-section-root">
      <div className="section-tabs" role="tablist" aria-label="Trade sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            className={`section-tab ${view === t.id ? 'active' : ''}`}
            onClick={() => setView(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {view === 'swap' && (
        <div role="tabpanel" aria-label="Swap" data-attention="trade-swap">
          <TradePanel />
        </div>
      )}
      {view === 'wrap' && (
        <div role="tabpanel" aria-label="Wrap" className="form-column" data-attention="trade-wrap">
          <WrapView />
        </div>
      )}
      {view === 'bridge' && (
        <div role="tabpanel" aria-label="Bridge" className="form-column" data-attention="trade-bridge">
          <BridgePanel />
        </div>
      )}
      {view === 'perps' && (
        <div role="tabpanel" aria-label="Perps" data-attention="trade-perps">
          <PerpsView />
        </div>
      )}
      {view === 'hashprice' && (
        <div role="tabpanel" aria-label="Hashprice" data-attention="trade-hashprice">
          {/* Keyed by network: a size and margin typed for one market never carry to another. */}
          <HashPerpView key={hashpriceChainId} />
        </div>
      )}
    </div>
  )
}
