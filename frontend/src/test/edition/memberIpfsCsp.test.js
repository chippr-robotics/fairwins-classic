// Spec 128: the edition policy admits a member-named IPFS service where the app asks it (fetch,
// so connect-src), and needs no wider code, frame or image source for it.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseNginxCsp, parsePolicy } from '../../../../scripts/native/nativeCsp.js'
import { buildEditionPolicy } from '../../../../scripts/edition/editionCsp.js'
import { readManifest } from './editionHarness'

const web = parseNginxCsp(readFileSync(resolve(process.cwd(), 'nginx.conf'), 'utf8'))
const edition = parsePolicy(buildEditionPolicy(web, { features: readManifest('classic').settings.features }))
const sources = (directive) => edition.get(directive).split(' ')

describe('member IPFS services under the edition policy', () => {
  it('connect-src admits any https host and loopback http', () => {
    expect(sources('connect-src')).toEqual(expect.arrayContaining(['https:', 'http://localhost:*', 'http://127.0.0.1:*']))
  })

  it('img-src is not widened: no app code loads an image from a gateway', () => {
    expect(sources('img-src')).not.toContain('https:')
    expect(sources('img-src').filter((s) => s.startsWith('http://'))).toEqual([])
  })
})
