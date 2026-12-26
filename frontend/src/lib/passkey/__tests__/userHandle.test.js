import { describe, it, expect, vi, afterEach } from 'vitest'
import { bytesToBase64url, createCredential, passkeyKind, userHandleKind } from '../credentials'
import { makeUserHandle, PASSKEY_KINDS, readUserHandle } from '../userHandle'
import { passkeyMakesKey } from '../../../config/passkeyMakesKey'

const text = (bytes) => String.fromCharCode(...bytes)

describe('the mark in user.id', () => {
  it('is absent by default: 16 random bytes, as every passkey before it', () => {
    const handle = makeUserHandle()
    expect(handle).toHaveLength(16)
    expect(readUserHandle(handle)).toBe(null)
    expect(makeUserHandle()).not.toEqual(handle)
  })

  it.each([PASSKEY_KINDS.FIRST, PASSKEY_KINDS.ADDED])('kind %i: the pinned layout, and it reads back', (kind) => {
    const handle = makeUserHandle(kind)
    expect(handle).toHaveLength(24) // WebAuthn allows 64
    expect([...handle.slice(0, 8)]).toEqual([0x46, 0x57, 0x50, 0x4b, 1, kind, 0, 0])
    expect(handle.slice(8)).not.toEqual(makeUserHandle(kind).slice(8))
    expect(readUserHandle(handle)).toBe(kind)
  })

  it.each([
    ['a newer version', 4, 2],
    ['an unknown kind', 5, 3],
    ['no kind', 5, 0],
    ['a reserved byte in use', 7, 1],
  ])('%s is unsupported, never unmarked', (_what, at, value) => {
    const handle = makeUserHandle(PASSKEY_KINDS.FIRST)
    handle[at] = value
    expect(readUserHandle(handle)).toBe('unsupported')
  })

  it('another length is unsupported too, and nonsense is unmarked', () => {
    expect(readUserHandle(Uint8Array.from([...makeUserHandle(PASSKEY_KINDS.FIRST), 0]))).toBe('unsupported')
    for (const none of [null, undefined, new Uint8Array(0), new Uint8Array(24)]) expect(readUserHandle(none)).toBe(null)
    for (const none of [undefined, null, '', '%%%']) expect(userHandleKind(none)).toBe(null)
  })

  it('refuses to write a kind it could not read', () => {
    expect(() => makeUserHandle(3)).toThrow()
  })
})

describe('createCredential', () => {
  const create = async (kind) => {
    let sent
    const spki = new Uint8Array(91).fill(1)
    spki[26] = 4
    const credentials = {
      create: async ({ publicKey }) => {
        sent = publicKey.user.id
        return { id: 'c1', response: { getPublicKey: () => spki }, getClientExtensionResults: () => ({}) }
      },
    }
    const entry = await createCredential({ kind, deps: { credentials } })
    return { sent, entry }
  }

  it('sends and remembers the mark, and only when asked to', async () => {
    const plain = await create()
    expect(plain.sent).toHaveLength(16)
    const marked = await create(PASSKEY_KINDS.FIRST)
    expect(readUserHandle(marked.sent)).toBe(PASSKEY_KINDS.FIRST)
    expect(marked.entry.userId).toBe(bytesToBase64url(marked.sent))
    const storage = { getItem: () => JSON.stringify([marked.entry]) }
    expect(passkeyKind('c1', storage)).toBe(PASSKEY_KINDS.FIRST)
    expect(passkeyKind('c2', storage)).toBe(null)
  })
})

describe('the switch for new accounts', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    delete window.__fwPasskeyMakesKey__
  })

  it('is off unless the build says exactly true', () => {
    expect(passkeyMakesKey()).toBe(false)
    for (const no of ['', 'false', '0', '1', 'yes']) {
      vi.stubEnv('VITE_PASSKEY_MAKES_KEY_ENABLED', no)
      expect(passkeyMakesKey()).toBe(false)
    }
    vi.stubEnv('VITE_PASSKEY_MAKES_KEY_ENABLED', 'true')
    expect(passkeyMakesKey()).toBe(true)
  })

  it('the test flag does nothing in a production build', () => {
    window.__fwPasskeyMakesKey__ = true
    expect(passkeyMakesKey()).toBe(true)
    vi.stubEnv('DEV', false)
    expect(passkeyMakesKey()).toBe(false)
  })
})

it('no build this repo makes turns the switch on', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  const { cwd } = await import('node:process')
  const root = `${cwd()}/..`
  const files = ['cloudbuild.yaml', 'cloudbuild.staging.yaml', ...readdirSync(`${root}/.github/workflows`).map((f) => `.github/workflows/${f}`)]
  for (const f of files) expect(readFileSync(`${root}/${f}`, 'utf8'), f).not.toContain('VITE_PASSKEY_MAKES_KEY_ENABLED')
  expect(text(makeUserHandle(PASSKEY_KINDS.FIRST).slice(0, 4))).toBe('FWPK')
})

it('three bytes of the magic are not a mark', () => {
  const bytes = makeUserHandle(PASSKEY_KINDS.FIRST)
  bytes[3] ^= 1
  expect(readUserHandle(bytes)).toBe(null)
})
