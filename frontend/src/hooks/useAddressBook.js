/**
 * useAddressBook (Spec 021) — reactive binding over the pure addressBookStore,
 * scoped to the connected wallet. Loads on mount, persists every mutation, and
 * exposes CRUD + search + import/merge helpers.
 */

import { useState, useCallback, useMemo } from 'react'
import { useWallet } from './useWalletManagement'
import {
  loadAddressBook,
  saveAddressBook,
  createEmptyBook,
  addressKey,
  addContact as addContactPure,
  updateContact as updateContactPure,
  deleteContact as deleteContactPure,
  addAddress as addAddressPure,
  updateAddress as updateAddressPure,
  removeAddress as removeAddressPure,
  findByAddress as findByAddressPure,
  searchEntries as searchEntriesPure,
  listEntries as listEntriesPure,
  mergeBook as mergeBookPure,
  applyConflictResolutions as applyConflictResolutionsPure,
} from '../lib/addressBook/addressBookStore'
import { isOutsideBundle } from '../config/bundle'

export function useAddressBook() {
  const { address } = useWallet()
  const [book, setBook] = useState(() =>
    address ? loadAddressBook(address) : createEmptyBook(),
  )

  // Re-load from storage when the connected wallet changes — per-wallet
  // isolation. This is the React-endorsed "adjust state during render" pattern
  // (https://react.dev/reference/react/useState#storing-information-from-previous-renders),
  // which avoids the cascading-render of a setState-in-effect.
  const [loadedFor, setLoadedFor] = useState(address)
  if (address !== loadedFor) {
    setLoadedFor(address)
    setBook(address ? loadAddressBook(address) : createEmptyBook())
  }

  // Commit a new book: persist (if a wallet is connected) and update state.
  const commit = useCallback(
    (nextBook) => {
      if (address) saveAddressBook(address, nextBook)
      setBook(nextBook)
      return nextBook
    },
    [address],
  )

  const addContact = useCallback(
    (draft) => {
      const { book: next, contact } = addContactPure(book, draft)
      commit(next)
      return contact
    },
    [book, commit],
  )

  const updateContact = useCallback(
    (id, patch) => commit(updateContactPure(book, id, patch)),
    [book, commit],
  )
  // Spec 128 (FR-016): deleting removes what the member can see. A contact that also holds rows
  // for another network keeps those, and is then listed nowhere. One write, from one book.
  const deleteContact = useCallback(
    (id) => {
      const rows = book.contacts.find((c) => c.id === id)?.addresses ?? []
      if (!rows.some((a) => isOutsideBundle(a.chainId))) return commit(deleteContactPure(book, id))
      const shown = rows.filter((a) => !isOutsideBundle(a.chainId))
      return commit(
        shown.reduce((next, a) => removeAddressPure(next, id, addressKey(a.address, a.chainId)), book),
      )
    },
    [book, commit],
  )
  const addAddress = useCallback(
    (id, addr) => commit(addAddressPure(book, id, addr)),
    [book, commit],
  )
  const updateAddress = useCallback(
    (id, key, patch) => commit(updateAddressPure(book, id, key, patch)),
    [book, commit],
  )
  const removeAddress = useCallback(
    (id, key) => commit(removeAddressPure(book, id, key)),
    [book, commit],
  )

  // The edit form's save, as ONE write. Each function above starts from the book of the render it
  // was made in, so calling three of them in one handler kept only the last: a rename was lost,
  // and replacing a contact's only address left it with none (backlog B-098). `draft.addresses`
  // is the whole list the contact should hold.
  // Spec 128: in a single-network bundle the list includes the rows the form does not show, and
  // a row of another network is neither removed nor re-noted here.
  const saveContact = useCallback(
    (id, draft) => {
      const rows = book.contacts.find((c) => c.id === id)?.addresses ?? []
      const key = (a) => addressKey(a.address, a.chainId)
      const saved = new Set(rows.map(key))
      const wanted = new Set(draft.addresses.map(key))
      let next = updateContactPure(book, id, { nickname: draft.nickname })
      for (const row of rows) {
        if (!wanted.has(key(row)) && !isOutsideBundle(row.chainId)) next = removeAddressPure(next, id, key(row))
      }
      for (const row of draft.addresses) {
        if (!saved.has(key(row))) next = addAddressPure(next, id, row)
        else if (!isOutsideBundle(row.chainId)) next = updateAddressPure(next, id, key(row), { notes: row.notes })
      }
      return commit(next)
    },
    [book, commit],
  )

  const findByAddress = useCallback((addr, chainId) => findByAddressPure(book, addr, chainId), [book])
  // Spec 128 (FR-016): pickers offer no address saved for a network this build is not for.
  const search = useCallback(
    (query) => searchEntriesPure(book, query).filter((entry) => !isOutsideBundle(entry.chainId)),
    [book],
  )
  const entries = useMemo(() => listEntriesPure(book), [book])

  // Import: merge an incoming book additively, returning conflicts to resolve.
  const importBook = useCallback(
    (incoming) => {
      const { book: merged, conflicts } = mergeBookPure(book, incoming)
      // Persist the additive part immediately; conflicts only affect metadata.
      commit(merged)
      return { conflicts, book: merged }
    },
    [book, commit],
  )

  const resolveConflicts = useCallback(
    (conflicts, resolutions) =>
      commit(applyConflictResolutionsPure(book, conflicts, resolutions)),
    [book, commit],
  )

  return {
    address,
    book,
    contacts: book.contacts,
    entries,
    addContact,
    updateContact,
    saveContact,
    deleteContact,
    addAddress,
    updateAddress,
    removeAddress,
    findByAddress,
    search,
    importBook,
    resolveConflicts,
  }
}

export default useAddressBook
