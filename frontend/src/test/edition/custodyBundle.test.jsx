// Spec 128 — Protect in the Ethereum Classic bundle, with records for Mordor saved on the device.
// The stores here are the real ones: a record that is hidden must also survive every write.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'

vi.hoisted(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
})
vi.mock('virtual:tenant', async () => {
  const { readManifest, readFeatureCatalog } = await import('./editionHarness')
  return {
    activeTenantManifest: readManifest('classic'),
    featureCatalog: readFeatureCatalog(),
    tenantContractSets: {},
  }
})

const ME = '0x9999999999999999999999999999999999999999'
const OTHER = '0x2222222222222222222222222222222222222222'
const VAULT = '0x1111111111111111111111111111111111111111'
const ONLY_MORDOR = '0x3333333333333333333333333333333333333333'
const HASH = `0x${'aa'.repeat(32)}`

const h = vi.hoisted(() => ({ wallet: null, find: null, load: null, read: null, proposals: [] }))

vi.mock('../../hooks', () => ({ useWallet: () => h.wallet }))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => h.wallet }))
vi.mock('../../hooks/useOpponentName', () => ({
  useOpponentName: (address) => ({ displayName: 'Quiet Otter', source: 'generated', address }),
}))
vi.mock('../../lib/custody/safeVault', async (importOriginal) => ({
  ...(await importOriginal()),
  loadVault: (...args) => h.load(...args),
  findVaultAcrossChains: (...args) => h.find(...args),
}))
vi.mock('../../utils/blockchainService', () => ({ getProvider: () => ({}) }))
vi.mock('../../lib/chains/readContract', async (importOriginal) => ({
  ...(await importOriginal()),
  readContract: (...args) => h.read(...args),
}))
vi.mock('../../lib/chains/eventScan', () => ({ eventScanHandle: () => ({}) }))
vi.mock('../../lib/custody/proposalHub', async (importOriginal) => ({
  ...(await importOriginal()),
  readVerifiedProposals: async () => ({ proposals: h.proposals, complete: true }),
}))
vi.mock('../../lib/custody/vaultProposalReads', () => ({
  readExecutionOutcomes: async () => ({ executed: new Set(), failed: new Set(), complete: true }),
}))

import { useCustodyVaults } from '../../hooks/useCustodyVaults'
import { useVaultProposals } from '../../hooks/useVaultProposals'
import LoadVaultForm from '../../components/custody/LoadVaultForm'
import VaultQueueView from '../../components/custody/VaultQueueView'
import VaultDetailsView from '../../components/custody/VaultDetailsView'
import NetworksSheet from '../../components/custody/createflow/NetworksSheet'
import { creationChainIds } from '../../components/custody/createflow/createFlowModel'
import { VAULT_ACTIONS } from '../../lib/custody/vaultActions'
import { buildCreateVaultCalldata } from '../../lib/custody/safeVault'
import { buildDeploymentPlan } from '../../lib/custody/vaultDeployment'
import { loadVaultReferences, saveVaultReferences } from '../../lib/custody/vaultReferences'
import { loadCreationRecords, saveCreationRecord } from '../../lib/custody/vaultCreationRecords'
import { loadAddressBook } from '../../lib/addressBook/addressBookStore'
import { ensureVaultContact } from '../../lib/custody/vaultAddressBook'
import { applyBundle, buildBundle } from '../../lib/backup/backupBundle'

const ref = (chainId, address, label) => ({ chainId, address, label, role: 'owner', addedAt: 100 })
const REFERENCES = [
  ref(63, VAULT, 'Test copy'),
  ref(61, VAULT, 'Treasury'),
  ref(63, ONLY_MORDOR, 'Mordor only'),
]
const MORDOR = [REFERENCES[0], REFERENCES[2]]
const CREATION = {
  address: VAULT,
  owners: [ME, OTHER],
  threshold: 2,
  saltNonce: '1700000000000',
  presetType: 'complex',
  rules: null,
  createdAt: 5,
}
const NAMES_MORDOR = /mordor|chain 63/i

const mordorReferences = () => loadVaultReferences(ME).filter((r) => r.chainId === 63)
const safe = (address, chainId) => ({ isSafe: true, address, chainId, owners: [ME, OTHER], threshold: 2, version: '1.4.1' })
const signer = () => ({ sendTransaction: vi.fn(async () => ({ hash: '0x1', wait: async () => ({ hash: '0x1', logs: [] }) })) })

async function vaults() {
  const view = renderHook(() => useCustodyVaults())
  await waitFor(() => expect(view.result.current.groups).toHaveLength(1))
  return view.result
}

beforeEach(() => {
  vi.stubEnv('VITE_NETWORK_ID', '61')
  localStorage.clear()
  saveVaultReferences(ME, REFERENCES)
  h.wallet = { address: ME, chainId: 61, provider: {}, signer: signer(), loginMethod: 'injected', switchNetwork: vi.fn(async () => {}) }
  h.load = async (address, chainId) => safe(address, chainId)
  h.find = vi.fn(async (address, ids) => ({ matches: ids.map((id) => safe(address, id)), unreachable: [], searched: ids }))
  h.read = vi.fn(async (_chainId, { functionName, args }) => {
    if (functionName === 'getOwners') return [ME, OTHER]
    if (functionName === 'getThreshold') return 2n
    if (functionName === 'approvedHashes') return args[0] === OTHER ? 1n : 0n
    if (functionName === 'nonce') return 0n
    throw new Error(`not stubbed: ${functionName}`)
  })
  h.proposals = [{ safeTxHash: HASH, to: OTHER, value: '0', data: '0x', nonce: 0, blockNumber: 1, cancelled: false }]
})

describe('records saved for the other network survive every write made here', () => {
  it('loading a vault by address', async () => {
    const result = await vaults()
    await act(async () => {
      await result.current.loadByAddress(`etc:${VAULT}`, 'Renamed', 500)
    })
    expect(mordorReferences()).toEqual(MORDOR)
    expect(loadVaultReferences(ME).find((r) => r.chainId === 61).label).toBe('Renamed')
  })

  it('checking a held vault again, which asks this network only', async () => {
    const result = await vaults()
    await act(async () => {
      expect(await result.current.probeVault(VAULT, 500)).toEqual({ added: [], unreachable: [] })
    })
    expect(h.find.mock.calls[0][1]).toEqual([61])
    expect(loadVaultReferences(ME)).toEqual(REFERENCES)
  })

  it('a refused load writes nothing', async () => {
    const result = await vaults()
    await expect(result.current.loadByAddress(`etcm:${VAULT}`, 'Renamed', 500)).rejects.toThrow(/Mordor/)
    expect(loadVaultReferences(ME)).toEqual(REFERENCES)
  })

  it('"Remove from Protect" removes this network only', async () => {
    const result = await vaults()
    await act(async () => {
      await result.current.forgetVault(VAULT)
    })
    expect(loadVaultReferences(ME)).toEqual(MORDOR)
  })

  it('a removal that names the other network is refused', async () => {
    const result = await vaults()
    await expect(result.current.forget(VAULT, 63)).rejects.toThrow(
      'This vault is for Ethereum Classic Mordor. This app serves only Ethereum Classic.',
    )
    expect(loadVaultReferences(ME)).toEqual(REFERENCES)
  })

  it('naming the vault in the address book', () => {
    ensureVaultContact(ME, { address: VAULT, chainId: 63, label: 'Test copy' })
    ensureVaultContact(ME, { address: VAULT, chainId: 61, label: 'Treasury' })
    const saved = loadAddressBook(ME).contacts.map((c) => [c.nickname, c.addresses.map((a) => a.chainId)])
    expect(saved).toEqual([['Test copy', [63]], ['Treasury', [61]]])
  })

  it.each(['merge', 'replace'])('a backup made here and restored here (%s)', (mode) => {
    saveCreationRecord(ME, CREATION)
    const bundle = buildBundle(ME)
    localStorage.clear()
    applyBundle(ME, bundle, mode)
    expect(loadVaultReferences(ME)).toEqual(REFERENCES)
    expect(loadCreationRecords(ME)).toHaveLength(1)
  })
})

describe('an address marked for a network the app does not know', () => {
  it('is not looked up on this one', async () => {
    const result = await vaults()
    await expect(result.current.loadByAddress(`eth:${VAULT}`)).rejects.toThrow(
      'This vault address starts with “eth:”, a network this app does not know. This app serves only Ethereum Classic.',
    )
    expect(h.find).not.toHaveBeenCalled()
  })
})

describe('no vault write is built for another network', () => {
  const arrangement = { owners: [ME, OTHER], threshold: 2, saltNonce: 1 }

  it('creation offers this network and plans no other', () => {
    expect(creationChainIds()).toEqual([61])
    const refused = /is for Ethereum Classic Mordor\. This app serves only Ethereum Classic\./
    expect(() => buildDeploymentPlan({ ...arrangement, chainIds: [61, 63] })).toThrow(refused)
    expect(() => buildCreateVaultCalldata({ ...arrangement, chainId: 63 })).toThrow(refused)
    expect(buildDeploymentPlan({ ...arrangement, chainIds: [61] }).chainIds).toEqual([61])
  })

  it('the network step names this network and promises no other', () => {
    const { container } = render(
      <NetworksSheet
        availableChainIds={creationChainIds()}
        selected={[61]}
        onToggle={() => {}}
        byChain={{}}
        predictedAddress={VAULT}
        railFor={() => ({ available: true })}
        onDeploy={() => {}}
        onRetry={() => {}}
        onDone={() => {}}
      />,
    )
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(container).toHaveTextContent('This app deploys the vault on Ethereum Classic.')
    expect(container.textContent).not.toMatch(/every network|pick networks/i)
  })

  it('a wallet on the other network cannot propose, approve, execute or cancel', async () => {
    h.wallet.chainId = 63
    const { result } = renderHook(() => useVaultProposals(safe(VAULT, 63)))
    const proposal = { safeTxHash: HASH, status: 'ready', approvers: [ME, OTHER], safeTx: {} }
    // The write rail names both networks and says nothing was signed (config/bundle.js).
    const SAID = /Your wallet is on Ethereum Classic Mordor\. This app serves only Ethereum Classic, so nothing has been signed/
    await expect(result.current.propose({ to: VAULT })).rejects.toThrow(SAID)
    await expect(result.current.approve(HASH)).rejects.toThrow(SAID)
    await expect(result.current.execute(proposal)).rejects.toThrow(SAID)
    await expect(result.current.cancel(HASH)).rejects.toThrow(SAID)
    expect(h.wallet.signer.sendTransaction).not.toHaveBeenCalled()
  })
})

describe('the vault sheet', () => {
  it('reads, counts and names this network only', async () => {
    const result = await vaults()
    const { container } = render(<VaultQueueView group={result.current.groups[0]} />)
    await waitFor(() => expect(screen.getByTestId('vault-queue-summary')).toHaveTextContent(/^1 pending$/))
    expect(screen.getByTestId('vault-queue-summary')).toHaveAttribute('data-partial', 'false')
    expect(screen.getAllByTestId('vault-queue-chain').map((li) => li.dataset.chainId)).toEqual(['61'])
    expect(h.read.mock.calls.every(([chainId]) => chainId === 61)).toBe(true)
    expect(container.textContent).not.toMatch(NAMES_MORDOR)
    // The vault may have a queue on a network this app does not read.
    expect(container.textContent).not.toMatch(/all of them/)
    expect(container).toHaveTextContent('This list is what is queued on Ethereum Classic.')
  })

  it('a wallet left on the other network is switched, and the action then runs here', async () => {
    h.wallet.chainId = 63
    const result = await vaults()
    const { rerender } = render(<VaultQueueView group={result.current.groups[0]} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(h.wallet.switchNetwork).toHaveBeenCalledWith(61))
    expect(h.wallet.signer.sendTransaction).not.toHaveBeenCalled()
    h.wallet = { ...h.wallet, chainId: 61 }
    await waitFor(() => expect(result.current.groups).toHaveLength(1))
    rerender(<VaultQueueView group={{ ...result.current.groups[0], connectedInstance: safe(VAULT, 61) }} />)
    await waitFor(() => expect(h.wallet.signer.sendTransaction).toHaveBeenCalledTimes(1))
    expect(h.wallet.signer.sendTransaction.mock.calls[0][0].to).toBe(VAULT)
  })

  it('states one network, offers no other, and claims no check of others', async () => {
    saveCreationRecord(ME, CREATION)
    const result = await vaults()
    const { container } = render(<VaultDetailsView group={result.current.groups[0]} onClose={() => {}} />)
    await waitFor(() => expect(screen.getAllByTestId('vault-network')).toHaveLength(1))
    expect(screen.queryByTestId('vault-network-missing')).toBeNull()
    expect(screen.queryByTestId('vault-probe')).toBeNull()
    expect(screen.queryByTestId('vault-facts-coverage')).toBeNull()
    fireEvent.click(screen.getByTestId('vault-remove'))
    expect(container).toHaveTextContent('This forgets the vault on Ethereum Classic.')
    expect(container.textContent).not.toMatch(NAMES_MORDOR)
  })

  it('loading says which network is searched', () => {
    const { container } = render(<LoadVaultForm onLoad={async () => ({})} chainId={61} />)
    expect(container).toHaveTextContent('This app looks for it on Ethereum Classic only.')
    expect(container.textContent).not.toMatch(/every custody network/)
    expect(VAULT_ACTIONS.find((a) => a.id === 'load').description).toBe(
      'Add a Safe that already exists on Ethereum Classic, by address.',
    )
  })
})
