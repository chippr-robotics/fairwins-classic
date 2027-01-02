// Spec 128 (B-113) — passkey recovery names the address this copy of the app is served from.
//
// A node serves the bundle from its own host, so "open the app in your default browser" must name
// that host and not the manifest's `appUrl`. Neither bundle mounts the panel today
// (`passkey-recovery`, passkeyRecoveryGate.test.jsx); this holds for one whose network gains a bundler.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { buildAs, readManifest, restoreBuild } from './editionHarness'

const ACCOUNT = '0x2222222222222222222222222222222222222222'
const SELF = '0x9999999999999999999999999999999999999999'

vi.mock('../../hooks/useWalletManagement', () => ({
  useWallet: () => ({
    address: SELF, isConnected: true, chainId: 61, loginMethod: 'injected', provider: {}, signer: {},
  }),
}))
vi.mock('../../lib/chains/readContract', async (orig) => ({ ...(await orig()), readContract: async () => true }))
vi.mock('../../components/ui/AddressInput', () => ({
  default: ({ id, value, onChange }) => <input id={id} data-testid="address-input" value={value} onChange={onChange} />,
}))
vi.mock('../../components/ui/AddressBookButton', () => ({ default: () => null }))
vi.mock('../../components/ui/QRScanner', () => ({ default: () => null }))

/** Serve the page from `url`. */
function serveFrom(url) {
  const { host, hostname, origin, protocol } = new URL(url)
  vi.stubGlobal('location', { host, hostname, origin, protocol, href: url, pathname: '/', search: '', hash: '' })
}

const unavailable = async () => {
  throw Object.assign(new Error('No authenticator'), { name: 'AuthenticatorUnavailable' })
}

/** Walk the wizard and collect what each of its three warnings says. */
async function warnings(tenantId, url) {
  buildAs(readManifest(tenantId), 61)
  serveFrom(url)
  const { default: Panel } = await import('../../components/account/RecoverAccountPanel')
  render(<Panel deps={{ detectCapability: async () => ({ available: false }), createCredential: unavailable }} />)
  fireEvent.click(screen.getByRole('button', { name: /recover an account/i }))
  const intro = (await screen.findByText(/⚠/)).textContent
  fireEvent.click(screen.getByRole('button', { name: 'Get started' }))
  fireEvent.change(screen.getByTestId('address-input'), { target: { value: ACCOUNT } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify ownership' }))
  await waitFor(() => expect(screen.getByTestId('recover-verified')).toBeInTheDocument())
  const confirm = screen.getByText(/⚠/).textContent
  fireEvent.click(screen.getByRole('button', { name: /authorize new passkey/i }))
  const failure = (await screen.findByRole('alert')).textContent
  return [intro, confirm, failure]
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  restoreBuild()
})

describe('passkey recovery in a bundle a node serves', () => {
  it.each([
    ['http://localhost:8546/', 'localhost:8546'],
    ['https://etc.operator.example/', 'etc.operator.example'],
  ])('served from %s, every warning names that host', async (url, host) => {
    for (const text of await warnings('classic', url)) {
      expect(text).toMatch(new RegExp(`open ${host.replaceAll('.', '\\.')} in your`, 'i'))
      expect(text).not.toContain('classic.fairwins.app')
    }
  })
})

describe('the default tenant', () => {
  it('still names the address in its manifest, whatever serves it', async () => {
    for (const text of await warnings('fairwins', 'http://localhost:5173/')) {
      expect(text).toMatch(/open fairwins\.app in your/i)
    }
  })
})
