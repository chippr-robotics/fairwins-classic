// Spec 128: the IPFS settings as a member uses them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import IpfsSettings from '../../components/account/IpfsSettings'
import { loadIpfsSettings, __resetIpfsSettingsForTests } from '../../lib/network/ipfsSettingsStore'

// The test build is the default tenant; the settings are offered to one with deployment accounts.
vi.mock('../../config/tenant', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getActiveTenant: () => ({ ...actual.getActiveTenant(), settings: { ...actual.getActiveTenant().settings, serviceAccounts: 'deployment' } }) }
})

let fetchSpy
beforeEach(() => {
  localStorage.clear()
  __resetIpfsSettingsForTests()
  fetchSpy = vi.fn(async () => ({ ok: true, status: 200, text: async () => 'hello' }))
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => vi.unstubAllGlobals())

const editGateway = () => fireEvent.click(screen.getByRole('button', { name: 'Edit IPFS gateway' }))
const name = (url) => {
  fireEvent.click(screen.getByRole('radio', { name: 'A gateway I name' }))
  fireEvent.change(screen.getByLabelText('Gateway address'), { target: { value: url } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

describe('IPFS settings', () => {
  it('asks nothing of anybody until the member does, and mounts no form', () => {
    render(<IpfsSettings />)
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('Not tested')).toBeInTheDocument()
    expect(screen.getByText('Not set')).toBeInTheDocument()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('saves a gateway that answers', async () => {
    render(<IpfsSettings />)
    editGateway()
    name('http://127.0.0.1:8080')
    await screen.findByText('Saved.')
    expect(loadIpfsSettings().gateway).toEqual({ mode: 'member', url: 'http://127.0.0.1:8080' })
    expect(await screen.findByText('Answering')).toBeInTheDocument()
  })

  it('refuses one that is not IPFS', async () => {
    fetchSpy.mockResolvedValue({ ok: true, status: 200, text: async () => '<html>' })
    render(<IpfsSettings />)
    editGateway()
    name('https://web.example')
    await screen.findByText(/It is not an IPFS gateway/)
    expect(loadIpfsSettings().gateway).toBeNull()
  })

  it('saves one that does not answer, and says so', async () => {
    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'))
    render(<IpfsSettings />)
    editGateway()
    name('https://down.example')
    await screen.findByText('Saved, although it did not answer.')
    expect(loadIpfsSettings().gateway).toEqual({ mode: 'member', url: 'https://down.example' })
    expect(await screen.findByText('Not answering')).toBeInTheDocument()
  })

  it('refuses a remote http address without asking it', async () => {
    render(<IpfsSettings />)
    editGateway()
    name('http://gateway.example')
    expect(await screen.findByRole('alert')).toHaveTextContent('must use https://')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('off is a choice, not a failure, and says the menu needs a reload', async () => {
    render(<IpfsSettings />)
    editGateway()
    fireEvent.click(screen.getByRole('radio', { name: 'Off: read nothing from IPFS' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText('Off')).toBeInTheDocument())
    expect(screen.getByText('Reload the app to update the menu.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('never shows the key or the path of an upload address', async () => {
    fetchSpy.mockResolvedValue({ ok: false, status: 404 })
    render(<IpfsSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit IPFS uploads' }))
    fireEvent.click(screen.getByRole('radio', { name: 'An endpoint I name' }))
    fireEvent.change(screen.getByLabelText('Upload address'), { target: { value: 'https://pin.example/abc123' } })
    fireEvent.change(screen.getByLabelText('Authentication'), { target: { value: 'bearer' } })
    fireEvent.change(screen.getByLabelText('Key'), { target: { value: 'sekret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Saved.')
    expect(screen.getByLabelText('Key')).toHaveAttribute('type', 'password')
    fireEvent.click(screen.getByRole('button', { name: 'Close IPFS uploads' }))
    expect(document.body.textContent).not.toMatch(/sekret|abc123/)
    expect(await screen.findByText('Answers, uploads untested')).toBeInTheDocument()
  })

  it('gives the kubo CORS commands for a node', () => {
    render(<IpfsSettings />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit IPFS uploads' }))
    fireEvent.click(screen.getByRole('radio', { name: 'An endpoint I name' }))
    fireEvent.change(screen.getByLabelText('API type'), { target: { value: 'node' } })
    expect(screen.getByLabelText('Commands to allow this app on your node').textContent).toContain(
      `Access-Control-Allow-Origin '["${window.location.origin}"]'`,
    )
  })
})
