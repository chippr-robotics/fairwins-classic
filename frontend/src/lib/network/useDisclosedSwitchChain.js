/**
 * wagmi's `useSwitchChain`, asking the member first where the wallet would be handed a public host
 * (spec 128, `switchConsent.js`). Where it would not, the arguments go straight to wagmi.
 *
 * Where it would, one network has at most one switch in flight: a second call while the question or
 * the wallet's request is pending joins it, and the wallet is asked once.
 *
 * The ONLY place `useSwitchChain` is used: `src/test/edition/walletSwitchBoundary.test.js` fails on
 * another.
 */
import { useCallback } from 'react'
import { useSwitchChain } from 'wagmi'
import { isOutsideBundle, otherNetworkRefusal } from '../../config/bundle'
import { walletHostFor } from '../../config/sameOriginRpc'
import { askSwitchConsent, needsSwitchConsent } from './switchConsent'
import { usePasskeySession } from './usePasskeySession'

const inFlight = new Map() // chainId -> promise of the one switch

/** Shaped as the wallet's own refusal, so callers that recognise one treat it the same way. */
function cancelled() {
  const message = 'The network switch was cancelled.'
  return Object.assign(new Error(message), {
    name: 'UserRejectedRequestError',
    code: 4001,
    shortMessage: message,
    consentCancelled: true,
  })
}

function joinSwitch(chainId, send) {
  const id = Number(chainId)
  // Spec 128: a single-network bundle never moves a wallet anywhere but its own network.
  const refusal = otherNetworkRefusal(id, 'This network switch')
  if (refusal) return Promise.reject(Object.assign(new Error(refusal), { shortMessage: refusal }))
  const pending = inFlight.get(id)
  if (pending) return pending
  const flight = needsSwitchConsent(id)
    ? askSwitchConsent(id).then((yes) => {
        if (!yes) throw cancelled()
        return send()
      })
    : new Promise((resolve) => resolve(send()))
  inFlight.set(id, flight)
  const done = () => inFlight.delete(id)
  flight.then(done, done)
  return flight
}

export function useDisclosedSwitchChain() {
  const wagmi = useSwitchChain()
  const { switchChain, switchChainAsync, reset } = wagmi
  const passkey = usePasskeySession()

  const disclosed = useCallback(
    (chainId) => isOutsideBundle(chainId) || (!passkey && walletHostFor(chainId) !== null),
    [passkey],
  )

  // Each caller gets its own callbacks, whether it started the switch or joined it.
  const disclosedSwitch = useCallback(
    (variables, options) =>
      joinSwitch(variables.chainId, () => switchChainAsync(variables)).then(
        (data) => {
          options?.onSuccess?.(data, variables)
          options?.onSettled?.(data, null, variables)
          return data
        },
        (error) => {
          // wagmi never saw a cancelled switch: without this an earlier failure stays on screen.
          if (error?.consentCancelled) reset?.()
          options?.onError?.(error, variables)
          options?.onSettled?.(undefined, error, variables)
          throw error
        },
      ),
    [switchChainAsync, reset],
  )

  const disclosedSwitchChain = useCallback(
    (...args) => {
      if (!disclosed(args[0]?.chainId)) return switchChain(...args)
      // Reported through the callbacks and wagmi's own state.
      disclosedSwitch(...args).catch(() => {})
      return undefined
    },
    [disclosed, disclosedSwitch, switchChain],
  )

  const disclosedSwitchChainAsync = useCallback(
    (...args) => {
      if (!disclosed(args[0]?.chainId)) return switchChainAsync(...args)
      return disclosedSwitch(...args)
    },
    [disclosed, disclosedSwitch, switchChainAsync],
  )

  return {
    ...wagmi,
    switchChain: switchChain && disclosedSwitchChain,
    switchChainAsync: switchChainAsync && disclosedSwitchChainAsync,
  }
}
