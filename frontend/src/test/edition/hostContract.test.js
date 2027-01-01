import { describe, it, expect, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join } from 'node:path'

// Spec 128, host contract section 3: a host that serves the edition also owns a few GET paths. The
// app must define no route under them, and its service worker must not answer for them from a cache.
import { RESERVED_PATHS, HOST_CONTRACT } from '../../../../scripts/edition/hostContract.js'

const here = dirname(fileURLToPath(import.meta.url))
const src = resolve(here, '../..')
const doc = readFileSync(
  resolve(here, '../../../../specs/128-etc-network-edition/contracts/host-contract.md'),
  'utf8',
)

const sources = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'test' ? [] : sources(path)
    return /\.(jsx?|tsx?)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : []
  })

const app = readFileSync(resolve(src, 'App.jsx'), 'utf8')
const routePaths = [...app.matchAll(/<Route\s[^>]*?\bpath=(?:"([^"]*)"|\{([^}]*)\})/g)]

/** Could a request for `reserved`, or for something under it, match this route pattern? */
function reaches(route, reserved) {
  const segments = route.split('/').filter(Boolean)
  const first = reserved.slice(1)
  if (!segments.length) return false
  // A parameter or splat in the first segment would take a host path as its value.
  return segments[0] === first || segments[0].startsWith(':') || segments[0] === '*'
}

describe('the host’s paths', () => {
  it('the script and the contract document state one list and one version', () => {
    expect(JSON.parse(/"reservedPaths": (\[[^\]]*\])/.exec(doc)[1])).toEqual([...RESERVED_PATHS])
    expect(Number(/\*\*Contract version: (\d+)\.\*\*/.exec(doc)[1])).toBe(HOST_CONTRACT)
  })

  it('every route is declared in App.jsx with a literal path this test can read', () => {
    const routed = sources(src).filter((file) => /<Route[\s>]|useRoutes\(|createBrowserRouter/.test(readFileSync(file, 'utf8')))
    expect(routed).toEqual([resolve(src, 'App.jsx')])
    expect(routePaths.length).toBeGreaterThan(10)
    // A route written so that the scan misses it (an element before its path) must not pass unseen.
    expect(routePaths.length).toBe([...app.matchAll(/\spath=/g)].length)
    for (const [, literal, expression] of routePaths) {
      expect(expression, 'a computed route path cannot be checked').toBeUndefined()
      // A relative path is nested under a parent this text scan does not resolve.
      expect(literal === '*' || literal.startsWith('/'), `relative route "${literal}"`).toBe(true)
    }
  })

  it('no route is at or under a reserved path', () => {
    // The one catch-all redirects unknown paths home; a conforming host never sends it these.
    const routes = routePaths.map(([, literal]) => literal).filter((route) => route !== '*')
    const clashes = RESERVED_PATHS.flatMap((reserved) =>
      routes.filter((route) => reaches(route, reserved)).map((route) => `${route} reaches ${reserved}`),
    )
    expect(clashes).toEqual([])
  })

  it('the check itself fails on a clashing route', () => {
    for (const route of ['/health', '/mcp/tools', '/:slug']) {
      expect(RESERVED_PATHS.some((reserved) => reaches(route, reserved)), route).toBe(true)
    }
    expect(reaches('/healthy', '/health')).toBe(false)
  })
})

/** sw.js run against a stand-in worker scope, so what it does is observed rather than read. */
function loadWorker() {
  const listeners = {}
  const put = vi.fn()
  const caches = {
    open: vi.fn(async () => ({ put, match: async () => undefined, addAll: async () => {} })),
    match: vi.fn(async () => undefined),
    keys: async () => [],
  }
  const fetch = vi.fn(async () => new Response('from the host'))
  const self = { location: { origin: 'http://localhost:8546' }, addEventListener: (type, fn) => (listeners[type] = fn) }
  const code = readFileSync(resolve(src, '../public/sw.js'), 'utf8')
  new Function('self', 'caches', 'fetch', code)(self, caches, fetch)
  const dispatch = (request) => {
    let answer
    listeners.fetch({ request, respondWith: (promise) => (answer = promise) })
    return answer
  }
  return { dispatch, fetch, put }
}

describe('the service worker and the host', () => {
  it('leaves POST / (the host’s JSON-RPC) to the network', () => {
    const { dispatch, fetch } = loadWorker()
    expect(dispatch({ method: 'POST', url: 'http://localhost:8546/', mode: 'cors' })).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each(RESERVED_PATHS.flatMap((path) => [[path, 'cors'], [path, 'navigate']]))(
    'passes GET %s (%s) to the host and stores nothing',
    async (path, mode) => {
      const { dispatch, fetch, put } = loadWorker()
      const response = await dispatch({ method: 'GET', url: `http://localhost:8546${path}`, mode })
      expect(await response.text()).toBe('from the host')
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(put).not.toHaveBeenCalled()
    },
  )
})
