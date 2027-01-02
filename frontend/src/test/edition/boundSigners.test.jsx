// Spec 128 — in the Ethereum Classic bundle nothing that signs can produce a signature for another
// network. Each case drives the real signer and looks at what reached the key, the device or the
// wallet. The wallet cases go through the real `WalletProvider`, so they fail if the bound is not
// wired in; `bundleRefusals.test.jsx` covers the wrapper on its own.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, renderHook, waitFor } from '@testing-library/react'
import { parseTransaction } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const ACCOUNT = '0x1234567890123456789012345678901234567890'
const TO = '0x2222222222222222222222222222222222222222'
const SERVES = 'This app serves only Ethereum Classic.'
const USE = 'Use the app for Ethereum Classic Mordor.'
const ON_MORDOR = `Your wallet is on Ethereum Classic Mordor. ${SERVES.slice(0, -1)}, so nothing has been signed. Switch your wallet to Ethereum Classic.`
const UNNAMED = /does not say which network it is for/
const UNREADABLE = 'This transaction names a network this app cannot read, so nothing has been sent.'
const TYPES = { Ping: [{ name: 'n', type: 'uint256' }] }
const domain = (chainId) => ({ name: 'T', version: '1', chainId, verifyingContract: TO })

const h = vi.hoisted(() => ({ appChainId: 61, liveChainId: 61, hasClient: true, connector: null, request: null }))

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: ACCOUNT, isConnected: true, connector: h.connector, status: 'connected' }),
  useConnect: () => ({ connect: vi.fn(), connectAsync: vi.fn(), connectors: [] }),
  useDisconnect: () => ({ disconnect: vi.fn(), disconnectAsync: vi.fn() }),
  useSwitchChain: () => ({ switchChain: vi.fn(), switchChainAsync: vi.fn(), reset: vi.fn() }),
  // wagmi gives a client no chain when the wallet is on one the app does not configure.
  useWalletClient: () => ({
    data: h.hasClient
      ? {
          account: { address: ACCOUNT },
          chain: h.appChainId === 61 ? { id: 61, name: 'Ethereum Classic' } : undefined,
          transport: { request: h.request },
        }
      : undefined,
  }),
}))
vi.mock('../../hooks/useWalletChainId', () => ({ useWalletChainId: () => h.appChainId }))
vi.mock('../../utils/blockchainService', () => ({ hasRoleOnChain: vi.fn(async () => false) }))
vi.mock('../../components/wallet/ConnectModal', () => ({ default: () => null }))
vi.mock('../../lib/passkey/sendBatch', () => ({ sendPasskeyBatch: vi.fn() }))

/** The build, with its networks loaded: a refusal takes their names from there, as the app's does. */
async function build(tenant, chainId) {
  buildAs(readManifest(tenant), chainId)
  await import('../../config/networks')
}

const realEthereum = window.ethereum
afterEach(() => {
  cleanup()
  window.ethereum = realEthereum
  restoreBuild()
})

/** The live wallet context of a classic-61 build, over a wallet that records what it is asked. */
async function wallet({ app = 61, live = app, hasClient = true, connector = { id: 'injected' } } = {}) {
  Object.assign(h, { appChainId: app, liveChainId: live, hasClient, connector })
  h.request = vi.fn(async ({ method }) => {
    if (method === 'eth_requestAccounts') return [ACCOUNT]
    if (method === 'eth_chainId') return `0x${h.liveChainId.toString(16)}`
    if (method === 'eth_estimateGas') return '0x5208'
    return `0x${'ab'.repeat(32)}`
  })
  if (!hasClient) window.ethereum = { request: h.request, on: vi.fn(), removeListener: vi.fn() }
  await build('classic', 61)
  const { WalletProvider } = await import('../../contexts/WalletContext.jsx')
  const { useWallet } = await import('../../hooks/useWalletManagement')
  const sink = {}
  const Probe = () => {
    sink.wallet = useWallet()
    return null
  }
  render(
    <WalletProvider>
      <Probe />
    </WalletProvider>,
  )
  if (connector.id === 'fairwinsPasskey') {
    await waitFor(() => expect(sink.wallet?.sendCalls).toBeTruthy())
    // The context imports these lazily; left in flight they land in the next test's modules.
    await Promise.all([import('../../lib/passkey/prfKeys'), import('../../lib/passkey/credentials')])
  } else {
    await waitFor(() => expect(sink.wallet?.signer).toBeTruthy())
  }
  return sink
}

const asked = (method) => h.request.mock.calls.map(([call]) => call).filter((call) => call.method === method)
const signedAnything = () => [...asked('eth_sendTransaction'), ...asked('eth_signTypedData_v4')]

describe('the signer WalletProvider hands out', () => {
  it('refuses a transaction and typed data for Mordor by name, before the wallet is asked', async () => {
    const sink = await wallet()
    const said = `This signature is for Ethereum Classic Mordor. ${SERVES} ${USE}`
    await expect(sink.wallet.signer.sendTransaction({ to: TO, value: 1n, chainId: 63 })).rejects.toThrow(said)
    await expect(sink.wallet.signer.signTypedData(domain(63), TYPES, { n: 1n })).rejects.toThrow(said)
    await expect(sink.wallet.sendTransaction({ to: TO, value: 1n, chainId: 63 })).rejects.toThrow(said)
    expect(signedAnything()).toEqual([])
  })

  it('sends nothing for a chain id it cannot read', async () => {
    const sink = await wallet()
    const said = 'This signature names a network this app cannot read, so nothing has been sent.'
    await expect(sink.wallet.signer.sendTransaction({ to: TO, value: 1n, chainId: 'eip155:63' })).rejects.toThrow(said)
    expect(signedAnything()).toEqual([])
  })

  it('passes both for Ethereum Classic', async () => {
    const sink = await wallet()
    await sink.wallet.signer.sendTransaction({ to: TO, value: 1n, chainId: 61 })
    await sink.wallet.signer.signTypedData(domain(61), TYPES, { n: 1n })
    expect(asked('eth_sendTransaction')).toHaveLength(1)
    expect(Number(JSON.parse(asked('eth_signTypedData_v4')[0].params[1]).domain.chainId)).toBe(61)
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['a decimal string', '61'],
    ['a hex string', '0x3d'],
    ['not an integer', 61.5],
  ])('refuses typed data whose chain id is %s: the signature would hold anywhere', async (_, chainId) => {
    const sink = await wallet()
    await expect(sink.wallet.signer.signTypedData(domain(chainId), TYPES, { n: 1n })).rejects.toThrow(UNNAMED)
    expect(signedAnything()).toEqual([])
  })

  it.each([['a bigint', 63n], ['a string', '63'], ['a hex string', '0x3f']])(
    'names Mordor when the chain id is %s',
    async (_, chainId) => {
      const sink = await wallet()
      await expect(sink.wallet.signer.signTypedData(domain(chainId), TYPES, { n: 1n })).rejects.toThrow(USE)
      await expect(sink.wallet.signer.sendTransaction({ to: TO, chainId })).rejects.toThrow(USE)
      expect(signedAnything()).toEqual([])
    },
  )

  it('signs a personal message, which names no network', async () => {
    const sink = await wallet({ app: 63 })
    await sink.wallet.signer.signMessage('hello')
    expect(asked('personal_sign')).toHaveLength(1)
  })

  it('refuses both while the wallet is on Mordor', async () => {
    const sink = await wallet({ app: 63 })
    await expect(sink.wallet.signer.sendTransaction({ to: TO })).rejects.toThrow(ON_MORDOR)
    await expect(sink.wallet.signer.signTypedData(domain(61), TYPES, { n: 1n })).rejects.toThrow(ON_MORDOR)
    expect(signedAnything()).toEqual([])
  })

  it('sends nothing when the wallet has moved and the app has not noticed', async () => {
    const sink = await wallet({ live: 63 })
    await expect(sink.wallet.signer.sendTransaction({ to: TO })).rejects.toThrow(/does not match the target chain/)
    expect(signedAnything()).toEqual([])
  })

  it('asks a wallet that came with no chain where it is, when the app has not caught up', async () => {
    const sink = await wallet({ hasClient: false, live: 63 })
    await expect(sink.wallet.signer.sendTransaction({ to: TO })).rejects.toThrow(ON_MORDOR)
    expect(signedAnything()).toEqual([])
    h.liveChainId = 61
    await sink.wallet.signer.sendTransaction({ to: TO })
    expect(asked('eth_sendTransaction')).toHaveLength(1)
  })
})

describe('sendCalls', () => {
  const CALLS = [{ target: TO, data: '0x01', value: 0n }]

  it.each([
    ['a browser wallet', { id: 'injected' }],
    ['a passkey session', { id: 'fairwinsPasskey' }],
  ])('refuses a batch for Mordor by name, before a rail is chosen: %s', async (_, connector) => {
    const sink = await wallet({ connector })
    const { sendPasskeyBatch } = await import('../../lib/passkey/sendBatch')
    sendPasskeyBatch.mockClear()
    await expect(sink.wallet.sendCalls(CALLS, { chainId: 63 })).rejects.toThrow(
      `This transaction is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    expect(sendPasskeyBatch).not.toHaveBeenCalled()
    expect(signedAnything()).toEqual([])
  })

  it.each([
    ['a browser wallet', { id: 'injected' }],
    ['a passkey session', { id: 'fairwinsPasskey' }],
  ])('refuses a batch for a chain id it cannot read: %s', async (_, connector) => {
    const sink = await wallet({ connector })
    const { sendPasskeyBatch } = await import('../../lib/passkey/sendBatch')
    sendPasskeyBatch.mockClear()
    await expect(sink.wallet.sendCalls(CALLS, { chainId: 'eip155:63' })).rejects.toThrow(UNREADABLE)
    expect(sendPasskeyBatch).not.toHaveBeenCalled()
    expect(signedAnything()).toEqual([])
  })

  it.each([
    ['a browser wallet', { id: 'injected' }],
    ['a passkey session', { id: 'fairwinsPasskey' }],
  ])('refuses while the session is on Mordor: %s', async (_, connector) => {
    const sink = await wallet({ app: 63, connector })
    const { sendPasskeyBatch } = await import('../../lib/passkey/sendBatch')
    sendPasskeyBatch.mockClear()
    await expect(sink.wallet.sendCalls(CALLS)).rejects.toThrow(ON_MORDOR)
    expect(sendPasskeyBatch).not.toHaveBeenCalled()
    expect(signedAnything()).toEqual([])
  })
})

/** A chain client whose node, like geth, fills in a transaction, and says which chain it is for. */
function nodeClient(fillChainId) {
  const sent = []
  const request = vi.fn(async ({ method, params }) => {
    if (method === 'eth_fillTransaction') {
      return {
        raw: '0x',
        tx: { ...params[0], type: '0x0', chainId: fillChainId, gas: '0x5208', gasPrice: '0x1', nonce: '0x5', input: '0x', hash: `0x${'00'.repeat(32)}` },
      }
    }
    if (method === 'eth_chainId') return '0x3d'
    if (method === 'eth_getTransactionCount') return '0x5'
    if (method === 'eth_sendRawTransaction') {
      sent.push(params[0])
      return `0x${'ab'.repeat(32)}`
    }
    throw new Error(`unexpected ${method}`)
  })
  return { chain: { id: 61, name: 'Ethereum Classic' }, request, sent }
}

describe('a key this app holds', () => {
  async function unlocked(client) {
    await build('classic', 61)
    const { localKeySigner } = await import('../../lib/chains/localKeySigner')
    return localKeySigner({ account: privateKeyToAccount(generatePrivateKey()), chainId: 61, client })
  }

  it('refuses typed data for Mordor or for no network, and signs for its own', async () => {
    const signer = await unlocked(nodeClient('0x3d'))
    await expect(signer.signTypedData(domain(63), TYPES, { n: 1n })).rejects.toThrow(USE)
    await expect(signer.signTypedData(domain('61'), TYPES, { n: 1n })).rejects.toThrow(UNNAMED)
    expect(await signer.signTypedData(domain(61), TYPES, { n: 1n })).toMatch(/^0x[0-9a-f]{130}$/)
  })

  it('signs for its own network whatever chain the node fills in', async () => {
    const honest = nodeClient('0x3d')
    await (await unlocked(honest)).sendTransaction({ to: TO, value: 1n })
    expect(parseTransaction(honest.sent[0]).chainId).toBe(61)

    // The node named Mordor, not the member: the refusal points at the connection.
    const lying = nodeClient('0x3f')
    await expect((await unlocked(lying)).sendTransaction({ to: TO, value: 1n })).rejects.toThrow(
      /signing on chain 61, but the network connection prepared this transaction for chain 63, so nothing has been signed/,
    )
    expect(lying.sent).toEqual([])
  })

  it('has no signer for a client on Mordor, whether or not the chain is named', async () => {
    await build('classic', 61)
    const { localKeySigner } = await import('../../lib/chains/localKeySigner')
    const account = privateKeyToAccount(generatePrivateKey())
    const mordor = { ...nodeClient('0x3f'), chain: { id: 63, name: 'Ethereum Classic Mordor' } }
    expect(localKeySigner({ account, client: mordor })).toBeNull()
    expect(localKeySigner({ account, chainId: 63, client: mordor })).toBeNull()
    expect(localKeySigner({ account, client: nodeClient('0x3d') })?.address).toBe(account.address)
  })

  it('is not sent a transaction that names Mordor', async () => {
    const node = nodeClient('0x3d')
    await expect((await unlocked(node)).sendTransaction({ to: TO, value: 1n, chainId: 63 })).rejects.toThrow(
      `This transaction is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    expect(node.sent).toEqual([])
  })

  it.each(['eip155:63', 'mordor', 61.5, NaN, ''])('is not sent a transaction whose chain id is %j', async (chainId) => {
    const node = nodeClient('0x3d')
    await expect((await unlocked(node)).sendTransaction({ to: TO, value: 1n, chainId })).rejects.toThrow(UNREADABLE)
    expect(node.request).not.toHaveBeenCalled()
  })

  it.each([61, 61n, '61', '0x3d', null])('sends for its own network when the chain id is %s', async (chainId) => {
    const node = nodeClient('0x3d')
    await (await unlocked(node)).sendTransaction({ to: TO, value: 1n, chainId })
    expect(parseTransaction(node.sent[0]).chainId).toBe(61)
  })
})

describe('a hardware account', () => {
  async function device(binding) {
    await build('classic', 61)
    const { HardwareSigner } = await import('../../lib/hardware/hardwareSigner')
    const key = privateKeyToAccount(generatePrivateKey())
    const session = { vendor: 'ledger', signTransaction: vi.fn(), signTypedData: vi.fn(async () => '0xsig') }
    return { session, signer: new HardwareSigner(session, { path: "44'/60'/0'/0/0", address: key.address }, binding) }
  }

  it('is not asked for typed data for Mordor or for no network', async () => {
    const { session, signer } = await device({ chainId: 61 })
    await expect(signer.signTypedData(domain(63), TYPES, { n: 1n })).rejects.toThrow(USE)
    await expect(signer.signTypedData(domain(undefined), TYPES, { n: 1n })).rejects.toThrow(UNNAMED)
    expect(session.signTypedData).not.toHaveBeenCalled()
    await signer.signTypedData(domain(61), TYPES, { n: 1n })
    expect(session.signTypedData).toHaveBeenCalledTimes(1)
  })

  it('is not asked for a transaction for Mordor, nor for one with no chain id (replayable)', async () => {
    const { session, signer } = await device({ chainId: 61 })
    const tx = { type: 0, to: TO, value: 1n, nonce: 0, gasLimit: 21000n, gasPrice: 1n }
    const said = (named) => `signing on chain 61, but the transaction was prepared for ${named}, so nothing has been signed.`
    await expect(signer.signTransaction({ ...tx, chainId: 63 })).rejects.toThrow(said('chain 63'))
    await expect(signer.signTransaction(tx)).rejects.toThrow(said('no named chain'))
    expect(session.signTransaction).not.toHaveBeenCalled()
  })

  it('bound to no network, is not asked for either, and is told which network the app serves', async () => {
    const { session, signer } = await device(null)
    const tx = { type: 0, to: TO, value: 1n, nonce: 0, gasLimit: 21000n, gasPrice: 1n }
    await expect(signer.signTransaction({ ...tx, chainId: 63 })).rejects.toThrow(USE)
    await expect(signer.signTransaction(tx)).rejects.toThrow(UNNAMED)
    expect(session.signTransaction).not.toHaveBeenCalled()
  })

  // The node named Mordor, not the member: the refusal points at the connection.
  it('is not asked when the node fills in Mordor, and the refusal names the connection', async () => {
    const { createPublicClient, custom } = await import('viem')
    const node = nodeClient('0x3f')
    const client = createPublicClient({ chain: node.chain, transport: custom(node, { retryCount: 0 }) })
    const { session, signer } = await device({ chainId: 61, client })
    await expect(signer.sendTransaction({ to: TO, value: 1n })).rejects.toThrow(
      /signing on chain 61, but the transaction was prepared for chain 63, so nothing has been signed\. Check the RPC endpoint for chain 61/,
    )
    expect(node.request.mock.calls.map(([call]) => call.method)).toEqual(['eth_fillTransaction'])
    expect(session.signTransaction).not.toHaveBeenCalled()
    expect(node.sent).toEqual([])
  })

  it('is not sent a transaction that names Mordor', async () => {
    const { session, signer } = await device({ chainId: 61 })
    await expect(signer.sendTransaction({ to: TO, chainId: 63 })).rejects.toThrow(
      `This transaction is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    expect(session.signTransaction).not.toHaveBeenCalled()
  })

  it.each(['eip155:63', 'mordor', 61.5, NaN, ''])('is not asked for a transaction whose chain id is %j', async (chainId) => {
    const client = { chain: { id: 61 }, prepareTransactionRequest: vi.fn() }
    const { session, signer } = await device({ chainId: 61, client })
    await expect(signer.sendTransaction({ to: TO, chainId })).rejects.toThrow(UNREADABLE)
    expect(client.prepareTransactionRequest).not.toHaveBeenCalled()
    expect(session.signTransaction).not.toHaveBeenCalled()
  })

  it.each([61, 61n, '61', '0x3d', null])('is asked when the chain id is its own: %s', async (chainId) => {
    const prepared = { type: 'legacy', to: TO, nonce: 0, gas: 21000n, gasPrice: 1n, chainId: 61 }
    const client = { chain: { id: 61 }, prepareTransactionRequest: vi.fn(async () => prepared) }
    const { session, signer } = await device({ chainId: 61, client })
    session.signTransaction.mockRejectedValue(new Error('reached the device'))
    await expect(signer.sendTransaction({ to: TO, chainId })).rejects.toThrow('reached the device')
  })

  // What the operations console does with a device session when the wallet moves.
  it('rebound to Mordor, signs nothing for it and says so', async () => {
    const { session, signer } = await device({ chainId: 61 })
    const rebound = signer.connect({ chainId: 63 })
    await expect(rebound.sendTransaction({ to: TO })).rejects.toThrow(
      `This transaction is for Ethereum Classic Mordor. ${SERVES} ${USE}`,
    )
    await expect(rebound.signTypedData(domain(63), TYPES, { n: 1n })).rejects.toThrow(USE)
    await expect(rebound.signTransaction({ to: TO, chainId: 63, gasPrice: 1n })).rejects.toThrow(USE)
    expect(session.signTypedData).not.toHaveBeenCalled()
    expect(session.signTransaction).not.toHaveBeenCalled()
  })
})

describe('the write rail, asked about Mordor', () => {
  const ask = { chainId: 63, signer: {}, loginMethod: 'injected', chainName: 'chain 63' }
  const rail = async (tenant, args) => {
    await build(tenant, tenant === 'classic' ? 61 : 137)
    return (await import('../../lib/chains/writeRail')).resolveWriteRail(args)
  }

  it('says the wallet is there when it is', async () => {
    const out = await rail('classic', { ...ask, walletChainId: 63 })
    expect(out).toMatchObject({ rail: 'none', available: false, reason: ON_MORDOR })
  })

  it.each([['elsewhere', 61], ['not stated', undefined]])('says what the action is for when the wallet is %s', async (_, walletChainId) => {
    const out = await rail('classic', { ...ask, walletChainId })
    expect(out.reason).toBe(`This action is for Ethereum Classic Mordor. ${SERVES} ${USE}`)
  })

  it('a network no build has keeps its wording in the default tenant', async () => {
    const out = await rail('fairwins', { ...ask, chainId: 999, chainName: 'chain 999', walletChainId: 999 })
    expect(out.reason).toBe('FairWins is not configured for chain 999, so nothing can be sent there.')
  })

  it('reaches the vault queue, which acts where the wallet is', async () => {
    Object.assign(h, { appChainId: 63, hasClient: true, connector: { id: 'injected' }, request: vi.fn() })
    await build('classic', 61)
    vi.doMock('../../hooks', () => ({ useWallet: () => ({ chainId: 63, signer: {}, loginMethod: 'injected', address: ACCOUNT }) }))
    vi.doMock('../../hooks/useWalletManagement', () => ({ useWallet: () => ({ chainId: 63, signer: {}, loginMethod: 'injected', address: ACCOUNT }) }))
    const { useVaultProposals } = await import('../../hooks/useVaultProposals')
    const { result } = renderHook(() => useVaultProposals(null))
    expect(result.current.writeRail.reason).toBe(ON_MORDOR)
    vi.doUnmock('../../hooks')
    vi.doUnmock('../../hooks/useWalletManagement')
  })
})

describe('an open-challenge code', () => {
  it('signs no acceptance for Mordor', async () => {
    await build('classic', 61)
    const { signOpenAccept } = await import('../../utils/claimCode/deriveFromCode')
    const accept = { wagerId: 1n, taker: TO, verifyingContract: TO }
    await expect(signOpenAccept('able acid also apex', { ...accept, chainId: 63n })).rejects.toThrow(USE)
    expect(await signOpenAccept('able acid also apex', { ...accept, chainId: 61n })).toMatch(/^0x/)
  })
})

describe('a recovered account while the wallet is on Mordor', () => {
  const refused = (subject) => `${subject} is for Ethereum Classic Mordor. ${SERVES} ${USE}`
  const secret = generatePrivateKey()
  // The suite-wide setup stands a client in for every chain. Here no chain has one, which is what
  // the app gets for a network the bundle does not carry, and for a real connection failure.
  afterEach(() => vi.doUnmock('../../lib/chains/publicClient'))
  async function legacy(manifest = 'classic') {
    vi.doMock('../../lib/chains/publicClient', () => ({ getPublicClient: () => null }))
    await build(manifest, manifest === 'classic' ? 61 : 137)
    return import('../../lib/recovery/legacyKeys')
  }

  it('is not unlocked, and its key is not decrypted', async () => {
    const { unlockLegacyAccount } = await legacy()
    const subtle = new Proxy({}, { get: () => { throw new Error('the key was touched') } })
    await expect(
      unlockLegacyAccount({ entry: { kind: 'privateKey', iv: '', ct: '', salt: '' }, passphrase: 'x'.repeat(12), chainId: 63, deps: { subtle } }),
    ).rejects.toThrow(refused('This unlock'))
  })

  it('is not swept or quoted', async () => {
    const { sweepAllAssets, quoteAllAssets, sweepNativeToSmartAccount, quoteNativeSweep } = await legacy()
    const args = { kind: 'privateKey', secret, to: TO, chainId: 63 }
    for (const ask of [sweepAllAssets, quoteAllAssets, sweepNativeToSmartAccount, quoteNativeSweep]) {
      await expect(ask(args)).rejects.toThrow(refused('This transfer'))
    }
  })

  it('a network with no connection keeps its own message, in every tenant', async () => {
    for (const tenant of ['classic', 'fairwins']) {
      const { sweepAllAssets } = await legacy(tenant)
      await expect(sweepAllAssets({ kind: 'privateKey', secret, to: TO, chainId: tenant === 'classic' ? 61 : 137 })).rejects.toThrow(
        'No network connection to read balances.',
      )
    }
  })
})

describe('the default tenant', () => {
  it('gets the same signer and account objects back, and refuses no payload', async () => {
    await build('fairwins', 137)
    const { bundleSigner, bundleAccount, signedNetworkRefusal } = await import('../../lib/network/bundleSigner')
    const signer = {}
    const account = {}
    expect(bundleSigner(signer, () => 63)).toBe(signer)
    expect(bundleAccount(account)).toBe(account)
    for (const id of [1, 63, 137n, '137', undefined]) expect(signedNetworkRefusal(id)).toBeNull()
  })
})
