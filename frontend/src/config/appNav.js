/**
 * Shared app-navigation model for the redesigned nav shell.
 *
 * One source of truth consumed by three surfaces:
 *   - AppNavDrawer      — the global left drawer opened by the clover logo ("us")
 *   - SectionIconNav    — the mobile bottom icon bar for quick sub-section switching
 *   - WalletPage        — hosts the section panels, keyed by the same tab ids
 *
 * Every section item routes to `/wallet?tab=<id>` (the panels render there); the
 * Home entry is the dashboard. Account / Membership / Network / Settings
 * intentionally live on the account button (top right), NOT in this menu, so they
 * are absent from the groups below.
 */

// Quick-access entry pinned to the top of the drawer list. `icon` is a NavIcon
// name (see components/nav/NavIcon.jsx) — flat line glyphs, not emoji.
//
// The LABEL is "Payments" and the id stays 'home': the dashboard is where a member pays and gets
// paid, and the menu should say what the destination does rather than where it sits in the route
// table. Renaming the id would break `/app`, the landing-view preference, saved deep links and
// every `pathForNavItem('home')` caller for a wording change, so ids here are route identity and
// labels are member-facing copy — they are deliberately allowed to differ. `navSearchIndex.js`
// keeps 'home' as a search term so the old name still finds it.
export const HOME_ITEM = { id: 'home', label: 'Payments', icon: 'home', to: '/app' }

// Accounts — pinned into Quick Access alongside Payments (not a Finance section
// item). It is now a VIEW inside the unified My Account experience rather than
// its own `?tab=` (the account carousel + bottom view nav host it), so the item
// keeps its 'portfolio' id but routes to `/wallet?tab=account&view=portfolio`
// via pathForNavItem; the old `?tab=portfolio` deep link redirects there
// (WalletPage TAB_REDIRECTS). Same id/label split as HOME_ITEM above: the drawer
// says "Accounts" (what the member finds there — their accounts and what they
// hold), the route keeps saying `portfolio`.
export const PORTFOLIO_ITEM = { id: 'portfolio', label: 'Accounts', icon: 'trending' }

// The node console (spec 129): the node that serves this copy of the app, operated from the
// browser. A Quick Access row like Payments and Accounts, because in a copy a node serves it is a
// destination the product ships, and it has its own route, not a `?tab=`. Offered only where a
// node serves the app (`node-console` in config/surfaceAvailability.js), so no other build has it.
export const NODE_ITEM = { id: 'node', label: 'Node', icon: 'broadcast', to: '/node' }

/**
 * Whether `pathname` is a surface that works with no account at all. The app prompts to connect
 * on entry because nothing else is usable disconnected (components/wallet/AutoConnectPrompt.jsx);
 * the node console is the exception — the node decides what it answers, and no wallet is part of
 * that — so entering the app there is not met with a connect dialog.
 */
export function pathNeedsNoAccount(pathname) {
  const path = String(pathname ?? '')
  const inConsole = path === NODE_ITEM.to || path.startsWith(`${NODE_ITEM.to}/`)
  // Only where the console exists. In any other build `/node` is not a surface, and entering
  // there is met with the prompt as it always was.
  return inConsole && isNavItemEnabledForTenant(NODE_ITEM.id)
}

/*
 * My Account views — the unified account experience (account card carousel on
 * top, one of these views below, switched by a bottom nav on mobile and a tab
 * strip on desktop). Lives on the Account tab as `?view=` so
 * `/wallet?tab=account&view=portfolio` is a direct link and back/forward keep
 * working (the TradeSection idiom). Defined here — not in the panel — so
 * WalletPage's bottom icon bar and MyAccountView can never disagree on the ids.
 * `icon` is a NavIcon name.
 */
export const ACCOUNT_VIEWS = [
  // Portfolio first — the default view (post-launch feedback on spec 074):
  // what a member owns is the first thing they look for under their cards.
  { id: 'portfolio', label: 'Portfolio', icon: 'trending' },
  { id: 'activity', label: 'Activity', icon: 'clock' },
  { id: 'stats', label: 'Stats', icon: 'reports' },
]

export const ACCOUNT_DEFAULT_VIEW = 'portfolio'

/** Resolve a raw `?view=` param to a known account view (unknown/missing → default). */
export function accountViewFromParam(param) {
  return ACCOUNT_VIEWS.some((v) => v.id === param) ? param : ACCOUNT_DEFAULT_VIEW
}

/** The canonical location of the Portfolio view — the one place that URL is spelled out. */
export const PORTFOLIO_PATH = '/wallet?tab=account&view=portfolio'

/*
 * Payments is the only place to send, request and wager (spec 127). Its three modes are addressed by
 * `/app?mode=<id>`, so each can be linked and reloaded. Every link to one of them comes from here.
 */
export const HOME_MODE_PARAM = 'mode'

/** The path of one Payments mode. `extra` adds query values, such as the asset to start on. */
export function homeModePath(mode, extra = {}) {
  const params = new URLSearchParams({ [HOME_MODE_PARAM]: mode, ...extra })
  return `${HOME_ITEM.to}?${params}`
}

export const PAY_PATH = homeModePath('pay')

/** Pay, starting on one asset. `chainId` may be a Bitcoin network's string id. */
export const payAssetPath = (chainId, symbol) => homeModePath('pay', { chain: String(chainId), token: symbol })

/**
 * Wagers is a mode of Payments, not a menu item. The id is what tenant gating and
 * `pathForNavItem('wagers')` use.
 */
export const WAGERS_VIEW = { id: 'wagers', label: 'Wager', mode: 'wager' }

/*
 * Legacy deep-link aliases → canonical tab ids.
 *
 * A tab that gets RENAMED keeps answering to its old id, so saved links and bookmarks keep
 * resolving: the Swap tab is now "Trade", the standalone Backup tab folded into "Recovery", and
 * Preferences is now "Settings" (the app's global settings surface, which it already was).
 *
 * This lived as two private copies — one in `pages/WalletPage.jsx`, which resolves the tab, and one
 * in `components/nav/AppNavDrawer.jsx`, which highlights the matching drawer entry — each carrying
 * a comment asking the other to be kept in parity. They drifted the first time an id was renamed.
 * A comment is not a mechanism; one exported map is.
 */
export const TAB_ALIASES = { swap: 'trade', backup: 'security', preferences: 'settings' }

/** The canonical location of the Wager mode — the one place that URL is spelled out. */
export const WAGERS_PATH = homeModePath(WAGERS_VIEW.mode)

/** The canonical location of the Wrap view inside Trade. */
export const TRADE_WRAP_PATH = '/wallet?tab=trade&view=wrap'
/** Spec 124 — the Hashprice view inside Trade. */
export const TRADE_HASHPRICE_PATH = '/wallet?tab=trade&view=hashprice'
/** Spec 127 — Bridge moved into Trade with the rest of what changes one asset into another. */
export const TRADE_BRIDGE_PATH = '/wallet?tab=trade&view=bridge'

/** The tab id of the retired Transfer section. Saved links still use it. */
export const LEGACY_TRANSFER_TAB = 'paytransfer'

const LEGACY_TRANSFER_VIEWS = {
  bridge: TRADE_BRIDGE_PATH,
  wrap: TRADE_WRAP_PATH,
  wagers: WAGERS_PATH,
}

/**
 * `target` with every query value of `search` that it does not already state, minus `drop`. A
 * redirect uses this so a shared four-word code or an asset choice survives it.
 */
export function pathKeepingQuery(target, search, drop = []) {
  const [pathname, query] = target.split('?')
  const params = new URLSearchParams(query)
  for (const [key, value] of new URLSearchParams(search || '')) {
    if (!drop.includes(key) && !params.has(key)) params.append(key, value)
  }
  return `${pathname}?${params}`
}

/** Where a link into the retired Transfer section goes now (spec 127). */
export function legacyTransferPath(search) {
  const view = new URLSearchParams(search || '').get('view')
  return pathKeepingQuery(LEGACY_TRANSFER_VIEWS[view] || PAY_PATH, search, ['tab', 'view'])
}

import { isSurfaceOffered } from './surfaceAvailability'

// Nav item / tab id -> surface id (config/surfaceAvailability.js). This is the ONE place that
// mapping is written; menu, search, deep links and the tab guard read it. Ids not listed are core
// platform surfaces every build gets (trade, address book, reporting, settings).
//
// A surface the BUILD does not offer is ABSENT from nav and groups — never present-but-broken. For
// a tenant that discloses (the default) that means only "the feature is switched off" (spec 072);
// for one that hides it also means "on no network of this build" (spec 128). The default tenant
// enables every feature, so its nav is unchanged.
const NAV_FEATURE_IDS = {
  // Not a menu item: Payments asks `isNavItemEnabledForTenant('wagers')` before it offers the
  // Wager mode.
  wagers: 'wagers',
  earn: 'earn',
  // Trade itself is NOT gated: TradeSection gates each of its views (VIEW_SURFACES below).
  collectibles: 'collect',
  predict: 'predict',
  custody: 'protect',
  security: 'recovery',
  // Apps (spec 073) — the mini-app catalog as a whole.
  apps: 'miniapps',
  // ClearPath and Token Mint are no longer nav items (spec 073 FR-009), but their tab ids still
  // resolve as deep links.
  clearpath: 'clearpath',
  tokens: 'token-mint',
  // Assistant (spec 104) — the agent controls tab.
  assistant: 'assistant',
  // Not in the drawer: reached from the account button and the menu search.
  membership: 'membership',
  // The node console (spec 129): a Quick Access row with its own route.
  node: 'node-console',
}

/** Section views that are surfaces of their own: tab id -> `?view=` id -> surface id. */
export const VIEW_SURFACES = Object.freeze({
  trade: Object.freeze({ swap: 'swap', wrap: 'wrap', bridge: 'bridge', perps: 'perps', hashprice: 'hashperp' }),
  earn: Object.freeze({ stake: 'staking' }),
})

/** The surface behind a section's `?view=` value, or null when the view is not a surface. */
export function surfaceForView(tabId, viewId) {
  const views = Object.hasOwn(VIEW_SURFACES, tabId) ? VIEW_SURFACES[tabId] : null
  return views && Object.hasOwn(views, viewId) ? views[viewId] : null
}

/** The surface behind a nav item or tab id, or null for a core surface. */
export function surfaceForNavItem(id) {
  // Own keys only: the id comes from a URL, and `constructor` is a key of every object.
  return Object.hasOwn(NAV_FEATURE_IDS, id) ? NAV_FEATURE_IDS[id] : null
}

export function isNavItemEnabledForTenant(id) {
  const surfaceId = surfaceForNavItem(id)
  return surfaceId ? isSurfaceOffered(surfaceId) : true
}

// Grouped section rail. `id` matches the WalletPage tab id; `icon` drives both
// the drawer and the mobile bottom nav. Defined raw, then filtered to the
// active tenant's feature set below.
const RAW_NAV_GROUPS = [
  {
    label: 'Finance',
    items: [
      // Earn — lending & rewards (spec 050). Always present; the panel
      // self-discloses per-network availability.
      { id: 'earn', label: 'Earn', icon: 'sprout' },
      { id: 'trade', label: 'Trade', icon: 'trade' },
      // Collectibles (spec 055) — read-only NFT display. Unlike Earn, this item HIDES
      // entirely on networks without the capability (FR-007); consumers filter via
      // visibleNavGroups with { collectibles: collectiblesAvailable(chainId) }.
      { id: 'collectibles', label: 'Collect', icon: 'gem' },
      // Predict (spec 057) — Polymarket prediction-market trading. Like Collect, it HIDES entirely on
      // networks without the capability (Polygon-only, FR-018); consumers filter via visibleNavGroups
      // with { predict: capabilities.predict && predictGatewayUrl() !== '' }.
      { id: 'predict', label: 'Predict', icon: 'predict' },
    ],
  },
  {
    label: 'Tools',
    items: [
      // 'custody' tab id preserved; surfaced to users as "Protect". Lives in
      // Tools (not Finance) — it is an account-security tool, not a spending
      // surface (spec 068 FR-024).
      { id: 'custody', label: 'Protect', icon: 'shield' },
      { id: 'addressbook', label: 'Address Book', icon: 'addressbook' },
      // Recovery — data backup, account controllers, legacy key/word-list
      // recovery, and encryption keys, combined into one panel (tab id
      // 'security', kept stable). The old 'backup' tab id is a deep-link alias
      // (see TAB_ALIASES above).
      { id: 'security', label: 'Recovery', icon: 'lock' },
      { id: 'reports', label: 'Reporting', icon: 'reports' },
      // Apps (spec 073 FR-009) — ONE entry for the whole mini-app catalog, replacing the
      // hardcoded per-app items the nav used to carry (ClearPath, Token Mint). The section
      // is no longer a fixed list the host ships: which apps exist is decided by the on-chain
      // registry, so the nav can only name the door, not the rooms behind it. `?tab=apps`
      // renders CatalogPanel (what the registry says is launchable); launching mounts the
      // verified package at the absolute route `/apps/<slug>` (MiniAppWorkspace).
      //
      // It sits in TOOLS rather than owning a group (spec 081). Since 073 collapsed the Apps
      // group to this single entry, a group of its own bought a heading, a rule and — once
      // sections became accordions — a whole fold, all to hold one row. A heading whose group
      // can never gain a second member is chrome, not structure. The `apps` tab id and the
      // `/apps/<slug>` routes are unchanged, so every deep link keeps resolving.
      //
      // ClearPath and Token Mint keep their `?tab=clearpath` / `?tab=tokens` panels and deep
      // links exactly as they are today — they are simply no longer surfaced here. They become
      // aliases to `/apps/<slug>` only in the conversion tasks that actually publish those
      // packages (T027 token-mint, T029 clearpath; Wagers last, T033). Pointing the nav at a
      // mini-app that has not been registered would make the catalog claim a verified package
      // exists when none does — the one thing this surface must never do.
      { id: 'apps', label: 'Apps', icon: 'grid' },
      // Assistant (spec 104) — the AGENT controls: which rail answers (FairWins membership or the
      // member's own GutterToken credits), the GutterToken key, and API access for the member's
      // own tools. These used to be two cards in Settings; they are not "how this app looks",
      // they are things that act on the member's behalf, which is what Tools holds. The card ids
      // (`assistant-prefs`, `api-access`) are unchanged, so the old Settings deep links redirect
      // here (WalletPage) rather than dying.
      { id: 'assistant', label: 'Assistant', icon: 'chat' },
      // 'network' deliberately absent (spec 069): network settings moved to the account
      // button beside Settings. The app reads every supported network at once, so the
      // active chain is a per-transaction detail rather than a tool you go to — and the
      // panel is now mostly endpoint configuration, which belongs with settings. The
      // tab id stays 'network' so saved links keep resolving (WalletPage hosts it).
    ],
  },
]

// The tenant-scoped nav model every consumer reads. Chain-based visibility
// still applies at render time via visibleNavGroups(visibility).
export const NAV_GROUPS = RAW_NAV_GROUPS
  .map((group) => ({ ...group, items: group.items.filter((item) => isNavItemEnabledForTenant(item.id)) }))
  .filter((group) => group.items.length > 0)

// Path a section item navigates to. Home keeps its absolute route, and `wagers` resolves to its mode
// inside Payments.
export function pathForNavItem(id) {
  if (id === HOME_ITEM.id) return HOME_ITEM.to
  if (id === WAGERS_VIEW.id) return WAGERS_PATH
  if (id === PORTFOLIO_ITEM.id) return PORTFOLIO_PATH
  if (id === NODE_ITEM.id) return NODE_ITEM.to
  return `/wallet?tab=${id}`
}

// The group a given tab id belongs to (used by SectionIconNav to show siblings).
// Returns null for tabs that are not part of the menu (account/membership/etc.).
export function groupForTab(tabId) {
  return NAV_GROUPS.find((group) => group.items.some((item) => item.id === tabId)) || null
}

// Chain-aware menu: drop items whose feature is absent on the active network
// (spec 055 FR-007 — a dead tab must not render anywhere, drawer or bottom bar).
// `visibility` maps item id -> boolean; ids not listed stay visible. Groups that
// end up empty disappear with their label.
export function visibleNavGroups(visibility = {}, groups = NAV_GROUPS) {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => visibility[item.id] !== false) }))
    .filter((group) => group.items.length > 0)
}
