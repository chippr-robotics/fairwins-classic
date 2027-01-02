// Spec 128: what a probe concludes, and that only a wrong answer refuses a save.
import { describe, expect, it, vi } from 'vitest'
import { probeIpfsGateway, probeIpfsUpload, PROBE_CID } from '../../lib/network/ipfsProbe'

const answer = (status, { text = '', json } = {}) =>
  vi.fn(async () => ({ ok: status < 300, status, text: async () => text, json: async () => json }))
const down = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch https://x/secret')))

describe('gateway probe', () => {
  it.each([
    ['the test file', answer(200, { text: 'hello' }), 'ok', false],
    ['a web page', answer(200, { text: '<!doctype html>' }), 'not-ipfs', true],
    // Some gateways serve only content they hold, so a 404 for the test file is not a refusal.
    ['404', answer(404), 'unreachable', false],
    ['429', answer(429), 'unreachable', false],
    ['no network', down, 'unreachable', false],
  ])('%s', async (_label, fetchImpl, code, refused) => {
    const result = await probeIpfsGateway('https://g.example', { fetchImpl })
    expect(result).toMatchObject({ code, refused })
    expect(result.message).not.toContain('secret')
  })

  it('asks for the identity CID', async () => {
    const fetchImpl = answer(200, { text: 'hello' })
    await probeIpfsGateway('https://g.example', { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toBe(`https://g.example/ipfs/${PROBE_CID}`)
  })

  it('gives up at the deadline', async () => {
    const fetchImpl = vi.fn(() => new Promise(() => {}))
    await expect(probeIpfsGateway('https://g.example', { fetchImpl, timeoutMs: 5 })).resolves.toMatchObject({ code: 'unreachable' })
  })
})

describe('upload probe', () => {
  const node = { apiType: 'node', url: 'http://127.0.0.1:5001', authMode: 'bearer', authToken: 'sekret' }
  const pinning = { apiType: 'pinning', url: 'https://pin.example' }

  it('a node is asked for its version, with the key in a header', async () => {
    const fetchImpl = answer(200, { json: { Version: '0.35.0' } })
    await expect(probeIpfsUpload(node, { fetchImpl })).resolves.toMatchObject({ code: 'ok' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('http://127.0.0.1:5001/api/v0/version')
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ Authorization: 'Bearer sekret' })
  })

  it.each([
    [node, answer(200, { json: {} }), 'not-ipfs', true],
    [node, answer(404), 'not-ipfs', true],
    [node, down, 'unreachable', false],
    [node, answer(403), 'denied', false],
    [pinning, answer(404), 'unverified', false],
    [pinning, answer(502), 'unreachable', false],
  ])('%o: %s', async (entry, fetchImpl, code, refused) => {
    await expect(probeIpfsUpload(entry, { fetchImpl })).resolves.toMatchObject({ code, refused })
  })
})

describe('the upload probe never follows a redirect', () => {
  it.each([
    ['a node', { url: 'https://n.example', apiType: 'node' }],
    ['a pinning service', { url: 'https://p.example', apiType: 'pinning' }],
  ])('%s: a redirect is an error, so the credential goes to no other address', async (_name, entry) => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ Version: '1' }) }))
    await probeIpfsUpload(entry, { fetchImpl })
    expect(fetchImpl.mock.calls[0][1].redirect).toBe('error')
  })
})
