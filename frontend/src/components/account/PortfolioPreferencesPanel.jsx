import { useUserPreferences } from '../../hooks/useUserPreferences'
import AccordionSection from './AccordionSection'
import NavIcon from '../nav/NavIcon'
import { NETWORKS } from '../../config/networks'
import { getPortfolioChainIds } from '../../config/assetTaxonomy'
import { bundleNetworkId } from '../../config/bundle'
import './PortfolioPreferencesPanel.css'

/**
 * PortfolioPreferencesPanel — the "Portfolio" card of the Settings tab
 * (spec 044 v1.1 + v1.2). Two switches: whether the cross-chain portfolio
 * also scans test networks, and whether zero-balance assets are listed
 * (default hidden, FR-023).
 */
function PrefSwitch({ id, label, sub, on, onToggle }) {
  return (
    <div className="portfolio-prefs-row">
      <div className="portfolio-prefs-text">
        <span className="portfolio-prefs-label" id={id}>
          {label}
        </span>
        <span className="portfolio-prefs-sub">{sub}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        className={`portfolio-prefs-switch ${on ? 'on' : ''}`}
        onClick={onToggle}
      >
        <span className="sr-only">{on ? `${label} on` : `${label} off`}</span>
      </button>
    </div>
  )
}

// The networks the card gives as examples, in the order it names them.
const NAMED_TESTNETS = [11155111, 80002, 63]
const NAMED_MAINNETS = [1, 61, 137]

/**
 * Their names, from the networks this build's portfolio scan covers (spec 128), so the card
 * cannot name one the build does not have. A test network is said by its last word ("Amoy").
 */
function networkNames(testnet) {
  const scanned = getPortfolioChainIds({ includeTestnets: true }).filter(
    (id) => Boolean(NETWORKS[id].isTestnet) === testnet,
  )
  const named = (testnet ? NAMED_TESTNETS : NAMED_MAINNETS).filter((id) => scanned.includes(id))
  return (named.length ? named : scanned)
    .map((id) => (testnet ? NETWORKS[id].name.split(' ').at(-1) : NETWORKS[id].name))
    .join(', ')
}

function PortfolioPreferencesPanel() {
  const { preferences, setShowTestnetAssets, setShowZeroBalances } = useUserPreferences()
  const testnetsOn = Boolean(preferences?.showTestnetAssets)
  const zerosOn = Boolean(preferences?.showZeroBalances)

  // Collapsed summary states BOTH switches — a member checking "why is my test
  // token missing?" gets the answer without opening anything.
  // A single-network bundle has no other set of tokens to show or hide (spec 128).
  const hasTestnetChoice = bundleNetworkId() === null
  const zeros = `zero balances ${zerosOn ? 'shown' : 'hidden'}`
  const summary = hasTestnetChoice
    ? `Testnet tokens ${testnetsOn ? 'shown' : 'hidden'}, ${zeros}`
    : `Z${zeros.slice(1)}`

  return (
    <AccordionSection
      id="portfolio-prefs"
      title="Portfolio"
      summary={summary}
      icon={<NavIcon name="coin" size={18} />}
      className="portfolio-prefs"
    >
      {hasTestnetChoice && <PrefSwitch
        id="portfolio-prefs-testnet-label"
        label="Show testnet tokens"
        sub={
          testnetsOn
            ? `On — the portfolio also lists assets on test networks (${networkNames(true)}).`
            : `Off — the portfolio lists mainnet assets only (${networkNames(false)}).`
        }
        on={testnetsOn}
        onToggle={() => setShowTestnetAssets(!testnetsOn)}
      />}
      <PrefSwitch
        id="portfolio-prefs-zero-label"
        label="Show zero-balance assets"
        sub={
          zerosOn
            ? 'On — assets you hold none of are listed with a 0 balance.'
            : 'Off — only assets with a balance are listed.'
        }
        on={zerosOn}
        onToggle={() => setShowZeroBalances(!zerosOn)}
      />
    </AccordionSection>
  )
}

export default PortfolioPreferencesPanel
