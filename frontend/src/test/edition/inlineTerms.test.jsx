// Spec 128 (owner decision 2027-01-01) — an edition with no upload endpoint puts a wager's sealed
// terms in the on-chain reference. Asserted on the calldata a wallet would be handed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { Interface, id as keccakOfText } from 'ethers'
import { x25519 } from '@noble/curves/ed25519.js'
import { randomBytes } from '@noble/ciphers/utils.js'
import { buildAs, readManifest, restoreBuild, SERVICE_ENV, stubServices } from './editionHarness'

const CLASSIC = readManifest('classic')
const FAIRWINS = readManifest('fairwins')
const REGISTRY = '0x2222222222222222222222222222222222222222'
const TOKEN = '0x1111111111111111111111111111111111111111'
const ACCOUNT = '0x3333333333333333333333333333333333333333'
const OPPONENT = '0x4444444444444444444444444444444444444444'
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'

const h = vi.hoisted(() => ({
  chainId: 63, sent: [], proposed: [], relayed: [], submit: null, vault: false, estimateFails: false, createOpenChallenge: null,
}))
const signer = {
  getAddress: async () => ACCOUNT,
  provider: { getNetwork: async () => ({ chainId: BigInt(h.chainId) }) },
  estimateGas: async () => { if (h.estimateFails) throw new Error('rpc lag'); return 900_000n },
  sendTransaction: async (tx) => {
    h.sent.push(tx)
    return { hash: '0xsent', wait: async () => ({ status: 1, hash: '0xsent', logs: [] }) }
  },
}
vi.mock('../../hooks/useWeb3', () => ({
  useWeb3: () => ({
    signer, provider: signer.provider, chainId: h.chainId, address: ACCOUNT, account: ACCOUNT, sendCalls: vi.fn(), loginMethod: 'injected',
  }),
}))
vi.mock('../../hooks/useActiveAccount', () => ({
  useActiveAccount: () => ({
    identity: h.vault ? { mode: 'vault', address: ACCOUNT } : { mode: 'personal' },
    isVault: h.vault, canActAsVault: h.vault, isLegacy: false, isHardware: false,
    submit: async (call) => { h.proposed.push(call); return { safeTxHash: '0xsafe' } },
    operateAsPersonal: () => {},
  }),
}))
// The gasless rail as it behaves with no relayer (self-submit), keeping what it was asked to relay.
vi.mock('../../lib/relay/useGaslessWrite', () => ({
  useGaslessWrite: (_action, options) => ({ run: async (ctx) => { h.relayed.push(options.params(ctx)); return h.submit(options, ctx) } }),
}))
vi.mock('../../utils/feeOverrides', () => ({ getFeeOverrides: async () => ({}) }))
vi.mock('../../lib/chains/readContract', async (importOriginal) => ({
  ...(await importOriginal()),
  readContract: async (_chainId, { functionName }) => {
    if (functionName === 'decimals') return 6
    if (functionName === 'symbol') return 'USDC'
    if (functionName === 'balanceOf' || functionName === 'allowance') return 10n ** 30n
    if (functionName === 'getMembership') return { tier: 0n, activeCount: 0n }
    if (functionName === 'getUserWagerCount') return 0n
    return undefined
  },
}))

function build(manifest, chainId, services = {}) {
  buildAs(manifest, chainId)
  stubServices(services)
  h.chainId = chainId
}
vi.mock('../../config/contracts', async (importOriginal) => {
  const actual = await importOriginal()
  const resolve = (name) => (name === 'wagerRegistry' ? '0x2222222222222222222222222222222222222222' : '0x1111111111111111111111111111111111111111')
  return { ...actual, getContractAddress: resolve, getContractAddressForChain: resolve }
})

let fetchSpy
beforeEach(() => {
  Object.assign(h, { sent: [], proposed: [], relayed: [], vault: false, estimateFails: false })
  h.submit = (options, ctx) => options.selfSubmit(ctx)
  localStorage.clear()
  fetchSpy = vi.fn(async () => ({
    ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => ({ IpfsHash: CID }), text: async () => '',
  }))
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreBuild()
})

async function decoded(call, name) {
  const { WAGER_REGISTRY_ABI } = await import('../../abis/WagerRegistry')
  return new Interface(WAGER_REGISTRY_ABI).decodeFunctionData(name, call.data)
}

async function createOpen(form = {}) {
  const { useOpenChallengeCreate } = await import('../../hooks/useOpenChallengeCreate')
  const { result } = renderHook(() => useOpenChallengeCreate())
  const steps = []
  let out
  let error
  await act(async () => {
    out = await result.current.createOpenChallenge(
      { stake: '10', acceptDeadline: 1000, resolveDeadline: 2000, description: 'Café or tea? 🎲', onProgress: (s) => steps.push(s.message), ...form },
      (s) => steps.push(s.message),
    ).catch((e) => { error = e })
  })
  return { out, error, steps }
}

async function sealedFor(description, count = 2) {
  const { encryptEnvelope } = await import('../../utils/crypto/envelopeEncryption')
  const keys = [ACCOUNT, OPPONENT].slice(0, count).map((address) => ({ address, privateKey: randomBytes(32) }))
  const envelope = encryptEnvelope({ description }, keys.map((k) => ({ address: k.address, publicKey: x25519.getPublicKey(k.privateKey) })), 2)
  return { envelope, keys }
}

async function createFriend(description, envelope) {
  const { useFriendMarketCreation } = await import('../../hooks/useFriendMarketCreation')
  const { result } = renderHook(() => useFriendMarketCreation())
  const steps = []
  let error
  await act(async () => {
    await result.current.createFriendMarket({
      marketType: 'oneVsOne',
      data: {
        description, opponent: OPPONENT, stakeAmount: '5', collateralToken: TOKEN, resolutionType: 1, acceptanceDeadline: 48,
        isEncrypted: true, encryptedMetadata: envelope, onProgress: (s) => steps.push(s.message),
      },
    }).catch((e) => { error = e })
  })
  return { error, steps }
}
const INLINE = /^encrypted:inline:v1:[\w-]+$/

describe('where new terms are put', () => {
  it.each([
    ['classic, nothing configured', CLASSIC, {}, 'inline'],
    ['classic, IPFS reading off', CLASSIC, { VITE_IPFS_GATEWAY: 'off' }, 'inline'],
    ['classic, an endpoint but reading off', CLASSIC, { ...SERVICE_ENV, VITE_IPFS_GATEWAY: 'off' }, 'inline'],
    ['classic, an upload endpoint', CLASSIC, SERVICE_ENV, 'inline'],
    ['the default tenant', FAIRWINS, {}, 'ipfs'],
    ['the default tenant, IPFS reading off', FAIRWINS, { VITE_IPFS_GATEWAY: 'off' }, null],
  ])('%s: %s', async (_label, manifest, services, expected) => {
    build(manifest, 63, services)
    const { wagerTermsStorage } = await import('../../config/externalServices')
    expect(wagerTermsStorage()).toBe(expected)
  })
})

describe('classic with nothing but an RPC endpoint', () => {
  it.each([{}, { VITE_IPFS_GATEWAY: 'off' }])('creates an open challenge with its terms in the reference %o', async (services) => {
    build(CLASSIC, 63, services)
    const { out, error, steps } = await createOpen()
    expect(error).toBeUndefined()
    const args = await decoded(h.sent.find((tx) => tx.to === REGISTRY), 'createOpenWager')
    const reference = args[args.length - 1]
    expect(reference).toMatch(INLINE)
    expect(args[args.length - 2]).toBe(keccakOfText(reference))

    const { readTermsReference } = await import('../../utils/termsReference')
    const { decryptEnvelopeCode } = await import('../../utils/crypto/envelopeEncryption')
    const { deriveFromCode } = await import('../../utils/claimCode/deriveFromCode')
    const read = readTermsReference(reference)
    expect(decryptEnvelopeCode(read.envelope, deriveFromCode(out.code).symKey)).toEqual({ description: 'Café or tea? 🎲' })
    expect(steps.join(' ')).not.toMatch(/upload|IPFS/i)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  const oracleMeta = (question) => ({
    source: 'polymarket', conditionId: `0x${'c0'.repeat(32)}`, question, outcomes: ['Yes', 'No'], creatorSide: 0, endDate: '2027-02-01T00:00:00Z', slug: null,
  })

  it('creates a market challenge whose composed text is over the typed limit', async () => {
    build(CLASSIC, 63)
    const meta = oracleMeta('é'.repeat(141))
    const { error } = await createOpen({ description: `${meta.question} — creator takes Yes`, oracleMeta: meta })
    expect(error).toBeUndefined()
    const args = await decoded(h.sent.find((tx) => tx.to === REGISTRY), 'createOpenWager')
    expect(args[args.length - 1]).toMatch(INLINE)
  })

  it('refuses a market that does not fit before any wallet request, and does not say to shorten it', async () => {
    build(CLASSIC, 63)
    const { error, steps } = await createOpen({ description: 'x', oracleMeta: oracleMeta('x'.repeat(1000)) })
    expect(error.message).toMatch(/^This market’s details are too long to store on the network in this copy of the app/)
    expect(error.message).not.toMatch(/Shorten/)
    expect(steps).toEqual([])
    expect(h.sent).toEqual([])
  })

  it('creates a 1v1 the same way, and the opponent can read it', async () => {
    build(CLASSIC, 63)
    const { envelope, keys } = await sealedFor('Rain in Leeds on Friday')
    const { error, steps } = await createFriend('Rain in Leeds on Friday', envelope)
    expect(error).toBeUndefined()
    const args = await decoded(h.sent.find((tx) => tx.to === REGISTRY), 'createWagerWithTerms')
    const reference = args[11]
    expect(reference).toMatch(INLINE)
    expect(args[10]).toBe(keccakOfText(reference))
    const { readTermsReference } = await import('../../utils/termsReference')
    const { decryptEnvelope } = await import('../../utils/crypto/envelopeEncryption')
    expect(decryptEnvelope(readTermsReference(reference).envelope, OPPONENT, keys[1].privateKey)).toEqual({ description: 'Rain in Leeds on Friday' })
    expect(steps.join(' ')).not.toMatch(/upload|IPFS/i)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('a vault proposal carries the same reference', async () => {
    build(CLASSIC, 63)
    h.vault = true
    const { envelope } = await sealedFor('Rain in Leeds on Friday')
    const { error } = await createFriend('Rain in Leeds on Friday', envelope)
    expect(error).toBeUndefined()
    const { encodeInlineEnvelope } = await import('../../utils/crypto/inlineEnvelope')
    const args = await decoded(h.proposed[0].batch[1], 'createWagerWithTerms')
    expect(args[11]).toBe(encodeInlineEnvelope(envelope))
    expect(args[10]).toBe(keccakOfText(args[11]))
    expect(h.sent).toEqual([])
  })

  it('a relayed create signs the same reference', async () => {
    build(CLASSIC, 63)
    const { envelope } = await sealedFor('Rain in Leeds on Friday')
    h.submit = async () => ({ txHash: '0xrelayed' })
    await createFriend('Rain in Leeds on Friday', envelope)
    const { encodeInlineEnvelope } = await import('../../utils/crypto/inlineEnvelope')
    const reference = encodeInlineEnvelope(envelope)
    expect(h.relayed[0]).toMatchObject({ metadataUri: reference, metadataHash: keccakOfText(reference) })
  })

  it('allows for the longer reference when gas cannot be estimated', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 })
    try {
      build(CLASSIC, 63)
      h.estimateFails = true
      const { envelope } = await sealedFor('a'.repeat(280))
      const { error } = await createFriend('a'.repeat(280), envelope)
      expect(error).toBeUndefined()
      // Measured: 987,732 gas for this length (specs/128-etc-network-edition/contracts/inline-terms.md).
      expect(h.sent.find((tx) => tx.to === REGISTRY).gasLimit).toBeGreaterThan(1_200_000n)
    } finally {
      vi.useRealTimers()
    }
  }, 20000)

  it.each([['a'.repeat(280), true], ['a'.repeat(281), false], ['é'.repeat(140), true], ['é'.repeat(141), false]])(
    'the limit is 280 bytes, checked before any wallet call: %#', async (description, fits) => {
      build(CLASSIC, 63)
      const open = await createOpen({ description })
      const { envelope } = await sealedFor(description)
      const friend = await createFriend(description, envelope)
      if (fits) {
        expect([open.error, friend.error]).toEqual([undefined, undefined])
        expect(h.sent).toHaveLength(2)
      } else {
        for (const { error } of [open, friend]) expect(error.message).toMatch(/Shorten this by \d+ bytes?\..*limited to 280 bytes/)
        expect([...h.sent, ...h.relayed, ...h.proposed]).toEqual([])
      }
    })
})

describe('with the built-in accounts nothing changes, and an endpoint does not move the edition to IPFS', () => {
  it('the default tenant uploads, and never writes inline', async () => {
    build(FAIRWINS, 63, { VITE_PINATA_JWT: 'unit-test' })
    const long = 'a'.repeat(400)
    const open = await createOpen({ description: long })
    const { envelope } = await sealedFor(long)
    const friend = await createFriend(long, envelope)
    expect([open.error, friend.error]).toEqual([undefined, undefined])
    const [first, second] = h.sent
    expect((await decoded(first, 'createOpenWager')).toArray().at(-1)).toBe(`encrypted:ipfs://${CID}`)
    expect((await decoded(second, 'createWagerWithTerms'))[11]).toBe(`encrypted:ipfs://${CID}`)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })

  // The other party must be able to read the terms with nothing but an RPC endpoint.
  it('classic with an endpoint still writes inline, uploads nothing, and keeps the 280-byte limit', async () => {
    build(CLASSIC, 63, SERVICE_ENV)
    const open = await createOpen()
    expect(open.error).toBeUndefined()
    expect((await decoded(h.sent[0], 'createOpenWager')).toArray().at(-1)).toMatch(INLINE)
    const long = await createOpen({ description: 'a'.repeat(400) })
    expect(long.error).toBeDefined()
    expect(h.sent).toHaveLength(1)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('the default tenant with reading off still refuses to write inline', async () => {
    build(FAIRWINS, 63, { VITE_IPFS_GATEWAY: 'off' })
    await createOpen()
    for (const tx of h.sent) expect(tx.data).not.toContain(Buffer.from('encrypted:inline').toString('hex'))
  })
})

describe('under the description field', () => {
  async function note(text) {
    const { default: InlineTermsNote } = await import('../../components/fairwins/InlineTermsNote')
    render(<InlineTermsNote id="n" text={text} />)
    return document.getElementById('n').textContent
  }
  it('counts bytes, and says the terms stay', async () => {
    build(CLASSIC, 63)
    const text = await note('é🎲')
    expect(text).toContain('6 of 280 bytes used')
    expect(text).toMatch(/encrypted, then stored permanently on the network/)
  })
  it('says how much to remove, and why', async () => {
    build(CLASSIC, 63)
    expect(await note('é'.repeat(141))).toContain('Shorten this by 2 bytes. Terms are stored on the network here')
    cleanup()
    expect(await note('a'.repeat(281))).toContain('Shorten this by 1 byte. ')
    expect(screen.getByRole('status')).toBeInTheDocument()
  })
})
