/**
 * Every `import.meta.env` use in shipped source is a static read (backlog B-086).
 *
 * `import.meta.env.VITE_X` is replaced with that one value at build time. Anything else — an index
 * by a variable or a string, the object passed, spread, destructured, aliased or enumerated — makes
 * Vite inline the WHOLE object, publishing every VITE_ variable present at build, read or not.
 *
 * This parses each file (so a comment or a string holding `/*` cannot hide code, and neither can
 * trip it) and accepts exactly one shape: `import.meta.env.<VITE_NAME | DEV | PROD | MODE | SSR |
 * BASE_URL>`, optionally chained.
 *
 * WHAT IT CANNOT SEE: dependencies in node_modules; a `define`, `envPrefix` or plugin in a Vite
 * config that puts env values into the output by another route; `%VITE_X%` in index.html; files
 * copied from public/; and code assembled at runtime (`new Function`). The build-level check
 * (scripts/build/check-env-canary.mjs, CI job Frontend Build) reads the artifact and so covers a
 * whole-object read from any source that reaches the bundle — but not a single named variable
 * published on purpose by one of those routes.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseAst } from 'vite'

const REPO = join(import.meta.dirname, '../../../../')
const ALLOWED = /^(VITE_[A-Z0-9_]+|DEV|PROD|MODE|SSR|BASE_URL)$/
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test', '__tests__'])
const SOURCE = /\.(jsx?|tsx?|mjs|cjs)$/
const LANG = { js: 'jsx', jsx: 'jsx', mjs: 'js', cjs: 'js', ts: 'ts', tsx: 'tsx' }

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : sources(path)
    return SOURCE.test(name) && !/\.test\./.test(name) ? [path] : []
  })
}

/** `<root>/<name>/src` for each directory under root that has one. */
function packageSources(root) {
  return readdirSync(join(REPO, root))
    .map((name) => join(REPO, root, name, 'src'))
    .filter((dir) => existsSync(dir))
}

const isImportMeta = (node) => node?.type === 'MetaProperty' && node.meta.name === 'import'

/** Line numbers of every use that is not a static read. */
function dynamicEnvUses(code, lang = 'jsx') {
  const found = []
  const line = (node) => code.slice(0, node.start).split('\n').length
  const visit = (node, parent, grandparent) => {
    if (isImportMeta(node)) {
      const onMember = parent.type === 'MemberExpression' && parent.object === node
      // `import.meta` itself: only `.something` is fine (a bare or computed use can reach env).
      if (!onMember || parent.computed) found.push(line(node))
      else if (parent.property.name === 'env') {
        const staticRead =
          grandparent?.type === 'MemberExpression' &&
          grandparent.object === parent &&
          !grandparent.computed &&
          ALLOWED.test(grandparent.property.name)
        if (!staticRead) found.push(line(node))
      }
    }
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child.type === 'string') {
          // Parentheses and optional chains wrap a node without changing what is read.
          const wrapper = node.type === 'ChainExpression' || node.type === 'ParenthesizedExpression'
          visit(child, wrapper ? parent : node, wrapper ? grandparent : parent)
        }
      }
    }
  }
  visit(parseAst(code, { lang }), { type: 'Root' })
  return found
}

describe('import.meta.env is only ever read statically (B-086)', () => {
  const roots = [join(REPO, 'frontend/src'), ...packageSources('frontend/miniapps'), ...packageSources('packages')]
  const files = roots.flatMap(sources)

  it('scans the shipped source trees', () => {
    expect(files.length).toBeGreaterThan(500)
    expect(files.some((f) => f.endsWith(join('config', 'contracts.js')))).toBe(true)
    expect(files.some((f) => f.includes(join('miniapps', 'clearpath')))).toBe(true)
  })

  it('finds no computed or whole-object use', () => {
    const offenders = files.flatMap((file) => {
      const code = readFileSync(file, 'utf8')
      if (!code.includes('import')) return []
      const lang = LANG[file.split('.').pop()]
      return dynamicEnvUses(code, lang).map((n) => `${relative(REPO, file)}:${n}`)
    })
    expect(
      offenders,
      'A computed or whole-object import.meta.env use publishes every VITE_ variable in the build ' +
        'environment. Read each one statically: import.meta.env.VITE_NAME.'
    ).toEqual([])
  })

  it.each([
    ['computed key', 'const v = import.meta.env[key]'],
    ['optional computed key', 'const v = import.meta.env?.[key]'],
    ['string key', "const v = import.meta.env['VITE_X']"],
    ['alias', 'const env = import.meta.env; env[key]'],
    ['passed whole', 'read(import.meta.env)'],
    ['spread', 'const all = { ...import.meta.env }'],
    ['destructure', 'const { VITE_X, ...rest } = import.meta.env'],
    ['enumeration', 'Object.keys(import.meta.env)'],
    ['method on the object', 'import.meta.env.hasOwnProperty(key)'],
    ['import.meta aliased', 'const meta = import.meta'],
    ['computed on import.meta', "const env = import.meta['env']"],
    ['parenthesised', 'const v = (import.meta.env)[key]'],
    ['behind a string holding a comment opener', "const s = '/*'; import.meta.env[k] // */"],
  ])('rejects a %s', (_label, code) => {
    expect(dynamicEnvUses(code)).toHaveLength(1)
  })

  it.each([
    'const a = import.meta.env.VITE_X',
    "const b = import.meta.env?.VITE_X || 'd'",
    'const c = Boolean(import.meta.env?.DEV) && import.meta.env.MODE',
    'const d = new URL(name, import.meta.url)',
    "const e = 'import.meta.env[key]' // import.meta.env[key]",
  ])('accepts %s', (code) => {
    expect(dynamicEnvUses(code)).toEqual([])
  })
})
