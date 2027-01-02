// Spec 129 — the closed list is exactly what the console uses, and what the contract states.
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NODE_ACTIONS } from '../../lib/node/actions'
import { CONSOLE_NAMESPACES, NODE_METHODS, NODE_PATHS, NODE_RESOURCES, NODE_TOOLS, OPERATOR_NAMESPACES } from '../../lib/node/methods'

const SRC = resolve(process.cwd(), 'src')
const read = (path) => readFileSync(resolve(SRC, path), 'utf8')
const READERS = ['lib/node/miningReads.js', 'lib/node/nodeReads.js', 'components/node/parts/actionPreviews.js'].map(read).join('\n')
const CONTRACT = readFileSync(resolve(process.cwd(), '..', 'specs', '129-node-operator-apps', 'contracts', 'node-rpc.md'), 'utf8')

const quoted = (name) => READERS.includes(`'${name}'`)

describe('the closed list', () => {
  it('has no read that no reader sends', () => {
    const reads = Object.entries(NODE_METHODS).filter(([, row]) => !row.write).map(([method]) => method)
    expect(reads.filter((method) => !quoted(method))).toEqual([])
  })

  it('has no write that no action sends', () => {
    const sent = new Set(Object.values(NODE_ACTIONS).map((action) => action.method))
    const writes = Object.entries(NODE_METHODS).filter(([, row]) => row.write).map(([method]) => method)
    expect(writes.filter((method) => !sent.has(method))).toEqual([])
  })

  it('has no tool, resource or path that no reader asks for', () => {
    expect(NODE_TOOLS.filter((tool) => !quoted(tool))).toEqual([])
    expect(NODE_RESOURCES.filter((uri) => !quoted(uri))).toEqual([])
    expect(NODE_PATHS.filter((path) => !quoted(path))).toEqual([])
  })

  it('every tool only reads: none is a managed-miner write', () => {
    expect(NODE_TOOLS.filter((tool) => /(point_here|_restore|_restart|_enable_pool|_disable_pool)$/.test(tool))).toEqual([])
  })

  it('every namespace a method names is one the console says it uses', () => {
    for (const [method, row] of Object.entries(NODE_METHODS)) {
      expect(['rpc', ...CONSOLE_NAMESPACES], method).toContain(row.namespace)
    }
    // What can change a node is a subset the exposure warning knows by name.
    const writing = new Set(Object.values(NODE_METHODS).filter((row) => row.write).map((row) => row.namespace))
    for (const namespace of writing) expect(OPERATOR_NAMESPACES).toContain(namespace)
  })
})

describe('no other file talks to the node for the console', () => {
  const files = (dir) =>
    readdirSync(resolve(SRC, dir), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
    )

  it('only nodeClient calls fetch', () => {
    const offenders = [...files('lib/node'), ...files('components/node')]
      .filter((path) => path !== 'lib/node/nodeClient.js')
      .filter((path) => /\bfetch\s*\(|XMLHttpRequest|WebSocket|JsonRpcProvider|getReadProvider|makeReadProvider/.test(read(path)))
    expect(offenders).toEqual([])
  })

  it('nothing in the console reads a wallet, a signer or a role', () => {
    const offenders = [...files('lib/node'), ...files('components/node')].filter((path) =>
      /useWeb3|useWallet\b|useAdminWeb3|useAdminAccess|signer|hasRoleOnChain/.test(read(path)),
    )
    expect(offenders).toEqual([])
  })
})

describe('the contract with the host (contracts/node-rpc.md)', () => {
  it('names every method, tool, resource and path the console sends', () => {
    const all = [...Object.keys(NODE_METHODS), ...NODE_TOOLS, ...NODE_RESOURCES, ...NODE_PATHS]
    expect(all.filter((name) => !CONTRACT.includes(`\`${name}\``))).toEqual([])
  })

  it('names no method the console does not send', () => {
    const table = CONTRACT.split('## What is never sent')[0]
    const named = [...table.matchAll(/`((?:eth|net|web3|miner|pool|admin|txpool|rpc)_[A-Za-z]+)`/g)].map((m) => m[1])
    const known = new Set([...Object.keys(NODE_METHODS), 'eth_chainId'])
    expect([...new Set(named)].filter((method) => !known.has(method))).toEqual([])
  })
})
