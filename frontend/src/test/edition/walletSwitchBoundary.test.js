/**
 * Spec 128 — a wallet can be asked to switch from ONE place, `useDisclosedSwitchChain`, which asks
 * the member first where the wallet would be handed a public host. A new caller of wagmi's own
 * switch, or of the wallet's methods, would skip that silently, so the source is scanned for one.
 * (`WalletContext.switchNetwork` goes through the hook.)
 */
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const FRONTEND = path.resolve(__dirname, '../../..')
const ROOTS = ['src', 'miniapps']
const THE_HOOK = 'src/lib/network/useDisclosedSwitchChain.js'
// The passkey connector IMPLEMENTS switching; there is no wallet to hand a host to.
const IMPLEMENTS = 'src/connectors/passkey.js'

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return ['node_modules', 'test', '__tests__', 'dist'].includes(entry.name) ? [] : sources(full)
    }
    return /\.(jsx?|tsx?|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : []
  })
}

const RULES = [
  ['imports a switch from wagmi', /\b(?:import|export)\s*\{[^}]*\b(?:useSwitchChain|useSwitchNetwork|switchChain)\b[^}]*\}\s*from\s*['"](?:wagmi|@wagmi\/core)[^'"]*['"]/],
  ['imports all of wagmi', /\b(?:import|export)\s*\*\s*(?:as\s+\w+\s+)?from\s*['"](?:wagmi|@wagmi\/core)[^'"]*['"]/],
  ['asks the wallet itself', /['"`]wallet_(?:addEthereumChain|switchEthereumChain)['"`]/],
  ['calls a connector switch', /connector\??\.switchChain\b/],
]

/** Code only: the comments in this tree name these often. */
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/.*$/gm, '$1')

const found = (text) => RULES.filter(([, rule]) => rule.test(withoutComments(text))).map(([name]) => name)

describe('every wallet network switch goes through the disclosing hook', () => {
  const files = ROOTS.flatMap((root) => sources(path.join(FRONTEND, root))).map((file) =>
    path.relative(FRONTEND, file).split(path.sep).join('/'),
  )

  it('the scan sees the tree, and the hook it allows', () => {
    expect(files.length).toBeGreaterThan(300)
    expect(files).toContain(THE_HOOK)
    expect(found(fs.readFileSync(path.join(FRONTEND, THE_HOOK), 'utf8'))).toContain('imports a switch from wagmi')
  })

  it('no other file switches on its own', () => {
    const offenders = files
      .filter((file) => file !== THE_HOOK && file !== IMPLEMENTS)
      .flatMap((file) => found(fs.readFileSync(path.join(FRONTEND, file), 'utf8')).map((name) => `${file}: ${name}`))
    expect(offenders).toEqual([])
  })

  it.each([
    "import { useSwitchChain } from 'wagmi'",
    "import {\n  useAccount,\n  useSwitchChain as useSwitch,\n} from 'wagmi'",
    "import { switchChain } from '@wagmi/core'",
    "import * as wagmi from 'wagmi'",
    "await provider.request({ method: 'wallet_addEthereumChain', params })",
    'await connector.switchChain({ chainId })',
  ])('catches: %s', (line) => {
    expect(found(line)).not.toEqual([])
  })

  it('the dialog is mounted by the app', () => {
    const app = fs.readFileSync(path.join(FRONTEND, 'src/App.jsx'), 'utf8')
    expect(app).toMatch(/<WalletSwitchConsent \/>/)
  })
})
