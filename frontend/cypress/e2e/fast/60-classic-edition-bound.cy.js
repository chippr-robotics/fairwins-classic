/**
 * Spec 128 T050 — an edition bundle is bound to one network (US1.1, US1.2, FR-029).
 *
 * Runs only against an edition build: `npm run test:e2e:classic:61` / `:63`.
 * Lines marked `needs claude/classic-single-network` are red until that change is present.
 */
import {
  NETWORK_NAMES,
  connectEditionWallet,
  editionChain,
  openDrawer,
  serveEditionNode,
} from '../../support/classicEdition'

const CHAIN = editionChain()
const OTHER = CHAIN === 61 ? 63 : 61
const NAME = NETWORK_NAMES[CHAIN]
const OTHER_NAME = NETWORK_NAMES[OTHER]

const assetOptionsAreThisNetwork = (atLeast, exact = false) => {
  cy.get('.uas-list [role="option"]').should(exact ? 'have.length' : 'have.length.at.least', atLeast)
  cy.get('.uas-list [role="option"]').each(($option) => {
    expect($option.text()).to.contain(NAME)
    // "Ethereum Classic" is a prefix of the Mordor name, so the word is what tells them apart.
    if (CHAIN === 61) expect($option.text()).not.to.contain('Mordor')
  })
}

describe(`Classic edition ${CHAIN}: one network (spec 128)`, () => {
  let edition

  beforeEach(() => {
    cy.clearLocalStorage()
    edition = serveEditionNode()
  })

  describe('network lists', () => {
    beforeEach(() => {
      connectEditionWallet()
    })

    it('the Network panel lists one network and offers no switch', () => {
      cy.visit('/wallet?tab=network')
      cy.get('.network-card .network-name', { timeout: 60000 }).should('contain', NAME)
      cy.get('.network-card').should('have.length', 1) // needs claude/classic-single-network
      cy.get('.network-switch-btn').should('not.exist') // needs claude/classic-single-network
    })

    it('the address book offers one network for a new contact', () => {
      cy.visit('/wallet?tab=addressbook')
      cy.contains('button', 'Add contact', { timeout: 60000 }).click()
      cy.get('#ab-net-0 option').should(($options) => {
        const values = [...$options].map((o) => o.value).filter(Boolean)
        expect(values).to.deep.equal([String(CHAIN)]) // needs claude/classic-single-network
      })
    })

    // At least ETC and USC; WETC is listed too on some builds.
    it('the pay asset picker lists this network only', () => {
      cy.visit('/app')
      cy.get('.uas-trigger', { timeout: 60000 }).first().click()
      assetOptionsAreThisNetwork(2)
    })

    it('the wrap picker lists one coin', () => {
      cy.visit('/wallet?tab=trade&view=wrap')
      cy.get('.uas-trigger', { timeout: 60000 }).first().click()
      assetOptionsAreThisNetwork(1, true)
    })

    it('a new vault can be deployed to this network only', () => {
      cy.visit('/wallet?tab=custody')
      cy.contains('button', /Vault actions/, { timeout: 60000 }).click()
      cy.contains('button', /^Create vault/).click()
      cy.get('#create-owner-1').type('0x2222222222222222222222222222222222222222')
      cy.get('.create-flow__primary').should('be.enabled').click()
      cy.get('.create-flow__primary').should('be.enabled').click()
      cy.get('[data-testid^="network-chip-"]')
        .should('have.length', 1)
        .and('have.attr', 'data-testid', `network-chip-${CHAIN}`)
    })

    it('drawer search has no entry for another network or a test mode', () => {
      cy.visit('/app')
      openDrawer()
      // The control that proves the search answers at all.
      cy.get('.app-nav-search-input').type('wrap')
      cy.get('.app-nav-drawer .portal-nav-item').should('have.length.at.least', 1)
      for (const query of ['testnet', CHAIN === 61 ? 'mordor' : 'mainnet']) {
        cy.get('.app-nav-search-input').clear().type(query)
        cy.contains('.app-nav-drawer', `No menu entries match “${query}”`).should('be.visible')
      }
    })

    it('every chain request goes to the host that served the app', () => {
      cy.visit('/app')
      cy.get('.uas-trigger', { timeout: 60000 }).should('be.visible')
      cy.wrap(edition.node.requests).should((requests) => {
        expect(requests.map((r) => r.method)).to.include('eth_chainId')
        expect(requests.length).to.be.greaterThan(1)
        for (const r of requests) expect(r.url).to.match(new RegExp(`^${edition.origin}/`))
      })
      cy.wrap(edition.traffic).should((traffic) => {
        expect(traffic.strayRpc, 'JSON-RPC sent anywhere else').to.deep.equal([])
        expect(traffic.outbound, 'requests leaving the origin').to.deep.equal([])
      })
    })
  })

  describe('a wallet or a link on another network', () => {
    // The first row needs claude/classic-single-network: today the other edition network is still
    // supported, so no banner is raised for it.
    for (const [label, networkId] of [
      [OTHER_NAME, OTHER], // needs claude/classic-single-network
      ['Ethereum mainnet', 1],
    ]) {
      it(`a wallet on ${label} is offered only a switch to ${NAME}`, () => {
        connectEditionWallet({ networkId, rejectChainSwitch: true })
        cy.visit('/app')
        cy.get('.network-error-banner', { timeout: 60000 }).should(
          'contain',
          `Please switch to ${NAME} in your wallet.`,
        )
        cy.get('.network-error-banner').find('.switch-network-button').should('have.length', 1)
      })
    }

    it(`a payment link for ${OTHER_NAME} is refused by name`, () => {
      connectEditionWallet()
      cy.visit(`/app?mode=pay&chain=${OTHER}&asset=native`)
      cy.get('[data-testid="surface-notice"]', { timeout: 60000 }) // needs claude/classic-single-network
        .should('contain', `This payment link is for ${OTHER_NAME}.`) // needs claude/classic-single-network
        .and('contain', `This app serves only ${NAME}.`) // needs claude/classic-single-network
    })
  })

  describe('the host serving the app', () => {
    // No wallet: what is on screen comes from the node alone.
    it('names the chain a wrong node is on, reads nothing from it, and can ask again', () => {
      edition.node.state.chainId = OTHER
      cy.visit('/app')
      cy.get('.node-check-notice[data-node-state="mismatch"]', { timeout: 60000 })
        // The bound build may not know the other network's name, so either form names it.
        .invoke('text')
        .should(
          'match',
          new RegExp(
            `This node is on (${OTHER_NAME}|chain ${OTHER}), this app is built for ${NAME}\\. Nothing is read from it\\.`,
          ),
        )
      cy.wrap(edition.node.requests).should((requests) => {
        expect(requests.length).to.be.greaterThan(0)
        expect([...new Set(requests.map((r) => r.method))]).to.deep.equal(['eth_chainId'])
      })
      cy.then(() => {
        edition.node.state.chainId = CHAIN
      })
      cy.contains('.node-check-notice button', 'Try again').click()
      cy.get('.node-check-notice').should('not.exist')
    })

    it('says so when the host does not answer chain requests', () => {
      let isNode = false
      const staticHost = serveEditionNode({
        reply: (req, node) => {
          if (isNode) req.reply(node.handle(req.body, req.url))
          else req.reply({ statusCode: 405, headers: { 'content-type': 'text/html' }, body: '<!doctype html>' })
        },
      })
      cy.visit('/app')
      cy.get('.node-check-notice[data-node-state="not-rpc"]', { timeout: 60000 }).should(
        'contain',
        'This copy of the app is served by a host that does not answer chain requests.',
      )
      cy.then(() => {
        isNode = true
        expect(staticHost.traffic.outbound).to.deep.equal([])
      })
      cy.contains('.node-check-notice button', 'Try again').click()
      cy.get('.node-check-notice').should('not.exist')
    })
  })
})
