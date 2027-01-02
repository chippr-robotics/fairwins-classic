// Spec 129 — the console on screen: what a reading with no value looks like, and what the
// confirmation does before anything is sent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { getCurrentChainId } from '../../config/networks'
import NodeAppRoute from '../../components/node/NodeAppRoute'
import ActionDialog from '../../components/node/parts/ActionDialog'
import { assessExposure } from '../../components/node/exposure'
import { NODE_APPS } from '../../components/node/nodeApps'
import { setConsoleReadOnly } from '../../lib/node/consolePrefs'
import { COINBASE, fakeNode, servedByNode } from './fukuiiFixtures'

const CHAIN = getCurrentChainId()
const chainHex = `0x${CHAIN.toString(16)}`

function renderConsole(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/node" element={<NodeAppRoute />} />
        <Route path="/node/:appId" element={<NodeAppRoute />} />
      </Routes>
    </MemoryRouter>,
  )
}

// A tile by its label. The rail can carry the same word ("Workers"), so only tile labels count.
const tile = (label) => screen.getByText(label, { selector: '.admin-stat-tile__label' }).closest('.admin-stat-tile')
const tileValue = (label) => tile(label).querySelector('.admin-stat-tile__value').textContent

beforeEach(() => {
  servedByNode(CHAIN)
  setConsoleReadOnly(false)
})
afterEach(() => {
  vi.unstubAllGlobals()
  setConsoleReadOnly(false)
})

describe('the launcher', () => {
  it('shows what the node says, a tile per app, and what the listener serves', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node')
    expect(await screen.findByRole('heading', { name: 'Node console' })).toBeInTheDocument()
    await waitFor(() => expect(tileValue("Node's own verdict")).toBe('Needs attention'))
    expect(tileValue('The node says')).toBe('Mining')
    expect(tileValue('Peers')).toBe('0')
    expect(screen.getByText('No peer is connected.')).toBeInTheDocument()
    for (const app of NODE_APPS) {
      expect(screen.getByRole('link', { name: new RegExp(`^${app.name}`) })).toHaveAttribute('href', `/node/${app.id}`)
    }
    const served = screen.getByRole('list', { name: 'Namespaces the console uses' })
    expect(within(served).getByText('miner').closest('li')).toHaveTextContent('served')
  })

  it('an unknown app goes to the launcher', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node/explorer')
    expect(await screen.findByRole('heading', { name: 'Node console' })).toBeInTheDocument()
  })
})

describe('a namespace the listener does not serve', () => {
  it('is a sentence in place, never a zero, and leaves the rest on screen', async () => {
    fakeNode({ chainId: chainHex, namespaces: ['eth', 'net', 'web3'] })
    renderConsole('/node/mining')
    await waitFor(() => expect(tileValue('The node says')).toBe('Mining'))
    // `pool` and `miner` are not served: their tiles say so and show no figure.
    expect(tileValue('Sessions open')).toBe('Not served')
    expect(tileValue('Workers')).toBe('Not served')
    expect(tileValue('External miner active')).toBe('Not served')
    expect(tile('Sessions open').title).toMatch(/"pool" methods are not enabled/)
    // `eth` is served, so what it answers is still shown.
    expect(screen.getByText(COINBASE)).toBeInTheDocument()
  })

  it('a view whose namespace is off says so instead of disappearing', async () => {
    fakeNode({ chainId: chainHex, namespaces: ['eth', 'net', 'web3'] })
    renderConsole('/node/mining?view=workers')
    expect(await screen.findByText(/"pool" methods are not enabled/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('No worker has submitted a share.')).not.toBeInTheDocument()
  })

  it('an empty answer IS shown as none: the node said so', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node/mining?view=workers')
    expect(await screen.findByText('No worker has submitted a share.')).toBeInTheDocument()
  })
})

describe('the miner', () => {
  it('offers start and stop together: the node’s one answer cannot tell whose miner it is', async () => {
    // `eth_mining` stays true for a while after the built-in miner stops (an external miner
    // asked for work recently), so hiding Start on it would leave no way to start again.
    fakeNode({ chainId: chainHex })
    renderConsole('/node/mining?view=miner')
    expect(await screen.findByRole('button', { name: 'Start mining' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Stop mining' })).toBeInTheDocument()
    expect(await screen.findByText(/by the built-in miner/)).toBeInTheDocument()
  })
})

describe('the Node app', () => {
  it('shows a failing health check as the node’s answer', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node/node')
    const table = await screen.findByRole('table', { name: "The node's health checks" })
    const row = within(table).getByText('peerCount').closest('tr')
    expect(row).toHaveTextContent('ERROR')
    expect(row).toHaveTextContent('peer count is 0')
  })

  it('lists connections with the node’s own status word, and offers to disconnect each', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node/node?view=peers')
    const table = await screen.findByRole('table', { name: 'Peer connections' })
    const row = within(table).getByText('79.137.67.110:30304').closest('tr')
    expect(row).toHaveTextContent('Connecting')
    expect(row).toHaveTextContent('Dialled out')
    expect(within(row).getByRole('button', { name: 'Disconnect' })).toBeInTheDocument()
    expect(tileValue('Outgoing limit, as configured')).toBe('50')
  })

  it('shows the node’s log text as text', async () => {
    fakeNode({ chainId: chainHex })
    renderConsole('/node/node?view=logs')
    const log = await screen.findByLabelText('Recent log lines, as the node wrote them')
    expect(log.tagName).toBe('PRE')
    expect(log).toHaveTextContent('no peers')
  })
})

describe('the confirmation', () => {
  const open = (actionId, props = {}) => {
    const onClose = vi.fn()
    render(<ActionDialog chainId={CHAIN} actionId={actionId} onClose={onClose} {...props} />)
    return onClose
  }

  it('opens with Cancel focused, says what it does and what it sends', async () => {
    fakeNode({ chainId: chainHex })
    open('miner.stop')
    const dialog = screen.getByRole('dialog', { name: 'Stop mining' })
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(dialog).toHaveTextContent('Disrupt')
    expect(dialog).toHaveTextContent("Stop the node's own miner")
    expect(await within(dialog).findByText('Mining')).toBeInTheDocument()
  })

  it('sends once on confirm and shows what the node answered', async () => {
    const node = fakeNode({ chainId: chainHex, overrides: { miner_stop: true } })
    const onClose = open('miner.stop')
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByText('Mining')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop mining' }))
    expect(await within(dialog).findByText('Done')).toBeInTheDocument()
    expect(node.sent('miner_stop')).toHaveLength(1)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }))
  })

  it('does not send when the state changed while the dialog was open', async () => {
    let mining = true
    const node = fakeNode({ chainId: chainHex, overrides: { eth_mining: () => mining, miner_stop: true } })
    open('miner.stop')
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByText('Mining')
    mining = false // somebody else stopped it
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop mining' }))
    expect(await within(dialog).findByText(/changed while the dialog was open/)).toBeInTheDocument()
    expect(within(dialog).getByText('Not mining')).toBeInTheDocument()
    expect(node.sent('miner_stop')).toHaveLength(0)
    // Confirming again, against the state now shown, sends it.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm again' }))
    expect(await within(dialog).findByText('Done')).toBeInTheDocument()
    expect(node.sent('miner_stop')).toHaveLength(1)
  })

  it('an unknown outcome offers no way to send it again', async () => {
    const node = fakeNode({ chainId: chainHex, overrides: { miner_setEtherbase: new TypeError('Failed to fetch') } })
    open('miner.coinbase')
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New coinbase address'), { target: { value: '0x00000000000000000000000000000000000000bb' } })
    await within(dialog).findByText(COINBASE)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change coinbase' }))
    expect(await within(dialog).findByText('Outcome unknown')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Close'])
    expect(node.sent('miner_setEtherbase')).toHaveLength(1)
  })

  it('a wrong field is marked and nothing is sent', async () => {
    const node = fakeNode({ chainId: chainHex })
    open('miner.coinbase')
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New coinbase address'), { target: { value: '0x12' } })
    await within(dialog).findByText(COINBASE)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change coinbase' }))
    expect(await within(dialog).findByText('Enter a 0x address of 40 hex digits.')).toBeInTheDocument()
    expect(node.sent('miner_setEtherbase')).toHaveLength(0)
  })

  it('an adjustment is applied with Apply', async () => {
    const node = fakeNode({ chainId: chainHex, overrides: { admin_maxPeers: true } })
    open('peer.limit')
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Adjust')
    fireEvent.change(within(dialog).getByLabelText('Outgoing peers, at most'), { target: { value: '40' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    expect(await within(dialog).findByText('Done')).toBeInTheDocument()
    expect(node.sent('admin_maxPeers')[0].params).toEqual([40])
  })

  it('read-only on this device: the confirm control is off and says why', async () => {
    const node = fakeNode({ chainId: chainHex })
    act(() => setConsoleReadOnly(true))
    open('miner.stop')
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Stop mining' })).toBeDisabled()
    expect(dialog).toHaveTextContent('read-only on this device')
    expect(node.sent('miner_stop')).toHaveLength(0)
  })

  it('confirm is off until the state it applies to has been shown', async () => {
    const node = fakeNode({ chainId: chainHex, overrides: { miner_stop: true } })
    open('miner.stop')
    const dialog = screen.getByRole('dialog')
    // Still "Reading…": a click now would be a confirmation of nothing.
    expect(within(dialog).getByRole('button', { name: 'Stop mining' })).toBeDisabled()
    await within(dialog).findByText('Mining')
    expect(within(dialog).getByRole('button', { name: 'Stop mining' })).toBeEnabled()
    expect(node.sent('miner_stop')).toHaveLength(0)
  })

  it('a state that cannot be read is said, and asks twice before anything is sent', async () => {
    const node = fakeNode({
      chainId: chainHex,
      overrides: { eth_mining: { error: { code: -32000, message: 'mining state unavailable' } }, miner_stop: true },
    })
    open('miner.stop')
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findByTestId('node-preview-unread')).toHaveTextContent(/asked to confirm twice/)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop mining' }))
    // The same failure at open and at confirm is not "unchanged": nothing is sent on one click.
    expect(await within(dialog).findByRole('button', { name: 'Send anyway' })).toBeEnabled()
    expect(within(dialog).getByTestId('node-preview-unread')).toHaveTextContent(/Nothing was sent/)
    expect(node.sent('miner_stop')).toHaveLength(0)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send anyway' }))
    expect(await within(dialog).findByText('Done')).toBeInTheDocument()
    expect(node.sent('miner_stop')).toHaveLength(1)
  })

  it('a different set of the same size is a change', async () => {
    const peer = (id) => ({ id, remoteAddress: '203.0.113.9:30303', nodeId: 'ab'.repeat(64), incomingConnection: false, status: 'Handshaked' })
    let peers = [peer('peer-a')]
    const node = fakeNode({ chainId: chainHex, overrides: { net_listPeers: () => peers, net_disconnectPeer: true } })
    open('peer.disconnect', { initialValues: { id: 'peer-a' }, lockedFields: ['id'] })
    const dialog = screen.getByRole('dialog')
    await within(dialog).findByText('1 connection')
    peers = [peer('peer-b')] // still one connection, and not the one this was opened for
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }))
    expect(await within(dialog).findByText(/changed while the dialog was open/)).toBeInTheDocument()
    expect(node.sent('net_disconnectPeer')).toHaveLength(0)
  })

  it('closing the page while the state is read again sends nothing', async () => {
    let asked = 0
    let leave = () => {}
    const node = fakeNode({
      chainId: chainHex,
      overrides: {
        eth_mining: () => {
          asked += 1
          if (asked === 2) leave() // gone while the second read is in flight
          return true
        },
        miner_stop: true,
      },
    })
    const view = render(<ActionDialog chainId={CHAIN} actionId="miner.stop" onClose={vi.fn()} />)
    leave = () => view.unmount()
    await screen.findByText('Mining')
    fireEvent.click(screen.getByRole('button', { name: 'Stop mining' }))
    await waitFor(() => expect(asked).toBe(2))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(node.sent('miner_stop')).toHaveLength(0)
  })

  it('Escape closes without sending', () => {
    const node = fakeNode({ chainId: chainHex })
    const onClose = open('miner.stop')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledWith(null)
    expect(node.sent('miner_stop')).toHaveLength(0)
  })
})

describe('a dialog is the request it was opened with', () => {
  const poll = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
  const pool = (draining) => ({
    enabled: true,
    listeners: [{ addr: '127.0.0.1:8008', tls: false, dialects: ['es1'] }],
    sessions: 0,
    workers: 0,
    sharesPerMin: 0,
    draining,
    currentJob: null,
    soloCoinbases: { used: 0, max: 64 },
    outbox: { state: 'open', oldestSeq: '1', nextSeq: '1', healthy: true, dropped: '0' },
  })

  it('a poll that swaps Drain for Resume does not turn an open Drain into a Resume', async () => {
    let draining = false
    const node = fakeNode({
      chainId: chainHex,
      overrides: { pool_status: () => pool(draining), admin_stratumDrain: true, admin_stratumResume: true },
    })
    renderConsole('/node/mining?view=stratum')
    fireEvent.click(await screen.findByRole('button', { name: 'Drain' }))
    const dialog = await screen.findByRole('dialog', { name: 'Drain' })
    await within(dialog).findByText(/Accepting connections/)

    draining = true // somebody else drained it
    await poll()
    await screen.findByRole('button', { name: 'Resume' }) // the view moved on

    // The dialog did not: it is still the Drain it was opened as.
    expect(screen.getByRole('dialog', { name: 'Drain' })).toBe(dialog)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Drain' }))
    expect(await within(dialog).findByText(/changed while the dialog was open/)).toBeInTheDocument()
    expect(node.sent('admin_stratumResume')).toHaveLength(0)
    expect(node.sent('admin_stratumDrain')).toHaveLength(0)
  })

  it('a row that leaves the table does not take its dialog, or its outcome, with it', async () => {
    let bans = [{ key: 'ip:203.0.113.7', reason: 'test', until: 1800000060000 }]
    const node = fakeNode({ chainId: chainHex, overrides: { pool_bans: () => bans, admin_stratumUnban: true } })
    renderConsole('/node/mining?view=bans')
    fireEvent.click(await screen.findByRole('button', { name: /Lift/ }))
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findByText('1 ban in force')
    fireEvent.click(within(dialog).getByRole('button', { name: /Lift/ }))
    expect(await within(dialog).findByText('Done')).toBeInTheDocument()

    bans = [] // the row is gone
    await poll()
    await waitFor(() => expect(screen.queryByText('ip:203.0.113.7', { selector: 'td *, td' })).toBeNull())
    expect(screen.getByRole('dialog')).toHaveTextContent('Done')
    expect(node.sent('admin_stratumUnban')).toHaveLength(1)
  })
})

describe('who else can reach the listener', () => {
  const served = ['eth', 'net', 'web3', 'miner', 'admin', 'pool']

  it('on this machine there is nothing to warn about', () => {
    expect(assessExposure(served, 'localhost').level).toBe('local')
    expect(assessExposure(served, '127.0.0.1').level).toBe('local')
  })

  it('from another address, operator namespaces are named', () => {
    expect(assessExposure(served, '192.168.1.20')).toEqual({ level: 'reachable', operator: ['miner', 'admin'], host: '192.168.1.20' })
  })

  it('from another address with nothing that changes the node, there is nothing to warn about', () => {
    expect(assessExposure(['eth', 'net', 'web3', 'pool', 'txpool'], '192.168.1.20').level).toBe('local')
  })

  it('an unread list is unknown, and never "safe"', () => {
    expect(assessExposure(null, '192.168.1.20').level).toBe('unknown')
  })
})
