/**
 * `changedField` — the comparison both held-key signers make before a signature exists. The signer
 * suites drive the substitutions viem lets through today; this covers every field, including the
 * ones viem does not take from a node at present.
 */
import { describe, it, expect } from 'vitest'
import { changedField } from '../../lib/chains/pinnedFields'

const TO = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const OTHER = `0x${'66'.repeat(20)}`
const asked = { to: TO, value: 5n, data: '0xabcd', nonce: 0, gas: 30000n, maxFeePerGas: 99n, maxPriorityFeePerGas: 3n }
const prepared = { ...asked, to: TO.toLowerCase(), type: 'eip1559' }
const legacyAsked = { to: TO, value: 5n, gasPrice: 99n }

describe('changedField', () => {
  it('finds nothing when every asked-for value arrived', () => {
    expect(changedField(asked, prepared)).toBeNull()
    expect(changedField(legacyAsked, { ...legacyAsked, type: 'legacy' })).toBeNull()
    expect(changedField(legacyAsked, { ...legacyAsked, type: 'eip2930' })).toBeNull()
  })

  it.each([
    ['recipient', { to: OTHER }],
    ['recipient', { to: undefined }],
    ['amount', { value: 6n }],
    ['call data', { data: '0xdead' }],
    ['nonce', { nonce: 1 }],
    ['nonce', { nonce: undefined }],
    ['gas limit', { gas: 30001n }],
    ['maximum fee', { maxFeePerGas: 100n }],
    ['priority fee', { maxPriorityFeePerGas: 4n }],
    ['maximum fee', { type: 'legacy', gasPrice: 99n }],
  ])('names the %s when it changed: %o', (name, change) => {
    expect(changedField(asked, { ...prepared, ...change })).toBe(name)
  })

  it('names the gas price when it changed, or when the transaction is no longer priced by it', () => {
    expect(changedField(legacyAsked, { ...legacyAsked, type: 'legacy', gasPrice: 100n })).toBe('gas price')
    expect(changedField(legacyAsked, { ...legacyAsked, type: 'eip1559', maxFeePerGas: 99n })).toBe('gas price')
  })

  it('leaves blank gas, fees and nonce to the node, but not a blank recipient, amount or call data', () => {
    const filled = { type: 'eip1559', nonce: 9, gas: 1n, maxFeePerGas: 2n, maxPriorityFeePerGas: 1n }
    expect(changedField({ to: TO }, { to: TO, ...filled })).toBeNull()
    expect(changedField({ to: TO }, { to: TO, ...filled, value: 1n })).toBe('amount')
    expect(changedField({ to: TO }, { to: TO, ...filled, data: '0xdead' })).toBe('call data')
    expect(changedField({ data: '0x60' }, { data: '0x60', ...filled, to: OTHER })).toBe('recipient')
  })
  it('reads an empty string as blank, as viem does', () => {
    const prepared = { to: '0x' + '11'.repeat(20), type: 'eip1559' }
    expect(changedField({ to: prepared.to, data: '' }, prepared)).toBeNull()
    expect(changedField({ to: prepared.to, data: '' }, { ...prepared, data: '0xdead' })).toBe('call data')
  })
})
