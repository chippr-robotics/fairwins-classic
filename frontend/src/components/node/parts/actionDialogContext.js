/**
 * How a button asks for the confirmation dialog (spec 129). The dialog itself is mounted once,
 * by `ActionDialogHost`, above everything the console polls.
 */
import { createContext, useContext } from 'react'

export const ActionDialogContext = createContext(null)

/** `open({ chainId, actionId, values, lockedFields, onSettled })`, or null outside a host. */
export const useOpenAction = () => useContext(ActionDialogContext)
