// Spec 128 — an API key and an assistant session are signatures whose domain names no network, so
// a single-network bundle does not sign one. A release bundle never asks for one either: both
// controls live behind the assistant surface, and the build is given no relayer URL.
//
// Covered here, through `resolveGrantSigner`: a browser wallet's signer and a passkey account's. A
// held key and a hardware account are covered in `boundSigners.test.jsx`.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MEMBER_API_GRANT_TYPES, MEMBER_API_DOMAIN } from '@fairwins/intent-types/offchain'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

afterEach(() => restoreBuild())

const GRANT = { account: '0x1111111111111111111111111111111111111111', scopes: 'read', label: 'k', issuedAt: 1n, expiresAt: 2n, nonce: 1n }

async function grantSigner(tenant, chainId) {
  buildAs(readManifest(tenant), chainId)
  const wallet = { signTypedData: vi.fn(async () => '0xsig') }
  const { bundleSigner } = await import('../../lib/network/bundleSigner')
  const { resolveGrantSigner } = await import('../../lib/apiAccess/grantSigner')
  const signer = bundleSigner(wallet, () => chainId)
  return { wallet, grant: resolveGrantSigner({ loginMethod: 'injected', signer, address: GRANT.account }) }
}

const REPLAY_SAFE = `0x${'5a'.repeat(32)}`
const PING = { Ping: [{ name: 'n', type: 'uint256' }] }
const NAMES = { 61: 'Ethereum Classic', 63: 'Ethereum Classic Mordor' }

/** The real passkey signer behind a grant, over an account read and a ceremony that record calls. */
async function passkeyGrant(tenant, chainId) {
  buildAs(readManifest(tenant), chainId)
  const readContract = vi.fn(async () => REPLAY_SAFE)
  const getAssertion = vi.fn(async () => ({
    authenticatorData: new Uint8Array(37),
    clientDataJSON: new TextEncoder().encode('{"type":"webauthn.get","challenge":"AA"}'),
    signature: Uint8Array.from([0x30, 6, 2, 1, 1, 2, 1, 2]), // DER of r = 1, s = 2
  }))
  const { passkeyIntentSigner } = await import('../../lib/passkey/intentSigner')
  const { resolveGrantSigner } = await import('../../lib/apiAccess/grantSigner')
  const grant = resolveGrantSigner({
    loginMethod: 'passkey',
    signer: null,
    address: GRANT.account,
    credentialId: 'cred-1',
    makePasskeySigner: (opts) => passkeyIntentSigner({ ...opts, deps: { publicClient: { readContract }, getAssertion } }),
  })
  return { grant, readContract, getAssertion }
}

function expectCeremony({ readContract, getAssertion }) {
  expect(readContract).toHaveBeenCalledTimes(1)
  expect(getAssertion).toHaveBeenCalledTimes(1)
  expect(getAssertion.mock.calls[0][0]).toMatchObject({
    challenge: new Uint8Array(32).fill(0x5a),
    credentialId: 'cred-1',
  })
}

it('the premise: the grant names no network', () => {
  expect(MEMBER_API_DOMAIN).not.toHaveProperty('chainId')
})

describe.each([61, 63])('classic on chain %i', (chainId) => {
  it('does not offer the assistant or the API access card', async () => {
    buildAs(readManifest('classic'), chainId)
    const { isSurfaceOffered } = await import('../../config/surfaceAvailability')
    expect(isSurfaceOffered('assistant')).toBe(false)
  })

  it('does not sign a grant, and the wallet is not asked', async () => {
    const { wallet, grant } = await grantSigner('classic', chainId)
    await expect(grant.sign(MEMBER_API_DOMAIN, MEMBER_API_GRANT_TYPES, GRANT)).rejects.toThrow(
      /does not say which network it is for.*Nothing has been signed/,
    )
    expect(wallet.signTypedData).not.toHaveBeenCalled()
  })

  it('does not sign a grant with a passkey: the account is not read and no prompt opens', async () => {
    const { grant, readContract, getAssertion } = await passkeyGrant('classic', chainId)
    await expect(grant.sign(MEMBER_API_DOMAIN, MEMBER_API_GRANT_TYPES, GRANT)).rejects.toThrow(
      /does not say which network it is for.*Nothing has been signed/,
    )
    expect(readContract).not.toHaveBeenCalled()
    expect(getAssertion).not.toHaveBeenCalled()
  })

  it('refuses a passkey signature for the other network by name', async () => {
    const other = chainId === 61 ? 63 : 61
    const { grant, readContract, getAssertion } = await passkeyGrant('classic', chainId)
    await expect(grant.sign({ name: 'T', version: '1', chainId: other }, PING, { n: 1n })).rejects.toThrow(
      `This signature is for ${NAMES[other]}. This app serves only ${NAMES[chainId]}.`,
    )
    expect(readContract).not.toHaveBeenCalled()
    expect(getAssertion).not.toHaveBeenCalled()
  })

  it('signs with a passkey for its own network', async () => {
    const passkey = await passkeyGrant('classic', chainId)
    expect(await passkey.grant.sign({ name: 'T', version: '1', chainId }, PING, { n: 1n })).toMatch(/^0x[0-9a-f]+$/)
    expectCeremony(passkey)
  })
})

it('the default tenant signs a grant as before', async () => {
  const { wallet, grant } = await grantSigner('fairwins', 137)
  expect(await grant.sign(MEMBER_API_DOMAIN, MEMBER_API_GRANT_TYPES, GRANT)).toBe('0xsig')
  expect(wallet.signTypedData).toHaveBeenCalledTimes(1)
})

it('the default tenant signs a grant with a passkey as before', async () => {
  const passkey = await passkeyGrant('fairwins', 137)
  // The digest is really computed here, so the grant needs every field its type declares.
  const message = { ...GRANT, keyId: REPLAY_SAFE }
  expect(await passkey.grant.sign(MEMBER_API_DOMAIN, MEMBER_API_GRANT_TYPES, message)).toMatch(/^0x[0-9a-f]+$/)
  expectCeremony(passkey)
})
