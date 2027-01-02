/**
 * Spec 128 T051 — what the edition does not offer says so everywhere: menu, drawer search, Trade
 * tabs and deep links (US1.3, FR-004..FR-008). Never a broken screen.
 *
 * Runs only against an edition build: `npm run test:e2e:classic:61` / `:63`.
 * The two networks offer different things, so each build is held to its own table.
 */
import {
  connectEditionWallet,
  editionChain,
  openDrawer,
  serveEditionNode,
} from '../../support/classicEdition'

const CHAIN = editionChain()

const NOT_IN_EDITION = 'The page you asked for is not part of this edition.'
const NOT_ON_NETWORK = 'The page you asked for is not available on this network.'
const POOL = '0x1111111111111111111111111111111111111111'

const EXPECTED = {
  61: {
    // 'Node' is the node console (spec 129): this build is served by a node.
    menu: ['Payments', 'Accounts', 'Node', 'Trade', 'Protect', 'Address Book', 'Recovery', 'Reporting'],
    tradeTabs: ['Swap', 'Wrap'],
    absentQueries: [
      'pool', 'funding', 'predict', 'polymarket', 'bitcoin', 'earn', 'morpho', 'bridge', 'perps',
      'member', 'token mint', 'opensea', 'stake', 'hashprice',
    ],
    links: [
      ['/wallet?tab=earn', NOT_IN_EDITION],
      ['/wallet?tab=predict', NOT_IN_EDITION],
      ['/wallet?tab=collectibles', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=bridge', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=perps', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=hashprice', NOT_ON_NETWORK],
      ['/wallet?tab=membership', NOT_ON_NETWORK],
      ['/wallet?tab=apps', NOT_ON_NETWORK],
      [`/pools/${POOL}`, NOT_ON_NETWORK],
      [`/fund/${POOL}`, NOT_ON_NETWORK],
      ['/apps/token-mint', NOT_ON_NETWORK],
      ['/vouchers', NOT_ON_NETWORK],
      ['/friend-market/accept', NOT_ON_NETWORK],
      ['/app?mode=wager', NOT_ON_NETWORK],
      ['/wagers', NOT_ON_NETWORK],
    ],
    offered: ['/wallet?tab=trade&view=wrap', '/wallet?tab=trade&view=swap'],
  },
  63: {
    menu: [
      'Payments', 'Accounts', 'Apps', 'Node', 'Trade', 'Protect', 'Address Book', 'Recovery', 'Reporting',
    ],
    tradeTabs: ['Wrap', 'Hashprice'],
    absentQueries: [
      'predict', 'polymarket', 'bitcoin', 'earn', 'morpho', 'bridge', 'perps', 'opensea', 'funding',
    ],
    links: [
      ['/wallet?tab=earn', NOT_IN_EDITION],
      ['/wallet?tab=predict', NOT_IN_EDITION],
      ['/wallet?tab=collectibles', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=bridge', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=perps', NOT_IN_EDITION],
      ['/wallet?tab=trade&view=swap', NOT_ON_NETWORK],
      [`/fund/${POOL}`, NOT_ON_NETWORK],
    ],
    offered: ['/wallet?tab=trade&view=wrap', '/wallet?tab=membership', '/app?mode=wager'],
  },
}[CHAIN]

describe(`Classic edition ${CHAIN}: what is absent says so (spec 128)`, () => {
  beforeEach(() => {
    cy.clearLocalStorage()
    serveEditionNode()
    connectEditionWallet()
  })

  it('the menu lists exactly what this build offers', () => {
    cy.visit('/app')
    openDrawer()
    // A folded section's items are unmounted, so open Tools before counting.
    cy.get('.app-nav-drawer [aria-label="Tools section"]').then(($toggle) => {
      if ($toggle.attr('aria-expanded') !== 'true') cy.wrap($toggle).click()
    })
    cy.get('.app-nav-drawer .portal-nav-item').should(($items) => {
      const labels = [...$items].map((item) => item.innerText.trim())
      expect(labels).to.deep.equal(EXPECTED.menu)
    })
  })

  it('drawer search finds nothing absent', () => {
    cy.visit('/app')
    openDrawer()
    cy.get('.app-nav-search-input').type('wrap')
    cy.get('.app-nav-drawer .portal-nav-item').should('have.length.at.least', 1)
    for (const query of EXPECTED.absentQueries) {
      cy.get('.app-nav-search-input').clear().type(query)
      cy.contains('.app-nav-drawer', `No menu entries match “${query}”`).should('be.visible')
      cy.get('.app-nav-drawer .portal-nav-item').should('not.exist')
    }
  })

  it('Trade shows only the tabs this network has', () => {
    cy.visit('/wallet?tab=trade')
    cy.get('[role="tablist"] .section-tab', { timeout: 60000 }).should(($tabs) => {
      expect([...$tabs].map((tab) => tab.innerText.trim())).to.deep.equal(EXPECTED.tradeTabs)
    })
  })

  for (const [link, notice] of EXPECTED.links) {
    it(`${link} says it is not here and leaves a working screen`, () => {
      cy.visit(link)
      cy.get('[data-testid="surface-notice"]', { timeout: 60000 })
        .should('contain', 'Not available here')
        .and('contain', notice)
      cy.location('pathname').should('eq', '/app')
      // The send form is there to use: a notice over an error screen would not have it.
      cy.get('#pay-to').should('be.visible')
    })
  }

  // The control: a notice on every page would pass all of the above.
  for (const link of EXPECTED.offered) {
    it(`${link} is offered and carries no such notice`, () => {
      cy.visit(link)
      cy.get('.header-logo', { timeout: 60000 }).should('be.visible')
      const url = new URL(link, 'http://edition.invalid')
      cy.location('search').should('eq', url.search)
      cy.location('pathname').should('eq', url.pathname)
      cy.get('[data-testid="surface-notice"]').should('not.exist')
    })
  }
})
