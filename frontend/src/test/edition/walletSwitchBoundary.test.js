/**
 * Spec 128 — a wallet can be asked to switch from ONE place, `useDisclosedSwitchChain`, which asks
 * the member first where the wallet would be handed a public host. A new caller of wagmi's own
 * switch, or of the wallet's methods, would skip that silently, so the source is scanned for one.
 * (`WalletContext.switchNetwork` goes through the hook.)
 *
 * It reads text, not a syntax tree. It cannot see: a method name built from a variable
 * (`connector[name]()`), a switch reached through a value passed in from elsewhere under another
 * name, a dynamic import of a computed specifier, or a dependency that switches on its own. Its
 * comment stripper does not parse regular expressions, so a quote or `/*` inside one can mislead it
 * for that line.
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
  [
    'loads wagmi and switches',
    /^(?=[\s\S]*\bimport\(\s*['"`](?:wagmi|@wagmi\/core)(?:\/[^'"`]*)?['"`]\s*\))(?=[\s\S]*\b(?:useSwitchChain|useSwitchNetwork|switchChain|switchChainAsync|switchNetwork)\b)/,
  ],
  ['asks the wallet itself', /['"`]wallet_(?:addEthereumChain|switchEthereumChain)['"`]/],
  ['calls a connector switch', /connector\??\.switchChain\b/],
  ['calls a wallet client switch', /walletClient\??\.switchChain\b/],
  ['adds a chain to a wallet', /\.addChain\??\.?\(/],
]

/**
 * Code only: the comments in this tree name these often. Strings are walked over, so that a `/*` or
 * `//` inside one (`accept="image/*"`) does not start a comment and hide the code after it. A
 * `'` or `"` string ends at its line, so an apostrophe in JSX text costs that line and no more.
 */
function withoutComments(text) {
  let out = ''
  let i = 0
  let quote = null
  while (i < text.length) {
    const char = text[i]
    if (quote) {
      if (char === '\\') {
        out += text.slice(i, i + 2)
        i += 2
        continue
      }
      if (char === quote || (char === '\n' && quote !== '`')) quote = null
    } else if (char === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 2
      out += ' '
      continue
    } else if (char === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i)
      i = end === -1 ? text.length : end
      continue
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char
    }
    out += char
    i += 1
  }
  return out
}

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
    "const { useSwitchChain } = await import('wagmi')",
    "const actions = await import('wagmi/actions')\nawait actions.switchChain(config, { chainId })",
    "const core = await import('@wagmi/core')\nawait core.switchChain(config, { chainId })",
    'await walletClient.switchChain({ id })',
    'await client.addChain({ chain })',
    '<input accept="image/*" />\nawait connector.switchChain({ chainId })\n/* after */',
    "const glob = 'src/*'; await connector.switchChain({ chainId }) // */",
    "<p>Don't</p>\nawait connector.switchChain({ chainId })",
  ])('catches: %s', (line) => {
    expect(found(line)).not.toEqual([])
  })

  it.each([
    '// await connector.switchChain({ chainId })',
    '/* await connector.switchChain({ chainId }) */',
    "const url = 'https://x.test' // connector.switchChain",
    "await import('wagmi')",
  ])('passes: %s', (line) => {
    expect(found(line)).toEqual([])
  })

  it('the dialog is mounted by the app', () => {
    const app = fs.readFileSync(path.join(FRONTEND, 'src/App.jsx'), 'utf8')
    expect(app).toMatch(/<WalletSwitchConsent \/>/)
  })
})
