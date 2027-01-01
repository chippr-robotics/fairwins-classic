// Spec 128 — the assistant offers no Polymarket tool where Predict is not offered, and a path
// default of Polygon reaches only Polymarket reads.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const CLASSIC = readManifest('classic')

afterEach(() => {
  vi.doUnmock('../../lib/assistant/providers/guttertoken')
  vi.doUnmock('../../lib/assistant/guttertokenKeyStore')
  restoreBuild()
})

async function offeredTools(manifest, chainId) {
  buildAs(manifest, chainId)
  const send = vi.fn(async () => ({ content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' }))
  vi.doMock('../../lib/assistant/providers/guttertoken', () => ({ sendGutterTokenTurn: send }))
  vi.doMock('../../lib/assistant/guttertokenKeyStore', () => ({ loadGutterTokenKey: () => 'sk-test' }))
  const { runAssistantTurn } = await import('../../lib/assistant/conversation')
  await runAssistantTurn({ account: '0x1', provider: 'guttertoken', thread: [{ role: 'user', content: 'hi' }] })
  return send.mock.calls[0][0].tools.map((tool) => tool.name)
}

it('classic is not offered get_prediction_markets; the default tenant is', async () => {
  expect(await offeredTools(CLASSIC, 61)).not.toContain('get_prediction_markets')
  expect(await offeredTools(readManifest('fairwins'), 137)).toContain('get_prediction_markets')
})

describe.each([61, 63])('classic on chain %i', (chainId) => {
  it('defaults an omitted chain to its own network, on every tool it is offered', async () => {
    const names = await offeredTools(CLASSIC, chainId)
    const { TOOL_DEFS } = await import('@fairwins/assistant-contract')
    const { executeTool } = await import('../../lib/assistant/tools/executor')
    const withChain = TOOL_DEFS.filter(
      (def) => names.includes(def.name) && def.exec.kind === 'public' && def.exec.path.includes('{chainId}'),
    )
    for (const def of withChain) {
      const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
      await executeTool({ def, input: { asset: 'native' }, relayerBase: 'https://gateway.example', fetchImpl })
      expect(fetchImpl.mock.calls[0][0], def.name).toContain(`/${chainId}/`)
    }
  })

  it('defaults the news read to the build network (news is offered only where a gateway is configured)', async () => {
    buildAs(CLASSIC, chainId)
    const { TOOL_DEFS } = await import('@fairwins/assistant-contract')
    const { executeTool } = await import('../../lib/assistant/tools/executor')
    const def = TOOL_DEFS.find((tool) => tool.name === 'get_token_news')
    const fetchImpl = vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    await executeTool({ def, input: { asset: 'native' }, relayerBase: 'https://gateway.example', fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain(`/v1/news/${chainId}/native`)
  })
})
