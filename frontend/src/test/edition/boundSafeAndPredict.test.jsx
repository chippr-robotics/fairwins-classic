// Spec 128 (FR-002) — the admin Safe's proposing signer, a Predict order and a vault proposal
// payload, in the Ethereum Classic bundle, given another network. Each refuses by name before a key
// or a wallet is asked. The default tenant is driven beside them: there none of it may refuse.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const SERVES = 'This app serves only Ethereum Classic.'
const USE = 'Use the app for Ethereum Classic Mordor.'
const OWNER = '0x1234567890123456789012345678901234567890'
const OTHER = '0x3333333333333333333333333333333333333333'
const SAFE = '0x1111111111111111111111111111111111111111'
const HUB = '0x2222222222222222222222222222222222222222'
const HASH = `0x${'aa'.repeat(32)}`

vi.mock('wagmi', () => ({ useWalletClient: () => ({ data: undefined }) }))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => 137 }))

/** The build, with its networks loaded: a refusal takes their names from there. */
async function build(tenant, chainId) {
  buildAs(readManifest(tenant), chainId)
  await import('../../config/networks')
}

afterEach(() => {
  cleanup()
  restoreBuild()
})

describe('the signer that proposes as the admin Safe', () => {
  async function proposing(chainId) {
    const { createSafeProposingSigner } = await import('../../lib/admin/safeProposingSigner')
    const io = {
      ownerSigner: { sendTransaction: vi.fn(async () => ({ hash: '0x1', wait: async () => ({}) })) },
      simulate: vi.fn(async () => ({})),
      reserveNonce: vi.fn(async () => 1n),
    }
    const signer = createSafeProposingSigner({
      safeAddress: SAFE,
      chainId,
      hubAddress: HUB,
      safeContracts: { multiSendCallOnly: HUB },
      ...io,
    })
    return { signer, ...io }
  }
  const untouched = ({ ownerSigner, simulate, reserveNonce }) => {
    expect(simulate).not.toHaveBeenCalled()
    expect(reserveNonce).not.toHaveBeenCalled()
    expect(ownerSigner.sendTransaction).not.toHaveBeenCalled()
  }

  it('refuses a call that names Mordor instead of proposing it here', async () => {
    await build('classic', 61)
    const io = await proposing(61)
    await expect(io.signer.sendTransaction({ to: OTHER, chainId: 63 })).rejects.toThrow(
      `This proposal is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    await expect(io.signer.sendTransaction({ to: OTHER, chainId: 'eip155:63' })).rejects.toThrow(
      'This proposal names a network this app cannot read, so nothing has been sent.',
    )
    untouched(io)
  })

  it('refuses a Safe hash for Mordor, or for no network, whatever the owner key would send', async () => {
    await build('classic', 61)
    const mordor = await proposing(63)
    await expect(mordor.signer.sendTransaction({ to: OTHER })).rejects.toThrow(
      `This signature is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    untouched(mordor)
    const unnamed = await proposing(undefined)
    await expect(unnamed.signer.sendTransaction({ to: OTHER })).rejects.toThrow(/does not say which network/)
    untouched(unnamed)
  })

  it('proposes for Ethereum Classic', async () => {
    await build('classic', 61)
    const io = await proposing(61)
    expect((await io.signer.sendTransaction({ to: OTHER, chainId: 61 })).proposed).toBe(true)
    expect(io.ownerSigner.sendTransaction).toHaveBeenCalledTimes(2)
  })

  it('proposes as before in the default tenant', async () => {
    await build('fairwins', 137)
    const io = await proposing(63)
    expect((await io.signer.sendTransaction({ to: OTHER, chainId: 137 })).proposed).toBe(true)
    expect(io.ownerSigner.sendTransaction).toHaveBeenCalledTimes(2)
  })

  // The queue's own button sends through the owner key directly, so the owner's signer refuses.
  it('"Approve and execute" with the wallet on Mordor asks the wallet for nothing', async () => {
    await build('classic', 61)
    const { bundleSigner } = await import('../../lib/network/bundleSigner')
    const { default: AdminSafeQueue } = await import('../../components/admin/adminActing/AdminSafeQueue')
    const send = vi.fn()
    const proposal = {
      safe: SAFE, safeTxHash: HASH, nonce: 1n, to: OTHER, value: 0n, data: '0x', operation: 0, proposer: OTHER,
      approvers: [OTHER], approvals: 1, threshold: 2, status: 'pending',
      safeTx: {
        to: OTHER, value: 0n, data: '0x', operation: 0, safeTxGas: 0n, baseGas: 0n, gasPrice: 0n,
        gasToken: `0x${'0'.repeat(40)}`, refundReceiver: `0x${'0'.repeat(40)}`, nonce: 1n,
      },
    }
    const acting = {
      safeAddress: SAFE,
      ownerAddress: OWNER,
      ownerSigner: bundleSigner({ sendTransaction: send }, () => 63),
      chainId: 63,
      safeFacts: { state: 'read', value: { isOwner: true, nonce: 1n, threshold: 2, owners: [OWNER, OTHER] } },
      proposals: { queue: [proposal], loading: false, partial: false, error: null, refresh: vi.fn() },
      refreshSafe: vi.fn(),
    }
    const { container } = render(<AdminSafeQueue acting={acting} />)
    fireEvent.click(screen.getByRole('button', { name: 'Approve and execute' }))
    await waitFor(() =>
      expect(container).toHaveTextContent('Your wallet is on Ethereum Classic Mordor. This app serves only Ethereum Classic'),
    )
    expect(send).not.toHaveBeenCalled()
  })
})

describe('a Predict order, which is signed for Polygon', () => {
  const REFUSED = `Trading on Polymarket is for Polygon. ${SERVES}`
  const order = (chainId) => ({
    account: { address: OWNER },
    domain: { name: 'Exchange', version: '1', chainId },
    types: { Order: [{ name: 'n', type: 'uint256' }] },
    primaryType: 'Order',
    message: { n: 1n },
  })

  it.each([
    ['a browser wallet', { loginMethod: 'injected', walletClient: {} }, 'eoa'],
    ['a passkey session', { loginMethod: 'passkey', credentialId: 'c' }, 'passkey'],
  ])('is refused by name before the tap: %s', async (_, session, kind) => {
    await build('classic', 61)
    const { resolveTradeSigner } = await import('../../lib/predict/tradeSigner')
    expect(resolveTradeSigner({ address: OWNER, ...session })).toEqual({
      canSign: false, kind, address: OWNER, reason: REFUSED,
    })
    await build('fairwins', 137)
    const platform = await import('../../lib/predict/tradeSigner')
    expect(platform.resolveTradeSigner({ address: OWNER, ...session }).canSign).toBe(true)
  })

  /** The real hook up to the SDK, which is replaced by the one call it makes to sign. */
  async function enable(resolveTradeSigner) {
    const { usePredictTrade } = await import('../../hooks/usePredictTrade')
    const { WalletContext } = await import('../../contexts/WalletContext.js')
    const walletClient = { account: { address: OWNER }, signTypedData: vi.fn(async () => '0xsig') }
    const handed = []
    const deps = {
      loadCachedCreds: () => null,
      ensureCreds: async (signer) => {
        handed.push(signer)
        await signer.signTypedData(order(137))
        return {}
      },
      ...(resolveTradeSigner ? { resolveTradeSigner } : {}),
    }
    const wrapper = ({ children }) => (
      <WalletContext.Provider value={{ address: OWNER, loginMethod: 'injected' }}>{children}</WalletContext.Provider>
    )
    const { result } = renderHook(() => usePredictTrade({ deps, walletClient }), { wrapper })
    await act(async () => {
      await result.current.enableTrading()
    })
    return { result, walletClient, handed }
  }

  it('asks the wallet for nothing', async () => {
    await build('classic', 61)
    const { result, walletClient, handed } = await enable()
    expect(result.current.reason).toBe(REFUSED)
    expect(handed).toEqual([])
    expect(walletClient.signTypedData).not.toHaveBeenCalled()
  })

  it('is refused on its own domain even where the session was let through', async () => {
    await build('classic', 61)
    const { result, walletClient } = await enable(() => ({ canSign: true, kind: 'eoa', address: OWNER }))
    expect(result.current.reason).toBe(`This signature is for Polygon. ${SERVES}`)
    expect(walletClient.signTypedData).not.toHaveBeenCalled()
  })

  it('reaches the wallet, through the very client wagmi gave, in the default tenant', async () => {
    await build('fairwins', 137)
    const { walletClient, handed } = await enable()
    expect(handed[0]).toBe(walletClient)
    expect(walletClient.signTypedData).toHaveBeenCalledTimes(1)
  })
})

describe('a vault proposal payload', () => {
  async function payload(chainId) {
    const hub = await import('../../lib/custody/proposalHub')
    const { buildSafeTx } = await import('../../lib/custody/vaultTransaction')
    return () => hub.parsePayloadLink(hub.encodePayloadLink(SAFE, buildSafeTx({ to: OTHER, nonce: 1 }), chainId))
  }

  it('for Mordor, or for no network, is refused and never parsed', async () => {
    await build('classic', 61)
    expect(await payload(63)).toThrow(`This proposal is for Ethereum Classic Mordor. ${SERVES} ${USE}`)
    expect(await payload(undefined)).toThrow('This proposal does not name a network this app can read, so it has not been opened.')
    expect((await payload(61))()).toMatchObject({ chainId: 61, safe: SAFE })
  })

  it('is parsed for any network in the default tenant', async () => {
    await build('fairwins', 137)
    expect((await payload(63))()).toMatchObject({ chainId: 63 })
  })
})
