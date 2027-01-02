// Spec 128 (FR-016) — the address book in the Ethereum Classic bundle holds rows for both
// networks and shows one of them. No screen shows a Mordor row, and no write drops or
// relabels one.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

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

const OWNER = '0x1111111111111111111111111111111111111111'
const ETC = '0x2222222222222222222222222222222222222222'
const MORDOR = '0x3333333333333333333333333333333333333333'
const MORDOR_ONLY = '0x4444444444444444444444444444444444444444'
const OTHER = '0x5555555555555555555555555555555555555555'

// The wallet is on Mordor, the worst case for a save.
const wallet = vi.hoisted(() => ({
  current: { address: '0x1111111111111111111111111111111111111111', chainId: 63, signer: null },
}))
vi.mock('../../hooks/useWalletManagement', () => ({ useWallet: () => wallet.current }))

const screened = vi.hoisted(() => ({ asked: [], flagged: new Set() }))
vi.mock('../../hooks/useEstateScreening', async (importOriginal) => ({
  ...(await importOriginal()),
  useEstateScreeningMany: (addresses) => {
    screened.asked = addresses
    const verdict = (a) => (screened.flagged.has(a) ? 'unscreened' : 'screened')
    return { getVerdict: verdict, getVerdictOn: verdict, resultFor: () => null }
  },
}))
vi.mock('../../components/ui/AddressScreenNotice', () => ({ default: () => null }))
vi.mock('../../hooks/useCallsign', () => ({ useCallsign: () => ({ callsign: null, verified: false, isLoading: false }) }))
vi.mock('../../hooks/useEnsResolution', () => ({ useEnsReverseLookup: () => ({ ensName: null, isLoading: false }) }))

import AddressBookPanel from '../../components/account/AddressBookPanel'
import SaveAddressToast from '../../components/ui/SaveAddressToast'
import { useAddressBook } from '../../hooks/useAddressBook'
import { useOpponentName } from '../../hooks/useOpponentName'
import { loadAddressBook, saveAddressBook } from '../../lib/addressBook/addressBookStore'
import { exportAddressBook } from '../../lib/addressBook/addressBookFile'
import { saveVaultReferences } from '../../lib/custody/vaultReferences'

const row = (address, chainId, notes = '') => ({ address, chainId, notes, addedAt: 1 })
const contact = (id, nickname, addresses) => ({ id, nickname, addresses, createdAt: 1, updatedAt: 1 })

function seed(contacts) {
  saveAddressBook(OWNER, { schemaVersion: 1, contacts, updatedAt: 1 })
}
const saved = () =>
  loadAddressBook(OWNER).contacts.map((c) => ({
    nickname: c.nickname,
    addresses: c.addresses.map((a) => [a.address, a.chainId, a.notes]),
  }))

const BOTH = () => contact('c1', 'Alex', [row(MORDOR, 63, 'test key'), row(ETC, 61, 'main')])
const HIDDEN_ONLY = () => contact('c2', 'Tess', [row(MORDOR_ONLY, 63)])

beforeEach(() => {
  localStorage.clear()
  screened.asked = []
  screened.flagged = new Set()
})

async function openEdit(user) {
  await user.click(screen.getByRole('button', { name: 'Show details for Alex' }))
  await user.click(screen.getByRole('button', { name: 'Edit contact Alex' }))
  return screen.getByRole('dialog')
}

describe('what the screen shows', () => {
  it('counts only what it lists, and screens only that', () => {
    seed([BOTH(), HIDDEN_ONLY()])
    screened.flagged = new Set([MORDOR_ONLY])
    render(<AddressBookPanel address={OWNER} />)
    expect(screen.getByText('1 saved address')).toBeInTheDocument()
    expect(screen.queryByText(/review/)).not.toBeInTheDocument()
    expect(screen.queryByText('Tess')).not.toBeInTheDocument()
    expect(screened.asked).toEqual([ETC])
  })

  it('a book holding only other-network rows reads as empty', () => {
    seed([HIDDEN_ONLY()])
    render(<AddressBookPanel address={OWNER} />)
    expect(screen.getByText('No saved contacts yet.')).toBeInTheDocument()
    expect(screen.queryByText(/saved address/)).not.toBeInTheDocument()
  })

  it('a search for a hidden address matches nothing and says so', async () => {
    const user = userEvent.setup()
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    await user.type(screen.getByRole('searchbox'), MORDOR)
    expect(screen.getByText(/No contacts match/)).toBeInTheDocument()
  })

  it('the edit form has no row for the other network', async () => {
    const user = userEvent.setup()
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    const form = await openEdit(user)
    const inputs = within(form).getAllByLabelText('Address *')
    expect(inputs.map((i) => i.value)).toEqual([ETC])
    expect(within(form).getByLabelText('Network *')).toHaveValue('61')
    expect(form.innerHTML).not.toContain(MORDOR)
  })
})

describe('the multisig badge', () => {
  const badgeFor = (chainId, address) => {
    saveVaultReferences(OWNER, [{ chainId, address, role: 'owner', label: '' }])
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    return screen.queryByText('Multisig')
  }

  it('is not earned by a hidden address', () => {
    expect(badgeFor(63, MORDOR)).not.toBeInTheDocument()
  })

  it('is shown for a vault the card lists', () => {
    expect(badgeFor(61, ETC)).toBeInTheDocument()
  })
})

describe('what a write keeps', () => {
  it('saving the edit form leaves the hidden row as it was, in its place', async () => {
    const user = userEvent.setup()
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    const form = await openEdit(user)
    await user.clear(within(form).getByLabelText('Nickname *'))
    await user.type(within(form).getByLabelText('Nickname *'), 'Alexis')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(saved()).toEqual([
      { nickname: 'Alexis', addresses: [[MORDOR, 63, 'test key'], [ETC, 61, 'main']] },
    ])
  })

  it('changing the address and the name together keeps both, and the hidden row', async () => {
    const user = userEvent.setup()
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    const form = await openEdit(user)
    await user.clear(within(form).getByLabelText('Nickname *'))
    await user.type(within(form).getByLabelText('Nickname *'), 'Alexis')
    await user.clear(within(form).getByLabelText('Address *'))
    await user.type(within(form).getByLabelText('Address *'), OTHER)
    await user.clear(within(form).getByLabelText('Notes'))
    await user.type(within(form).getByLabelText('Notes'), 'new')
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(saved()).toEqual([
      { nickname: 'Alexis', addresses: [[MORDOR, 63, 'test key'], [OTHER, 61, 'new']] },
    ])
  })

  it('a save whose list leaves the hidden row out does not remove it', () => {
    // The form hands the hidden rows back; a caller that does not must not cost the member one.
    seed([BOTH()])
    const { result } = renderHook(() => useAddressBook())
    act(() => {
      result.current.saveContact('c1', { nickname: 'Alex', addresses: [row(OTHER, 61, 'new')] })
    })
    expect(saved()).toEqual([{ nickname: 'Alex', addresses: [[MORDOR, 63, 'test key'], [OTHER, 61, 'new']] }])
  })

  it('a row added while the wallet is on Mordor is filed under Ethereum Classic', async () => {
    const user = userEvent.setup()
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    const form = await openEdit(user)
    await user.click(within(form).getByRole('button', { name: '+ Add another address' }))
    await user.type(within(form).getAllByLabelText('Address *')[1], OTHER)
    await user.click(within(form).getByRole('button', { name: 'Save' }))
    expect(saved()[0].addresses).toEqual([
      [MORDOR, 63, 'test key'],
      [ETC, 61, 'main'],
      [OTHER, 61, ''],
    ])
  })

  it('a new contact made while the wallet is on Mordor is listed', async () => {
    const user = userEvent.setup()
    render(<AddressBookPanel address={OWNER} />)
    await user.click(screen.getByRole('button', { name: 'Add contact' }))
    await user.type(screen.getByLabelText('Nickname *'), 'Bo')
    await user.type(screen.getByLabelText('Address *'), OTHER)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByText('1 saved address')).toBeInTheDocument()
    expect(saved()[0].addresses).toEqual([[OTHER, 61, '']])
  })

  it('delete removes the listed rows and keeps the others, unlisted', async () => {
    const user = userEvent.setup()
    seed([contact('c1', 'Alex', [row(MORDOR, 63, 'test key'), row(ETC, 61), row(OTHER, 61)])])
    render(<AddressBookPanel address={OWNER} />)
    await user.click(screen.getByRole('button', { name: 'Show details for Alex' }))
    await user.click(screen.getByRole('button', { name: 'Delete contact Alex' }))
    expect(screen.queryByText('Alex')).not.toBeInTheDocument()
    expect(screen.getByText('No saved contacts yet.')).toBeInTheDocument()
    expect(saved()).toEqual([{ nickname: 'Alex', addresses: [[MORDOR, 63, 'test key']] }])
  })

  it('an import keeps hidden rows and shows no conflict about one', async () => {
    seed([BOTH()])
    render(<AddressBookPanel address={OWNER} />)
    const file = exportAddressBook({
      contacts: [contact('x', 'Renamed', [row(MORDOR, 63, 'theirs'), row(MORDOR_ONLY, 63)])],
    })
    fireEvent.change(screen.getByTestId('ab-import-input'), {
      target: { files: [{ text: async () => file }] },
    })
    await waitFor(() => expect(screen.getByText('Address book imported.')).toBeInTheDocument())
    expect(screen.queryByRole('group', { name: 'Resolve import conflicts' })).not.toBeInTheDocument()
    expect(saved()).toEqual([
      { nickname: 'Alex', addresses: [[MORDOR, 63, 'test key'], [ETC, 61, 'main']] },
      { nickname: 'Renamed', addresses: [[MORDOR_ONLY, 63, '']] },
    ])
  })

  it('the save prompt files the address under this network', async () => {
    const user = userEvent.setup()
    render(<SaveAddressToast address={OTHER} chainId={63} />)
    await user.type(screen.getByLabelText('Contact nickname'), 'Bo')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(saved()[0].addresses).toEqual([[OTHER, 61, '']])
  })
})

describe('what a picker and a name lookup offer', () => {
  it('search returns no other-network row', () => {
    seed([BOTH(), HIDDEN_ONLY()])
    const { result } = renderHook(() => useAddressBook())
    expect(result.current.search('').map((e) => e.address)).toEqual([ETC])
    expect(result.current.search(MORDOR)).toEqual([])
  })

  it('a name saved for Mordor is not used for an address here', () => {
    seed([HIDDEN_ONLY()])
    const { result } = renderHook(() => useOpponentName(MORDOR_ONLY))
    expect(result.current.source).not.toBe('addressBook')
  })
})
