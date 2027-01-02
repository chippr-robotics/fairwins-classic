// Spec 129 (FR-018) — the exposure notice as the operator sees it, and the framed-page refusal.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ExposureNotice } from '../../components/node/parts/ConsoleChrome'
import { isFramed } from '../../components/node/exposure'
import NodeAppRoute from '../../components/node/NodeAppRoute'
import { read, unreadable, UNREADABLE_REASON } from '../../lib/node/reading'

const at = (hostname) => vi.stubGlobal('location', { ...window.location, hostname })

afterEach(() => vi.unstubAllGlobals())

describe('the exposure notice', () => {
  it('is silent while the question is still being asked', () => {
    at('node.example')
    const { container } = render(<ExposureNotice modules={undefined} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('off this machine, an unread answer is said: it is not "safe"', () => {
    at('node.example')
    render(<ExposureNotice modules={unreadable(UNREADABLE_REASON.TIMEOUT)} />)
    expect(screen.getByTestId('node-exposure-unknown')).toHaveTextContent(/Could not tell which operator methods/)
  })

  it('on this machine, an unread answer adds nothing', () => {
    at('127.0.0.1')
    const { container } = render(<ExposureNotice modules={unreadable(UNREADABLE_REASON.TIMEOUT)} />)
    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    [['eth', 'miner'], '"miner"'],
    [['eth', 'mcp'], '"mcp"'],
    [['eth', 'testing'], '"testing"'],
  ])('off this machine, a listener serving %j is named', (served, named) => {
    at('node.example')
    render(<ExposureNotice modules={read(served)} />)
    expect(screen.getByRole('alert')).toHaveTextContent(named)
  })

  it('off this machine, a listener serving only public namespaces is silent', () => {
    at('node.example')
    const { container } = render(<ExposureNotice modules={read(['eth', 'net', 'web3', 'pool', 'txpool'])} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('inside another page', () => {
  const self = {}

  it('a page that is its own top is not framed', () => {
    expect(isFramed({ top: self, self })).toBe(false)
  })

  it('a page with another top is framed', () => {
    expect(isFramed({ top: {}, self })).toBe(true)
  })

  it('a top that cannot be read is another origin’s: framed', () => {
    const win = { self }
    Object.defineProperty(win, 'top', { get: () => { throw new Error('cross-origin') } })
    expect(isFramed(win)).toBe(true)
  })

  it('the console renders no app there, and asks the node nothing', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('top', {})
    render(
      <MemoryRouter initialEntries={['/node/mining?view=miner']}>
        <Routes>
          <Route path="/node/:appId" element={<NodeAppRoute />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('node-console-framed')).toHaveTextContent(/does not open inside another page/)
    expect(screen.queryByRole('button')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
