/**
 * A network advertises wagers only where an escrow contract is recorded for it.
 */
import { describe, it, expect } from 'vitest'
import { NETWORKS } from '../config/networks'
import { getContractAddressForChain } from '../config/contracts'

describe('capability record and deployment record', () => {
  it('Ethereum Classic has no wager contract recorded, and says it has no wagers', () => {
    expect(getContractAddressForChain('wagerRegistry', 61)).toBeFalsy()
    expect(getContractAddressForChain('friendGroupMarketFactory', 61)).toBeFalsy()
    expect(NETWORKS[61].capabilities.friendMarkets).toBe(false)
  })
})
