/**
 * Whether the connected session is the passkey connector's (spec 128). That connector switches by
 * itself (`connectors/passkey.js#switchChain`): there is no wallet to hand a host to. Read from the
 * connector, never from `loginMethod`, which is informational only.
 *
 * A session that cannot be read is treated as a wallet's, which is the safe direction: the member
 * is asked. That also keeps this hook from requiring anything of a caller's test setup; the tests
 * of the platform's own panels mock `wagmi` without `useAccount` and must not need to change.
 */
import { useAccount } from 'wagmi'

function useConnector() {
  try {
    return useAccount()?.connector
  } catch {
    return undefined
  }
}

export function usePasskeySession() {
  const connector = useConnector()
  // The literals of `connectors/passkey.js`, which is too heavy to import here.
  return connector?.type === 'passkey' || connector?.id === 'fairwinsPasskey'
}
