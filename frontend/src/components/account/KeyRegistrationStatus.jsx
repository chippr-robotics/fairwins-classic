import { useCallback, useEffect, useState } from 'react'
import { useWallet } from '../../hooks/useWalletManagement'
import { keyName } from '../../lib/passkey/keyName'
import { planRegistration, registeredKeyStatus, registerKey } from '../../lib/passkey/keyRegistration'
import ActionSheet from './ActionSheet'
import { registerLabel } from './registerLabel'

const list = (names) => names.join(' and ')
const newlyDone = (targets, done) => targets.filter((t) => done.includes(t.chainId)).map((t) => t.network)

/** What the member signs, what it shows the world, and who pays. Shown before every registration. */
export function RegistrationTerms({ registration, seedId, done = [] }) {
  const next = registration.targets.filter((t) => !done.includes(t.chainId))
  return (
    <>
      <p className="action-sheet__text">What is sent to a network:</p>
      <ul className="action-sheet__list">
        {newlyDone(registration.targets, done).map((network) => (
          <li key={network}>
            Done: {keyName(seedId)} is registered on {network}.
          </li>
        ))}
        {next.map((t) => (
          <li key={t.chainId}>
            One transaction on {t.network} registers {keyName(seedId)} for your account
            {t.published === '0x' ? '. No key is registered there yet.' : ', in place of the key registered there now.'}{' '}
            {t.sponsored
              ? `FairWins pays the network fee. If that is not possible, your account pays it in ${t.symbol}.`
              : `Your account pays the network fee, in ${t.symbol}.`}{' '}
            You confirm it with your passkey.
          </li>
        ))}
        <li>
          Registering is public. Anyone can see the public part of this key, and that your account registered it. It does
          not show your Bitcoin addresses or your data.
        </li>
        <li>
          Private terms: from then on, other members lock new ones with this key. A device that does not have this key
          cannot open those.
        </li>
        <li>
          Your other devices notice that another key is registered. They warn you or stop to ask. They do not switch by
          themselves. To use this key there, restore it from its phrase.
        </li>
        {registration.left.length > 0 && <LeftBehind networks={registration.left} />}
      </ul>
    </>
  )
}

export function LeftBehind({ networks }) {
  return (
    <li>
      The key registered on {list(networks)} stays registered, because passkeys cannot send transactions there from this
      app. Your devices then see two different keys, and warn you or stop to ask.
    </li>
  )
}

/** The words for a key that differs, wherever it is said. */
function otherKeyLine({ network, seedId }, saved) {
  const which = seedId ? `${keyName(seedId)} is` : 'Another encryption key is'
  const here = saved.some((k) => k.seedId === seedId && seedId)
  return (
    `${which} registered for your account on ${network}. Other members lock private terms with that one. ` +
    (here
      ? 'To use it here, choose Switch beside it.'
      : 'If you switched on another device, restore that key here from its phrase.')
  )
}

/**
 * On the card for as long as it is true: the key in use here is not the one the account shows, or a
 * registration has no known outcome. Survives a reload, and is where either one is finished (B-040).
 */
export default function KeyRegistrationStatus({ account, keys, switchedAway }) {
  const { sendCalls } = useWallet()
  const inUse = keys?.inUse?.seedId
  const [found, setFound] = useState(null) // { for: seedId, status } | { for: seedId, failed: true }
  const [turn, setTurn] = useState(0)
  const [plan, setPlan] = useState(null) // what the sheet offers to register
  const [done, setDone] = useState([])
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const checkAgain = useCallback(() => setTurn((n) => n + 1), [])

  useEffect(() => {
    if (!inUse) return undefined
    let current = true
    registeredKeyStatus({ account, seedId: inUse }).then(
      (status) => current && setFound({ for: inUse, status }),
      () => current && setFound({ for: inUse, failed: true })
    )
    return () => {
      current = false
    }
  }, [account, inUse, turn])

  if (!inUse || found?.for !== inUse) return null
  const { status, failed } = found
  if (!status && !failed) return null

  const checks = status?.checks ?? []
  const where = (state) => checks.filter((c) => c.state === state)
  const unread = failed ? ['any network'] : where('unreadable').map((c) => c.network)
  const nowhere = where('match').length === 0 && where('differs').length === 0
  const lines = [
    ...(status?.sent ?? []).map(
      (s) =>
        `We sent a registration of ${keyName(s.seedId)} on ${checks.find((c) => c.chainId === s.chainId)?.network ?? 'a network'} ` +
        'and do not know yet whether it went through. Check again before you send another. Until it is confirmed, your other devices may not know about it.'
    ),
    ...where('differs').map((c) => otherKeyLine(c, keys.saved)),
    ...(nowhere && switchedAway && unread.length === 0
      ? ['The key in use here is not registered, so your other devices do not know about it. They may open another key and its Bitcoin wallet.']
      : []),
    ...(unread.length > 0 ? [`We could not check which key is registered on ${list(unread)}.`] : []),
  ]
  if (lines.length === 0) return null
  const canRegister = Boolean(status) && (where('differs').length > 0 || (nowhere && unread.length === 0))

  const close = () => {
    setPlan(null)
    setDone([])
    setProblem(null)
    checkAgain()
  }
  const offer = async () => {
    setBusy(true)
    try {
      setPlan(await planRegistration({ account, checks }))
    } finally {
      setBusy(false)
    }
  }
  const next = plan?.targets.find((t) => !done.includes(t.chainId))
  const register = async (again) => {
    setBusy(true)
    setProblem(null)
    try {
      await registerKey({ account, target: next, seedId: inUse, publicKey: status.publicKey, sendCalls, again })
      setDone([...done, next.chainId])
    } catch (err) {
      setProblem(
        err?.name === 'KeyRegistrationError'
          ? err
          : { message: 'That did not work, and we do not know whether it was sent. Check again before you try once more.' }
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="encryption-phrase__registration" role="group" aria-label="Registered key">
      {lines.map((line) => (
        <p key={line} className="encryption-phrase__note" role="note">
          {line}
        </p>
      ))}
      <div className="key-actions">
        <button type="button" className="key-action-btn secondary" onClick={checkAgain}>
          Check again
        </button>
        {canRegister && (
          <button type="button" className="key-action-btn secondary" aria-haspopup="dialog" onClick={offer} disabled={busy}>
            Register {keyName(inUse)}
          </button>
        )}
      </div>

      <ActionSheet open={Boolean(plan)} onClose={close} title="Register this key" closeDisabled={busy}>
        {plan && !next && plan.state === 'needed' && (
          <p className="action-sheet__text" role="status" tabIndex={-1} ref={(el) => el?.focus()}>
            {keyName(inUse)} is now registered on {list(newlyDone(plan.targets, done))}. Your other devices can see it.
          </p>
        )}
        {next && <RegistrationTerms registration={plan} seedId={inUse} done={done} />}
        {plan?.state === 'unavailable' && (
          <p className="action-sheet__text">This key cannot be registered now. {plan.reasons.join(' ')}</p>
        )}
        {problem && (
          <p className="action-sheet__notice action-sheet__notice--error" role="alert">
            {problem.message}
          </p>
        )}
        <div className="action-sheet__actions">
          <button type="button" className="btn" onClick={close} disabled={busy}>
            {next ? 'Cancel' : 'Done'}
          </button>
          {next && (
            <button type="button" className="btn btn-primary" onClick={() => register(Boolean(problem?.canSendAgain))} disabled={busy}>
              {registerLabel({ busy, problem, network: next.network })}
            </button>
          )}
        </div>
      </ActionSheet>
    </div>
  )
}
