import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

// Spec 128 T046 — the edition CSP parity gate. The edition policy is derived from
// frontend/nginx.conf by removal, so what is pinned here is the transform.
import { parseNginxCsp, parsePolicy } from '../../../../scripts/native/nativeCsp.js'
import { RULES, buildEditionPolicy, editionNginxConf } from '../../../../scripts/edition/editionCsp.js'

const here = dirname(fileURLToPath(import.meta.url))
const nginxConf = readFileSync(resolve(here, '../../../nginx.conf'), 'utf8')
const classic = JSON.parse(readFileSync(resolve(here, '../../../../tenants/classic/manifest.json'), 'utf8'))

const web = parseNginxCsp(nginxConf)
const sources = (policy, directive) => (parsePolicy(policy).get(directive) || '').split(' ').filter(Boolean)
const features = classic.settings.features

describe.each([
  ['as the edition ships', { features }],
  ['with every conditional source on', {
    features: [...features, 'collect'],
    challenge: true,
    walletConnect: true,
    gatewayUrls: ['https://ipfs.io', 'https://ipfs.fairwins.app', 'https://cloudflare-ipfs.com'],
  }],
])('edition CSP, %s', (_label, options) => {
  const edition = buildEditionPolicy(web, options)

  it('admits nothing the web policy does not', () => {
    expect([...parsePolicy(edition).keys()]).toEqual([...parsePolicy(web).keys()])
    for (const directive of parsePolicy(edition).keys()) {
      for (const source of sources(edition, directive)) {
        expect(sources(web, directive), `${directive} gained ${source}`).toContain(source)
      }
    }
  })

  it('keeps blob: in script-src and never gives a code, frame or image source https:', () => {
    expect(sources(edition, 'script-src')).toContain('blob:')
    for (const directive of ['default-src', 'script-src', 'frame-src', 'img-src']) {
      expect(sources(edition, directive)).not.toContain('https:')
    }
  })

  it('keeps the member-run node grants', () => {
    expect(sources(edition, 'connect-src')).toEqual(
      expect.arrayContaining(["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*']),
    )
  })
})

describe('edition CSP for classic', () => {
  const edition = buildEditionPolicy(web, { features })

  it('names no service the edition does not use', () => {
    expect(edition).not.toMatch(
      /polymarket|morpho|merkl|coingecko|thegraph|seadn|opensea|openstreetmap|cloudflare|fonts\.g|fairwins|run\.app/,
    )
  })

  it('names nothing beyond self, https: and loopback in connect-src when no service is configured', () => {
    expect(sources(edition, 'connect-src')).toEqual(["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'])
    expect(edition).not.toMatch(/walletconnect|reown|pinata/)
  })

  it('names the WalletConnect hosts and the configured gateway when the build has them', () => {
    const configured = buildEditionPolicy(web, { features, walletConnect: true, gatewayUrls: ['https://gateway.pinata.cloud'] })
    expect(sources(configured, 'connect-src')).toEqual(
      expect.arrayContaining(['wss://relay.walletconnect.com', 'wss://relay.walletconnect.org']),
    )
    expect(sources(configured, 'img-src')).toContain('https://gateway.pinata.cloud')
    expect(sources(configured, 'frame-src')).toContain('https://verify.walletconnect.com')
  })

  it('throws on a web source or directive nobody has classified', () => {
    expect(() => buildEditionPolicy(web.replace("frame-src ", 'frame-src https://new.example '))).toThrow(/unclassified source/)
    expect(() => buildEditionPolicy(web.replace('connect-src ', 'connect-src wss://new.example '))).toThrow(/unclassified source/)
    expect(() => buildEditionPolicy(`${web} worker-src 'self';`)).toThrow(/unclassified directive/)
  })

  it('classifies no source the web policy has dropped', () => {
    for (const [directive, rules] of Object.entries(RULES)) {
      for (const source of Object.keys(rules)) {
        expect(sources(web, directive), `stale rule ${directive} ${source}`).toContain(source)
      }
    }
  })

  it('generates an nginx config that differs from the web one in the policy alone', () => {
    const generated = editionNginxConf(nginxConf, edition)
    expect(parseNginxCsp(generated)).toBe(edition)
    const body = generated.split('\n').slice(2).join('\n')
    expect(body.replace(edition, () => web)).toBe(nginxConf)
  })
})
