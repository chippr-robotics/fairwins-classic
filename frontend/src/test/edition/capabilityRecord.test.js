// Spec 128 — a network capability does not claim a contract the deployment record lacks.
import { describe, expect, it } from 'vitest'
import { NETWORKS } from '../../config/networks'
import { getContractAddressForChain } from '../../config/contracts'

// Only flags that mean exactly "this contract is here". `bridge`, for one, is router config and
// has its own contract row in the availability table.
const CAPABILITY_CONTRACTS = { friendMarkets: 'wagerRegistry' }

describe.each(Object.values(NETWORKS).map((net) => [net.chainId, net]))('chain %i', (chainId, net) => {
  it.each(Object.entries(CAPABILITY_CONTRACTS))('%s only where %s is recorded', (capability, contract) => {
    if (net.capabilities[capability]) {
      expect(getContractAddressForChain(contract, chainId)).toMatch(/^0x[0-9a-fA-F]{40}$/)
    }
  })
})
