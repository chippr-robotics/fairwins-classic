/**
 * ScreeningInfoButton (Spec 021 iteration 2; issue #1458 amendment) — an info (ⓘ)
 * button that explains how address screening works: every list on every cohort
 * network, green only when all of them answered clear, advisory pre-check, the
 * on-chain guard is the real enforcement, results fail closed. Links to the
 * detailed user-guide doc.
 *
 * Spec 039 rebased it on the shared InfoTip toggletip; the rich content keeps
 * dialog semantics.
 */

import InfoTip from './InfoTip'
import { smallScreeningRoster } from './screeningRoster'
import { NETWORKS, cohortChainIds } from '../../config/networks'
import { SOURCE_KINDS } from '../../lib/screening/sources'
import { tenantBrand } from '../../config/tenant'
import './ScreeningInfo.css'

const names = (ids) => ids.map((id) => NETWORKS[id]?.name || `Chain ${id}`).join(' and ')

/** What a build with no screening list, or exactly one, asks. */
function SmallRosterText({ source }) {
  if (!source) {
    return (
      <ul>
        <li>
          <strong>No list here.</strong> This app has no screening list for {names(cohortChainIds())},
          so no address can be checked.
        </li>
        <li>
          <strong>Never shown as clear.</strong> Every address shows as <em>Unscreened</em>, and the
          app blocks nothing on that account.
        </li>
      </ul>
    )
  }
  return (
    <ul>
      <li>
        <strong>One list.</strong> An address is checked against the {source.label} on{' '}
        {names([source.chainId])}, and against nothing else.
      </li>
      <li>
        <strong>Green means that list answered clear.</strong> A flag from it is <em>Flagged</em>.
        If it cannot be read, the address shows as <em>Unscreened</em>, never as clear.
      </li>
      <li>
        <strong>Advisory only.</strong> The pill is a pre-check. It does <em>not</em> block anything
        by itself
        {source.kind === SOURCE_KINDS.GUARD
          ? '; the on-chain guard screens every participant independently.'
          : '.'}
      </li>
    </ul>
  )
}

export default function ScreeningInfoButton({ className = '' }) {
  const small = smallScreeningRoster()
  if (small) {
    return (
      <InfoTip
        label="How address screening works"
        bubbleRole="dialog"
        className={`screening-info ${className}`.trim()}
      >
        <h4>How address screening works</h4>
        <SmallRosterText source={small[0]} />
      </InfoTip>
    )
  }
  const { docsUrl } = tenantBrand()
  return (
    <InfoTip
      label="How address screening works"
      bubbleRole="dialog"
      className={`screening-info ${className}`.trim()}
    >
      <h4>How address screening works</h4>
      <ul>
        <li>
          <strong>Every list, every network.</strong> An address is checked against the FairWins
          sanctions guard, the Chainalysis sanctions oracle and the USDC / USDT issuer freeze
          lists on every network this build can read. Expand the pill to see each answer.
        </li>
        <li>
          <strong>Green means all of them answered clear.</strong> One flag from any list is
          <em> Flagged</em>. One list that could not be read is <em>Partly screened</em> — never
          green, because a missing answer is not a clear one.
        </li>
        <li>
          <strong>Advisory only.</strong> The pill is a pre-check. It does <em>not</em> block
          anything by itself; the on-chain guard screens every participant independently, and an
          issuer freeze is enforced by the token itself.
        </li>
        <li>
          <strong>Fails closed.</strong> If no list can be reached, the address shows as
          <em> Unscreened</em> — never as clear.
        </li>
      </ul>
      {docsUrl && (
        <p className="ab-info-doc">
          See the{' '}
          <a
            href={`${docsUrl}/user-guide/address-book/`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Address Book &amp; screening guide
          </a>{' '}
          for full details.
        </p>
      )}
    </InfoTip>
  )
}
