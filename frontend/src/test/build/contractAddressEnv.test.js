/**
 * The static env-override table matches what the computed read resolved (backlog B-086).
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONTRACT_ADDRESS_ENV, contractAddressFromEnv } from '../../config/contractAddressEnv'
import { getContractAddress } from '../../config/contracts'

const here = import.meta.dirname
const read = (path) => readFileSync(join(here, '../..', path), 'utf8')

/** The two names the old computed read built for a contract. */
const envNames = (name) => [
  `VITE_${name.toUpperCase()}_ADDRESS`,
  `VITE_${name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}_ADDRESS`,
]

const names = Object.keys(CONTRACT_ADDRESS_ENV)

describe('contract address env overrides', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(names)('%s honours both spellings, the unseparated one first', (name) => {
    const [upper, snake] = envNames(name)
    vi.stubEnv(upper, '')
    vi.stubEnv(snake, '')
    expect(contractAddressFromEnv(name)).toBeUndefined()

    vi.stubEnv(snake, '0xsnake')
    expect(getContractAddress(name)).toBe('0xsnake')

    vi.stubEnv(upper, '0xupper')
    expect(getContractAddress(name)).toBe('0xupper')
  })

  it('reads exactly the variables it claims to', () => {
    const source = read('config/contractAddressEnv.js')
    const table = source.slice(source.indexOf('CONTRACT_ADDRESS_ENV = {'), source.indexOf('\n}\n'))
    const literal = [...table.matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)].map((m) => m[1])
    expect(literal).toEqual(names.flatMap((name) => [...new Set(envNames(name))]))
  })

  it('covers every contract key in every per-chain map', () => {
    const source = read('config/contracts.js')
    const blocks = [...source.matchAll(/^const \w+_CONTRACTS = \{\n([\s\S]*?)^\}/gm)]
      .map((m) => m[1])
      .filter((body) => /^ {2}\w+: /m.test(body))
    expect(blocks.length).toBeGreaterThanOrEqual(9)
    const keys = new Set(blocks.flatMap((body) => [...body.matchAll(/^ {2}([A-Za-z]\w*): /gm)].map((m) => m[1])))
    const chains = /^\d+$/
    const missing = [...keys].filter((key) => !chains.test(key) && !Object.hasOwn(CONTRACT_ADDRESS_ENV, key))
    expect(missing, 'add these to config/contractAddressEnv.js').toEqual([])
  })

  it('covers every name the app passes to getContractAddress literally', () => {
    const called = [
      'friendGroupMarketFactory',
      'keyRegistry',
      'membershipManager',
      'nullifierRegistry',
      'paymentProcessor',
      'paymentToken',
      'sanctionsGuard',
      'tierRegistry',
      'wagerRegistry',
      'zkKeyManager',
    ]
    expect(called.filter((name) => !Object.hasOwn(CONTRACT_ADDRESS_ENV, name))).toEqual([])
  })

  it('has no override for an unknown name, including an Object.prototype one', () => {
    vi.stubEnv('VITE_NOSUCHCONTRACT_ADDRESS', '0xnope')
    expect(contractAddressFromEnv('noSuchContract')).toBeUndefined()
    expect(contractAddressFromEnv('constructor')).toBeUndefined()
  })
})
