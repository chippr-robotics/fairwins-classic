/**
 * Whether the connected session is the passkey connector's (spec 128). That connector switches by
 * itself (`connectors/passkey.js#switchChain`): there is no wallet to hand a host to. Read from the
 * connector, never from `loginMethod`, which is informational only.
 */
import { useAccount } from 'wagmi'

export function usePasskeySession() {
  const connector = useAccount()?.connector
  // The literals of `connectors/passkey.js`, which is too heavy to import here.
  return connector?.type === 'passkey' || connector?.id === 'fairwinsPasskey'
}
