/**
 * Spec 128 T052 — what the edition offers completes inside the app (US1.4, FR-009): no navigation
 * off the origin, no gateway, no request to any other host.
 *
 * Runs only against an edition build: `npm run test:e2e:classic:61` / `:63`.
 * Reads and receipts come from the stand-in node, so "completes" means the app handed the wallet
 * the right transaction and reported the node's answer. Nothing here proves a contract accepts it.
 *
 * The wallet-switch consent dialog is not driven: it needs a serving origin a wallet cannot use
 * (non-loopback http), which this tier has none of. `src/test/edition/sameOriginWalletSwitch.test.jsx`
 * and `sameOriginRpc.test.jsx` cover it.
 */
import {
  connectEditionWallet,
  editionChain,
  sentTo,
  serveEditionNode,
  visitGuarded,
} from '../../support/classicEdition'
import { USC_ADDRESS } from '../../support/classicEditionNode'
import {
  MESSAGE,
  SIGNATURE,
  SIGNER_ADDRESS,
} from '../../../src/test/fixtures/signedMessages'

const CHAIN = editionChain()
const RECIPIENT = '0x2222222222222222222222222222222222222222'
const WRAPPED = {
  61: '0x1953cab0E5bFa6D4a9BaD6E05fD46C1CC6527a5a',
  63: '0x1953cab0E5bFa6D4a9BaD6E05fD46C1CC6527a5a',
}[CHAIN]
const WAGER_REGISTRY_63 = '0x3ccB144d8aa838e8d4D695867cC72e548117830C'
// createOpenWager(address,address,address,uint128,uint64,uint64,uint8,bytes32,bool,bytes32,string)
const CREATE_OPEN_WAGER = '0xf61080ce'
const TERMS = 'Blue team wins the Friday match.'

const hex = (text) => [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, '0')).join('')

describe(`Classic edition ${CHAIN}: offered actions complete in the app (spec 128)`, () => {
  let edition
  let navigations

  beforeEach(() => {
    cy.clearLocalStorage()
    navigations = []
    edition = serveEditionNode()
    connectEditionWallet()
  })

  const nothingLeft = () => {
    cy.location('origin').should('eq', edition.origin)
    cy.wrap(null).should(() => {
      expect(navigations, 'navigations off the app').to.deep.equal([])
      expect(edition.traffic.outbound, 'requests to another host').to.deep.equal([])
      expect(edition.traffic.gateway, 'gateway requests').to.deep.equal([])
      expect(edition.traffic.strayRpc, 'JSON-RPC sent anywhere else').to.deep.equal([])
    })
  }

  it('the guard records a gateway request, another host and an outbound link', () => {
    visitGuarded('/app', navigations)
    cy.get('#pay-to', { timeout: 60000 }).should('be.visible')
    cy.window().then((win) => {
      win.fetch('https://relay.fairwins.app/health').catch(() => {})
      win.fetch('/v1/status').catch(() => {})
      const anchor = win.document.createElement('a')
      anchor.href = 'https://example.invalid/'
      anchor.textContent = 'leave'
      win.document.body.appendChild(anchor)
      anchor.click()
      win.open('https://example.invalid/window')
    })
    cy.wrap(null).should(() => {
      expect(edition.traffic.outbound).to.include('https://relay.fairwins.app/health')
      expect(edition.traffic.gateway).to.have.length(1)
      expect(navigations).to.deep.equal([
        'anchor https://example.invalid/',
        'window.open https://example.invalid/window',
      ])
    })
  })

  it('sends a payment', () => {
    visitGuarded('/app', navigations)
    cy.reviewPayment({ to: RECIPIENT, amount: '5' })
    cy.get('[data-testid="pay-confirm"]').should('contain', 'You pay the ETC network fee')
    cy.get('[data-testid="pay-confirm"] .fm-btn-primary').click()
    cy.contains('Sent 5 USC to', { timeout: 30000 }).should('be.visible')
    cy.wrap(null).should(() => {
      const txs = sentTo(edition.node, USC_ADDRESS)
      expect(txs).to.have.length(1)
      // transfer(address,uint256): the recipient, then 5 USC at six decimals.
      expect(txs[0].data.toLowerCase()).to.equal(
        `0xa9059cbb${RECIPIENT.slice(2).padStart(64, '0')}${(5_000_000).toString(16).padStart(64, '0')}`,
      )
    })
    nothingLeft()
  })

  it('makes a payment request', () => {
    visitGuarded('/app?mode=request', navigations)
    cy.get('#request-amount-hero', { timeout: 60000 }).should('exist')
    cy.enterAmountViaKeypad('request-amount', '7')
    cy.get('[data-testid="request-kind"] .fm-btn-primary').contains('Request').click()
    cy.get('.address-qr-backdrop[role="dialog"]').should('be.visible').and('contain', '7')
    nothingLeft()
  })

  it('wraps the network coin', () => {
    visitGuarded('/wallet?tab=trade&view=wrap', navigations)
    cy.get('#pt-wrap-amount', { timeout: 60000 }).type('1.5')
    cy.contains('button', /^Wrap ETC$/).should('be.enabled').click()
    cy.contains('Wrapped 1.5 ETC', { timeout: 30000 }).should('be.visible')
    cy.wrap(null).should(() => {
      const txs = sentTo(edition.node, WRAPPED)
      expect(txs).to.have.length(1)
      expect(txs[0].data).to.equal('0xd0e30db0')
      expect(BigInt(txs[0].value)).to.equal(1_500_000_000_000_000_000n)
    })
    nothingLeft()
  })

  it('signs a message and checks a signature', () => {
    visitGuarded('/wallet?tab=custody', navigations)
    cy.get('#custody-verify-header', { timeout: 60000 }).click()
    // The row's button shows the verb alone; "Sign a message" is its accessible name.
    cy.get('[data-testid="custody-acc-verify"]').contains('button', /^Sign$/, { timeout: 20000 }).click()
    cy.get('form[aria-label="Sign a message"] textarea').type('I control this account.')
    cy.get('form[aria-label="Sign a message"] button[type="submit"]').click()
    cy.get('[data-testid="signed-document"]', { timeout: 20000 })
      .scrollIntoView()
      .should('be.visible')
      .and('contain', `"chainId": ${CHAIN}`)
      .and('contain', '"format": "fairwins-signed-message/1"')

    cy.get('.action-sheet--verify .action-sheet__close').click()
    cy.get('.action-sheet--verify').should('not.exist')

    cy.get('[data-testid="custody-acc-verify"]').contains('button', /^Check$/).click()
    cy.get('#verify-check-message').type(MESSAGE, { parseSpecialCharSequences: false, delay: 0 })
    cy.get('#verify-check-signature').type(SIGNATURE, { delay: 0 })
    cy.get('#verify-check-address').type(SIGNER_ADDRESS, { delay: 0 })
    cy.get('button.verify-primary').click()
    cy.get('[data-testid="verify-result"]')
      .should('have.attr', 'data-status', 'valid')
      .and('contain', SIGNER_ADDRESS)
    nothingLeft()
  })

  // Wagers exist in the edition on Mordor only; the 61 build's refusal is in spec 61.
  if (CHAIN !== 63) return

  const openWagerForm = () => {
    visitGuarded('/app?mode=wager', navigations)
    cy.get('#oc-desc', { timeout: 60000 }).should('be.visible')
    cy.enterAmountViaKeypad('oc-stake', '2')
  }

  it('counts the terms in bytes and refuses more than the network stores', () => {
    openWagerForm()
    cy.get('#oc-desc-note').should(
      'contain',
      'Your terms are encrypted, then stored permanently on the network with the wager.',
    )
    // 140 two-byte characters: 140 typed, 280 bytes, exactly the limit.
    cy.get('#oc-desc').type('é'.repeat(140), { delay: 0 })
    cy.get('#oc-desc-note').should('contain', '280 of 280 bytes used.')
    cy.contains('button', 'Create wager').should('be.enabled')
    cy.get('#oc-desc').type('a')
    cy.get('#oc-desc-note [role="status"]').should(
      'contain',
      'Terms are stored on the network here, where they are limited to 280 bytes.',
    )
    cy.contains('button', 'Create wager').should('be.disabled')
    cy.wrap(null).should(() => expect(edition.node.sent).to.have.length(0))
  })

  it('creates a wager whose terms ride in the transaction, encrypted', () => {
    openWagerForm()
    cy.get('#oc-desc').type(TERMS)
    cy.contains('button', 'Create wager').should('be.enabled').click()
    cy.contains('Open challenge created', { timeout: 60000 }).should('be.visible')
    cy.wrap(null).should(() => {
      expect(edition.node.sent).to.have.length(1)
      const [tx] = sentTo(edition.node, WAGER_REGISTRY_63)
      expect(tx.data.slice(0, 10)).to.equal(CREATE_OPEN_WAGER)
      expect(tx.data).to.contain(hex('encrypted:inline:v1:'))
      expect(tx.data).not.to.contain(hex(TERMS))
    })
    nothingLeft()
  })

  it('reports a wallet refusal and claims no success', () => {
    edition.node.state.wallet = 'refuse'
    openWagerForm()
    cy.get('#oc-desc').type(TERMS)
    cy.contains('button', 'Create wager').should('be.enabled').click()
    cy.contains('User rejected the request.', { timeout: 60000 }).should('be.visible')
    cy.contains('Open challenge created').should('not.exist')
    nothingLeft()
  })
})
