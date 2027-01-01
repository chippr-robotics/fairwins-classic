/**
 * wagmi's `useSwitchChain`, asking the member first where the wallet would be handed a public host
 * (spec 128, `switchConsent.js`). Where it would not, the arguments go straight to wagmi.
 *
 * The ONLY place `useSwitchChain` is used: `src/test/edition/walletSwitchBoundary.test.js` fails on
 * another.
 */
import { useCallback } from 'react'
import { useSwitchChain } from 'wagmi'
import { askSwitchConsent, needsSwitchConsent } from './switchConsent'

/** Shaped as the wallet's own refusal, so callers that recognise one treat it the same way. */
function cancelled() {
  const message = 'The network switch was cancelled.'
  return Object.assign(new Error(message), {
    name: 'UserRejectedRequestError',
    code: 4001,
    shortMessage: message,
  })
}

export function useDisclosedSwitchChain() {
  const wagmi = useSwitchChain()
  const { switchChain, switchChainAsync } = wagmi

  const disclosedSwitchChain = useCallback(
    (...args) => {
      const chainId = args[0]?.chainId
      if (!needsSwitchConsent(chainId)) return switchChain(...args)
      askSwitchConsent(chainId).then((yes) => {
        if (yes) return switchChain(...args)
        args[1]?.onError?.(cancelled(), args[0])
        args[1]?.onSettled?.(undefined, cancelled(), args[0])
        return undefined
      })
      return undefined
    },
    [switchChain],
  )

  const disclosedSwitchChainAsync = useCallback(
    (...args) => {
      const chainId = args[0]?.chainId
      if (!needsSwitchConsent(chainId)) return switchChainAsync(...args)
      return askSwitchConsent(chainId).then((yes) => {
        if (!yes) throw cancelled()
        return switchChainAsync(...args)
      })
    },
    [switchChainAsync],
  )

  return {
    ...wagmi,
    switchChain: switchChain && disclosedSwitchChain,
    switchChainAsync: switchChainAsync && disclosedSwitchChainAsync,
  }
}
