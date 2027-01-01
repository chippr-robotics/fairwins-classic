// Spec 128 (FR-017, T041/T042) — an edition with no gateway and no bundler sends them nothing.
// Every case asserts on the request: `fetch` is a spy, and it must stay unused.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')

let fetchSpy

beforeEach(() => {
  fetchSpy = vi.fn(async () => ({ ok: true, status: 200, json: async () => [] }))
  vi.stubGlobal('fetch', fetchSpy)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreBuild()
})

function buildRpcOnly(manifest, chainId) {
  buildAs(manifest, chainId)
  for (const name of [
    'VITE_RELAYER_URL',
    'VITE_POOL_RELAYER_URL',
    'VITE_TRANSFER_RELAYER_URL',
    'VITE_BUNDLER_URLS_ETC',
    'VITE_BUNDLER_URLS_MORDOR',
  ]) {
    vi.stubEnv(name, '')
  }
}

describe.each([61, 63])('the classic edition on a chain %i build with an RPC endpoint only', (chainId) => {
  it('makes no relayer request, and has no relayer to probe', async () => {
    buildRpcOnly(CLASSIC, chainId)
    const client = await import('../../lib/relay/intentClient')
    const { defaultRelayerProbe } = await import('../../lib/passkey/submission')
    const { makePoolRelayer } = await import('../../lib/pools/relayerClient')
    const { getTransferRelayer } = await import('../../lib/transfer/eip3009Transfer')

    expect(client.makeRelayer(chainId)).toBeNull()
    expect(makePoolRelayer(chainId)).toBeNull()
    expect(getTransferRelayer()).toBeNull()
    await expect(client.probeHealth(chainId)).resolves.toBe(false)
    await expect(defaultRelayerProbe(chainId)()).resolves.toEqual({ healthy: false })
    await expect(client.lookupIntent(chainId, `0x${'aa'.repeat(32)}`)).resolves.toBeNull()
    await expect(client.pollStatus('id')).rejects.toMatchObject({ code: 'relayer_unset' })
    await expect(client.relayIntent({})).rejects.toMatchObject({ code: 'relayer_unset' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('self-submits a relayable action without asking for a relay signature', async () => {
    buildRpcOnly(CLASSIC, chainId)
    const { useIntentAction } = await import('../../lib/relay/useIntentAction')
    const buildIntent = vi.fn()
    const selfSubmit = vi.fn().mockResolvedValue({ hash: '0xself' })
    const { result } = renderHook(() =>
      useIntentAction({ action: 'claimPayout', chainId, buildIntent, selfSubmit }),
    )

    let out
    await act(async () => {
      out = await result.current.run(7)
    })

    expect(out).toMatchObject({ via: 'self-submit', reason: 'relayer-unset', txHash: '0xself' })
    expect(selfSubmit).toHaveBeenCalledWith(7)
    expect(buildIntent).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('offers no passkey rail and calls no bundler or paymaster', async () => {
    buildRpcOnly(CLASSIC, chainId)
    // A paymaster with no bundler is still no rail.
    vi.stubEnv('VITE_SPONSOR_PAYMASTER_ETC', 'https://paymaster.example')
    vi.stubEnv('VITE_SPONSOR_PAYMASTER_MORDOR', 'https://paymaster.example')
    const { NETWORKS } = await import('../../config/networks')
    const { getPasskeySupport } = await import('../../config/passkeySupport')
    const { resolveWriteRail } = await import('../../lib/chains/writeRail')
    const { chooseRoute, defaultBundlerProbe, defaultRelayerProbe } = await import('../../lib/passkey/submission')

    expect(NETWORKS[chainId].passkey).toBeNull()
    expect(getPasskeySupport(chainId)).toMatchObject({ supported: false, bundlerConfigured: false })
    expect(resolveWriteRail({ chainId, signer: null, loginMethod: 'passkey' }).available).toBe(false)
    expect(resolveWriteRail({ chainId, signer: {}, loginMethod: 'passkey' })).toMatchObject({ rail: 'signer', available: true })
    await expect(
      chooseRoute({
        intentCapable: false,
        accountNative: false,
        probeRelayer: defaultRelayerProbe(chainId),
        probeBundler: defaultBundlerProbe(NETWORKS[chainId].passkey?.bundlerUrls ?? []),
      }),
    ).rejects.toThrow()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('a linked Polymarket market on a wager', () => {
  it('is not looked up by a build without Predict', async () => {
    buildRpcOnly(CLASSIC, 63)
    const { usePolymarketMarket } = await import('../../hooks/usePolymarketMarket')
    const { result } = renderHook(() => usePolymarketMarket('0xabc123'))
    await act(async () => {
      await result.current.refresh()
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ market: null, isLoading: false, error: null })
  })

  it('is still looked up by the default tenant', async () => {
    buildRpcOnly(FAIRWINS, 137)
    const { usePolymarketMarket } = await import('../../hooks/usePolymarketMarket')
    renderHook(() => usePolymarketMarket('0xabc123'))
    await act(async () => {})

    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('gamma-api.polymarket.com')
  })
})
