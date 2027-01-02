// Spec 128 — an API key and an assistant session are signatures whose domain names no network, so
// a single-network bundle does not sign one. The edition never asks for one either: both controls
// live behind the assistant surface, which needs a gateway the edition does not have.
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
})

it('the default tenant signs a grant as before', async () => {
  const { wallet, grant } = await grantSigner('fairwins', 137)
  expect(await grant.sign(MEMBER_API_DOMAIN, MEMBER_API_GRANT_TYPES, GRANT)).toBe('0xsig')
  expect(wallet.signTypedData).toHaveBeenCalledTimes(1)
})
