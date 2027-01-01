import { useNavigate } from 'react-router-dom'
import Header from './Header'
import Footer from './Footer'
import { tenantBrand, tenantLinks } from '../config/tenant'
import { NETWORKS, cohortChainIds, getCurrentChainId } from '../config/networks'
import { isSurfaceOffered, unavailableSurfacePolicy } from '../config/surfaceAvailability'
import { trezorNeedsOptIn } from '../lib/hardware/trezorOptIn'
import { useIsMobile } from '../hooks/useMediaQuery'
import { resolveLandingPath } from '../utils/landingViewPreference'
import DeployedNetworks from './landing/DeployedNetworks'
import RequestAccessForm from './landing/RequestAccessForm'
import './LandingPage.css'

/*
 * The public front page (spec 117 FR-004 / FR-008).
 *
 * Written for institutional digital asset teams, and invite-only: there is no
 * sign-up anywhere on it. The one call to action is "Request access"; members
 * who already hold an invitation have a plain "Member sign in" link.
 *
 * Copy rules this page keeps, because the readers are doing due diligence:
 *   - Every capability named here exists in the product today. Nothing on the
 *     roadmap is described as shipped.
 *   - No assurance claim is made about our own contracts (gated by
 *     src/test/claims/noUnsupportedAuditClaims.test.js); the due-diligence
 *     section states that no external firm has reviewed them.
 *   - The tenant's name comes from the manifest, never a literal (spec 072).
 *   - Integration is "the <tenant> API". Nothing here describes how it is
 *     hosted or what sits behind it.
 */

const CUSTODY = [
  {
    title: 'Policy-governed vaults',
    body:
      'Multisig vaults on Safe with an on-chain policy guard. The first matching rule governs, and a transaction that '
      + 'matches no rule is denied. Approvals are checked against the current owner set.',
  },
  {
    title: 'No upgrade key over policy',
    body:
      'The policy guard cannot be upgraded. A vault adopts a new guard version only through its own threshold approval.',
  },
  {
    title: 'One vault, every network',
    body:
      'Create a vault at the same address on every network you use, and approve from one queue.',
  },
  {
    title: 'Hardware cold storage',
    body: trezorNeedsOptIn()
      ? 'Use hardware wallet accounts beside your vaults. Nothing is signed without the device, and the platform stores '
        + 'only the public address and derivation path.'
      : 'Use Ledger and Trezor accounts beside your vaults. Every signature is confirmed on the device, and the platform '
        + 'stores only the public address and derivation path.',
  },
]

const CONTROLS = [
  {
    title: 'Address screening',
    body:
      'Counterparties are checked against the sanctions oracle and stablecoin issuers’ freeze lists. An address shows '
      + 'as clear only when every list has answered.',
  },
  {
    title: 'Capped, disclosed fees',
    body:
      'Each platform fee has a hard cap set on chain. The live rate is shown before signature and is the most a client '
      + 'can be charged.',
  },
  {
    title: 'Role-gated administration',
    body:
      'Administration is split into separate tools by role. Every write names one network and checks the authority held '
      + 'on that contract.',
  },
  {
    title: 'Reported data gaps',
    body:
      'Balances and totals are read from the chains. A source that cannot be read is named, and any total it affects is '
      + 'marked partial.',
  },
]

/*
 * Which networks and modules the page names is decided by the build (spec 128): the network
 * bound and the availability table. The words and their order are editorial.
 */
const NETWORK_ORDER = [1, 10, 8453, 42161, 137, 61]
const SHORT_NAMES = { 42161: 'Arbitrum' }

/**
 * The networks the page names. A `hide` edition names only the networks this build can reach;
 * otherwise every mainnet inside the bound, on either cohort's build.
 */
function namedNetworks() {
  const ids =
    unavailableSurfacePolicy() === 'hide'
      ? cohortChainIds()
      : Object.values(NETWORKS).filter((net) => !net.isTestnet).map((net) => net.chainId)
  const rank = (id) => (NETWORK_ORDER.includes(id) ? NETWORK_ORDER.indexOf(id) : NETWORK_ORDER.length)
  const names = [...ids].sort((a, b) => rank(a) - rank(b)).map((id) => SHORT_NAMES[id] ?? NETWORKS[id].name)
  if (isSurfaceOffered('bitcoin')) names.push('Bitcoin')
  return names
}

const joinNames = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

function offeredModules() {
  const yieldParts = [
    isSurfaceOffered('earn') && 'third-party lending vaults',
    isSurfaceOffered('staking') && 'liquid staking',
  ].filter(Boolean)
  const yieldText = yieldParts.join(' and ')
  const swap = isSurfaceOffered('swap')
  const bridge = isSurfaceOffered('bridge')
  const trade = [swap && 'DEX swaps', bridge && 'Across bridging'].filter(Boolean).join(' and ')
  return [
    isSurfaceOffered('wagers') && {
      title: 'Peer-to-peer wagers',
      body: 'Escrowed two-party agreements settled from external oracles.',
    },
    (isSurfaceOffered('pools') || isSurfaceOffered('funding-pools')) && {
      title: 'Group and funding pools',
      body: 'Shared escrows with member-approved payouts or refunds.',
    },
    isSurfaceOffered('predict') && {
      title: 'Prediction markets',
      body: 'Polymarket orders, signed by the client’s own wallet.',
    },
    yieldText && { title: 'Yield', body: `${yieldText[0].toUpperCase()}${yieldText.slice(1)}.` },
    trade && {
      title: swap && bridge ? 'Swaps and bridging' : swap ? 'Swaps' : 'Bridging',
      body: `${trade}, without platform custody.`,
    },
    isSurfaceOffered('collect') && {
      title: 'Collectibles',
      body: 'NFT holdings with floor prices, listed through OpenSea.',
    },
  ].filter(Boolean)
}

const ACCESS_STEPS = [
  { title: 'Request access', body: 'Tell us who you are and what you are evaluating.' },
  { title: 'Conversation', body: 'We follow up by email about scope, networks and controls.' },
  { title: 'Invitation', body: 'You receive a single-use invitation for your organisation.' },
  { title: 'Your deployment', body: 'We set up a branded instance on its own contracts.' },
]

function scrollToRequest() {
  const el = document.getElementById('request-access')
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function CardGrid({ items, className = '' }) {
  return (
    <div className={`lp-grid ${className}`}>
      {items.map((item) => (
        <article key={item.title} className="lp-card">
          <h3>{item.title}</h3>
          <p>{item.body}</p>
        </article>
      ))}
    </div>
  )
}

function LandingPage() {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const brand = tenantBrand()
  const { support } = tenantLinks()
  const name = brand.displayName
  const networks = namedNetworks()
  const modules = offeredModules()
  // The example policy is in USDC, or in the edition's own stablecoin where it has another.
  const stablecoin =
    (unavailableSurfacePolicy() === 'hide' && NETWORKS[getCurrentChainId()]?.stablecoin?.symbol) || 'USDC'

  const signIn = () => navigate(resolveLandingPath(isMobile))

  return (
    <div className="landing-page">
      <Header hideWalletButton={true} />

      <main>
        <section className="lp-hero" id="hero" aria-labelledby="lp-hero-title">
          <div className="lp-container lp-hero-inner">
            <div className="lp-hero-copy">
              <h1 id="lp-hero-title" className="hero-headline">
                Self-custody for institutional digital assets
              </h1>
              <p className="lp-lede">
                Vaults with enforced policy, stablecoin payments and a multi-network portfolio, on
                keys your institution and your clients hold. Available by invitation.
              </p>
              <div className="lp-actions">
                <button type="button" className="lp-btn-primary" onClick={scrollToRequest}>
                  Request access
                </button>
                <button type="button" className="lp-btn-link landing-signin" onClick={signIn}>
                  Member sign in
                </button>
              </div>
            </div>

            <figure className="lp-policy" aria-label="Example vault policy">
              <figcaption className="lp-policy-head">
                <span>Treasury vault</span>
                <span className="lp-policy-tag">Example policy</span>
              </figcaption>
              <ol className="lp-policy-rules">
                <li>
                  <span className="lp-rule-scope">{`Up to 50,000 ${stablecoin} to approved counterparties`}</span>
                  <span className="lp-rule-need">2 of 3 operations</span>
                </li>
                <li>
                  <span className="lp-rule-scope">{`Above 50,000 ${stablecoin}`}</span>
                  <span className="lp-rule-need">3 of 3, incl. head of treasury</span>
                </li>
                <li className="lp-rule-deny">
                  <span className="lp-rule-scope">Anything else</span>
                  <span className="lp-rule-need">Denied</span>
                </li>
              </ol>
              <p className="lp-policy-foot">Enforced on chain. First matching rule governs.</p>
            </figure>
          </div>
        </section>

        <section className="lp-section" id="custody" aria-labelledby="lp-custody-title">
          <div className="lp-container">
            <header className="lp-section-head">
              <h2 id="lp-custody-title">Custody</h2>
              <p>
                Keys stay with your institution and your clients. {name} never takes custody of
                funds.
              </p>
            </header>
            <CardGrid items={CUSTODY} />
          </div>
        </section>

        <section className="lp-section lp-section-alt" id="platform" aria-labelledby="lp-platform-title">
          <div className="lp-container">
            <header className="lp-section-head">
              <h2 id="lp-platform-title">Payments and portfolio</h2>
            </header>
            <div className="lp-split">
              <article className="lp-card lp-card-wide">
                <h3>Payments and settlement</h3>
                <p>
                  Send and request stablecoins with a shared address book. Network fees can be
                  sponsored on supported networks, and the confirmation always shows who pays.
                </p>
              </article>
              <article className="lp-card lp-card-wide">
                <h3>{networks.length > 1 ? 'Multi-network portfolio' : 'Portfolio'}</h3>
                <p>
                  {`${joinNames(networks)} in one view, with an activity ledger and exportable statements.`}
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="lp-section" id="controls" aria-labelledby="lp-controls-title">
          <div className="lp-container">
            <header className="lp-section-head">
              <h2 id="lp-controls-title">Compliance and risk controls</h2>
            </header>
            <CardGrid items={CONTROLS} />
          </div>
        </section>

        <section className="lp-section lp-section-alt" id="integrate" aria-labelledby="lp-integrate-title">
          <div className="lp-container lp-split">
            <div>
              <h2 id="lp-integrate-title">The {name} API</h2>
              <p>
                Connect your own systems with a scoped, time-limited token that the account holder
                signs. The API prepares transactions; only the holder can sign them.
              </p>
            </div>
            <div>
              <h2>White-label deployment</h2>
              <p>
                Run it under your own brand and domain, with the networks and features you choose. An
                instance can run on its own contracts, separate from every other.
              </p>
            </div>
          </div>
        </section>

        {modules.length > 0 && (
          <section className="lp-section" id="modules" aria-labelledby="lp-modules-title">
            <div className="lp-container">
              <header className="lp-section-head">
                <h2 id="lp-modules-title">Optional modules</h2>
                <p>Turn each one on or off for your deployment.</p>
              </header>
              <CardGrid items={modules} className="lp-grid-compact" />
            </div>
          </section>
        )}

        <section className="lp-section lp-section-alt" id="diligence" aria-labelledby="lp-diligence-title">
          <div className="lp-container">
            <div className="lp-narrow">
              <h2 id="lp-diligence-title">What you can verify yourself</h2>
              <p>
                The smart contracts and the application are open source, and every deployed address is
                published. The {name} contracts have not been audited by an external firm.{' '}
                Third-party components they build on, such as Safe and OpenZeppelin, carry their own audits.
              </p>
              <DeployedNetworks />
            </div>
          </div>
        </section>

        <section className="lp-section lp-request" id="request-access" aria-labelledby="lp-request-title">
          <div className="lp-container lp-split">
            <div>
              <h2 id="lp-request-title">Request access</h2>
              <p>
                Tell us about your organisation and we will be in touch.
              </p>
              <ol className="lp-steps">
                {ACCESS_STEPS.map((step, i) => (
                  <li key={step.title}>
                    <span className="lp-step-num" aria-hidden="true">{i + 1}</span>
                    <span>
                      <strong>{step.title}.</strong> {step.body}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
            <RequestAccessForm to={support.email} displayName={name} />
          </div>
        </section>
      </main>

      <Footer />
    </div>
  )
}

export default LandingPage
