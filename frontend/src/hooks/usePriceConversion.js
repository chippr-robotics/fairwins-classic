import { useState, useEffect, useCallback } from 'react'
import logger from '../utils/logger'
import { NETWORKS, getCurrentChainId } from '../config/networks'
import { getPortfolioRegistry, getPortfolioChainIds } from '../config/assetTaxonomy'
import { fetchPortfolioPrices, underlyingSymbolOf } from '../lib/portfolio/prices'

const REFRESH_MS = 300000
const POL = 'POL'

/** Whether any network of this build is paid for in POL, which is the only use for the quote. */
const buildHasPolNetwork = () =>
  Object.values(NETWORKS).some((net) => net.nativeCurrency?.symbol === POL)

/**
 * USD price of `chainId`'s native coin from the portfolio's on-chain ladder (Chainlink feed,
 * then DEX pool spot: lib/portfolio/prices.js). `null` when neither source answers.
 */
async function readOnchainNativeUsd(chainId, symbol) {
  try {
    const entries = getPortfolioRegistry(chainId).filter(
      (entry) => entry.kind !== 'nft' && underlyingSymbolOf(entry) === symbol,
    )
    // The portfolio's roster (mainnets, where the feeds are) plus the chain being priced.
    // Only the keys are read.
    const roster = new Map([chainId, ...getPortfolioChainIds()].map((id) => [id, null]))
    const prices = await fetchPortfolioPrices(roster, entries)
    return prices.get(symbol)?.usd ?? null
  } catch {
    return null
  }
}

/**
 * The USD price of a chain's native coin (`chainId`, default the build's network).
 *
 * Which source prices it is decided by the network's native currency:
 *  - POL: the CoinGecko quote, falling back to VITE_POL_USD_FALLBACK (legacy
 *    VITE_MATIC_USD_FALLBACK still honoured, else 0.5) when the request fails.
 *  - anything else: the on-chain ladder the portfolio uses. No source ⇒ the rate is `null` and
 *    the value is unavailable. A POL quote is never applied to another coin.
 *
 * A build with no POL network (spec 128) makes no request to CoinGecko at all.
 */
function usePriceConversion({ chainId } = {}) {
  const targetChainId = chainId ?? getCurrentChainId()
  const symbol = NETWORKS[targetChainId]?.nativeCurrency?.symbol ?? null
  const isPolChain = symbol === POL
  const [polUsdRate, setPolUsdRate] = useState(null)
  const [polLoading, setPolLoading] = useState(buildHasPolNetwork)
  // Tagged with its chain, so one network's price can never be read as another's.
  const [onchain, setOnchain] = useState(null)
  const [error, setError] = useState(null)
  const [showUsd, setShowUsd] = useState(true)
  const [lastUpdate, setLastUpdate] = useState(null)

  const fetchPolPrice = useCallback(async () => {
    if (!buildHasPolNetwork()) return
    if (import.meta.env.VITE_SKIP_BLOCKCHAIN_CALLS === 'true') {
      setPolUsdRate(0.5)
      setPolLoading(false)
      setLastUpdate(new Date())
      return
    }

    try {
      setPolLoading(true)
      setError(null)

      // POL's CoinGecko ID is 'polygon-ecosystem-token' ('matic-network' is
      // the deprecated pre-migration token and no longer tracks the gas coin).
      const response = await fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=polygon-ecosystem-token&vs_currencies=usd',
        {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
          },
        }
      )

      if (!response.ok) {
        throw new Error(`Failed to fetch price: ${response.status}`)
      }

      const data = await response.json()

      if (data['polygon-ecosystem-token'] && data['polygon-ecosystem-token'].usd) {
        setPolUsdRate(data['polygon-ecosystem-token'].usd)
        setLastUpdate(new Date())
      } else {
        throw new Error('Invalid response format')
      }
    } catch (err) {
      logger.error('Error fetching POL price:', err)
      setError(err.message)
      const fallbackRate =
        import.meta.env.VITE_POL_USD_FALLBACK || import.meta.env.VITE_MATIC_USD_FALLBACK || 0.5
      setPolUsdRate(fallbackRate)
    } finally {
      setPolLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!buildHasPolNetwork()) return undefined
    fetchPolPrice()
    // Refresh every 5 minutes to stay polite with the public CoinGecko API.
    const interval = setInterval(fetchPolPrice, REFRESH_MS)
    return () => clearInterval(interval)
  }, [fetchPolPrice])

  const readsOnchain =
    Boolean(symbol) && !isPolChain && import.meta.env.VITE_SKIP_BLOCKCHAIN_CALLS !== 'true'

  // `isCurrent` is false once the chain being priced has changed. A read for an earlier chain
  // that lands late is dropped: it would replace this chain's result with one tagged for
  // another, and the value would read as unavailable until the next refresh.
  const fetchOnchainPrice = useCallback(async (isCurrent) => {
    if (!readsOnchain) return
    const usd = await readOnchainNativeUsd(targetChainId, symbol)
    if (typeof isCurrent === 'function' && !isCurrent()) return
    setOnchain({ chainId: targetChainId, usd })
    if (usd != null) setLastUpdate(new Date())
  }, [readsOnchain, targetChainId, symbol])

  useEffect(() => {
    if (!readsOnchain) return undefined
    let current = true
    const run = () => fetchOnchainPrice(() => current)
    run()
    const interval = setInterval(run, REFRESH_MS)
    return () => {
      current = false
      clearInterval(interval)
    }
  }, [readsOnchain, fetchOnchainPrice])

  const onchainForTarget = onchain?.chainId === targetChainId ? onchain : null
  const nativeUsdRate = isPolChain ? polUsdRate : (onchainForTarget?.usd ?? null)
  const loading = isPolChain ? polLoading : readsOnchain && !onchainForTarget
  const refreshPrice = isPolChain ? fetchPolPrice : fetchOnchainPrice

  const toggleCurrency = useCallback(() => {
    setShowUsd((prev) => !prev)
  }, [])

  // `null` means the amount has no price. Zero of anything is $0 and needs none.
  const convertToUsd = useCallback((nativeAmount) => {
    if (nativeAmount == null || parseFloat(nativeAmount) === 0) return 0
    if (!nativeUsdRate) return null
    return parseFloat(nativeAmount) * nativeUsdRate
  }, [nativeUsdRate])

  const formatPrice = useCallback((nativeAmount, options = {}) => {
    const {
      showBoth = false,
      decimals = 2,
      compact = false,
      symbol: unit = symbol ?? '',
    } = options

    const amount = parseFloat(nativeAmount) || 0
    const usdAmount = convertToUsd(amount)

    const formatUsd = (value) => {
      if (value == null) return '—'
      if (compact && value >= 1000000) {
        return `$${(value / 1000000).toFixed(2)}M`
      }
      if (compact && value >= 1000) {
        return `$${(value / 1000).toFixed(1)}K`
      }
      return `$${value.toFixed(decimals)}`
    }

    const formatNative = (value) => {
      if (compact && value >= 1000) {
        return `${(value / 1000).toFixed(1)}K ${unit}`
      }
      return `${value.toFixed(decimals)} ${unit}`
    }

    if (showBoth) {
      if (showUsd) {
        return `${formatUsd(usdAmount)} (${formatNative(amount)})`
      } else {
        return `${formatNative(amount)} (${formatUsd(usdAmount)})`
      }
    } else {
      return showUsd ? formatUsd(usdAmount) : formatNative(amount)
    }
  }, [convertToUsd, showUsd, symbol])

  return {
    // Back-compat alias: many callers still destructure `etcUsdRate`.
    etcUsdRate: nativeUsdRate,
    nativeUsdRate,
    loading,
    error,
    showUsd,
    toggleCurrency,
    convertToUsd,
    formatPrice,
    lastUpdate,
    refreshPrice
  }
}

export default usePriceConversion
