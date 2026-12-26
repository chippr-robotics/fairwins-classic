// =============================================================================
// bitcoin-receive.cy.js
// Account-native tier — spec 061, Bitcoin receive addresses.
//
// Issue #1243. Bitcoin keys derive CLIENT-SIDE from the spec-041 passkey master
// seed, which is why these are not no-chain tests: there is no Bitcoin wallet
// at all without a PRF-capable passkey, and `useBitcoinWallet` says so in as
// many words rather than pretending. The virtual authenticator is therefore not
// scaffolding around the test — it IS the wallet.
//
// Nothing here touches Bitcoin. Address derivation, the issued-address ledger
// and the rotation cursor are local; the gateway (balances, UTXOs, fees) is
// pointed at a dead port by `dev:fast`, which is the honest degraded world and
// the one these assertions are made in.
// =============================================================================

import {
  addVirtualAuthenticator as addAuthenticator,
  choosePasskey,
  expectConnected,
  isChromium,
  resetAuthenticators,
} from '../../support/webauthn'

/** Sign in with a PRF-capable passkey and open the Bitcoin receive surface. */
function openBitcoinReceive() {
  // PRF is what the Bitcoin seed derives from — an authenticator without it produces the honest
  // "unavailable" state instead, which is a different test.
  addAuthenticator({ prf: true })
  cy.visit('/fairwins')
  cy.contains('button', /connect wallet/i).click()
  choosePasskey()
  expectConnected()

  cy.visit('/wallet?tab=settings')
  cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
  cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
}

/** The address currently shown on the receive surface. */
function shownAddress() {
  return cy.get('.address-qr-address--bitcoin', { timeout: 20000 }).invoke('text').then((t) => t.trim())
}

/**
 * Wait for the surface to show an address other than `prev`, then yield it.
 *
 * `.invoke('text')` reads once and does not retry, so a bare read after a click samples whatever
 * was on screen at that instant — usually the OLD address, because issuing the next one is a
 * state update. Retrying on the assertion is what makes the read wait for the thing it is about.
 */
function addressAfterChange(prev) {
  cy.get('.address-qr-address--bitcoin', { timeout: 20000 }).should(($el) => {
    expect($el.text().trim(), 'the surface issued a different address').to.not.equal(prev)
  })
  return shownAddress()
}

;(isChromium ? describe : describe.skip)('Bitcoin receive (spec 061)', () => {
  beforeEach(function () {
    if (!Cypress.env('PASSKEY_ENABLED')) this.skip()
    cy.clearCookies()
    cy.clearLocalStorage()
    // Chrome allows ONE internal authenticator per environment, and a spec that leaves its device
    // plugged in breaks the next one from the outside. Reset before the first add.
    resetAuthenticators()
  })

  it('[BTC-01] bitcoin.receive-address-rotates — a fresh address is issued, and the old one is never reissued', () => {
    /*
     * FR-004…FR-007, and the reason the cursor is monotonic rather than a pointer into a list.
     *
     * A receive address that comes back around is an address a member may already have handed to
     * somebody, printed on an invoice, or given to an exchange for a withdrawal. Reissuing it
     * merges two payments the member believes are separate, and — worse — links them publicly to
     * each other, which is the one privacy property a fresh address per payment exists to give.
     *
     * So this is not "the button changes the text". It is that every address the surface has ever
     * shown stays spent, for the life of the wallet.
     */
    openBitcoinReceive()

    // Locked first: the wallet exists only once the passkey has derived it, and the surface says
    // so rather than showing a placeholder address.
    cy.contains(/your bitcoin wallet is locked/i, { timeout: 20000 }).should('be.visible')
    cy.contains('button', /unlock with your passkey/i).click()

    shownAddress().as('first')
    cy.get('@first').should((a) => {
      // A real bech32 mainnet address, not a placeholder. `bc1q` is BIP84 (the default type).
      expect(a, 'a derived segwit address is shown').to.match(/^bc1q[0-9a-z]{20,}$/)
    })

    const seen = new Set()
    cy.get('@first').then((a) => seen.add(a))

    /*
     * Rotate several times. Once would prove the button does something; the point is that the
     * sequence never repeats, so it is checked as a set.
     */
    let previous = null
    cy.get('@first').then((a) => { previous = a })
    for (let i = 0; i < 4; i += 1) {
      cy.contains('button', /^New address$/).click()
      cy.then(() => addressAfterChange(previous).then((a) => {
        expect(a, `rotation ${i + 1} produced a bech32 address`).to.match(/^bc1q[0-9a-z]{20,}$/)
        // The set catches the case the change-wait cannot: a repeat of an EARLIER address rather
        // than the immediately previous one, which is what a wrapped cursor would produce.
        expect(seen.has(a), `rotation ${i + 1} reissued an address already shown: ${a}`).to.equal(false)
        seen.add(a)
        previous = a
      }))
    }

    cy.then(() => {
      expect(seen.size, 'five distinct addresses were issued').to.equal(5)
    })

    /*
     * THE CURSOR NEVER DECREASES — across a reload, and across a re-unlock.
     *
     * This is the assertion that separates a rotating counter from a rotating VIEW. Derivation is
     * deterministic from the seed, so a cursor that reset on reload would hand out address 0
     * again on the next visit, and every earlier address with it.
     */
    cy.reload()
    cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
    cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()

    shownAddress().then((a) => {
      expect(seen.has(a), `after a reload the wallet reissued ${a}`).to.equal(false)
    })
  })

  it('[BTC-02] bitcoin.receive-address-rotates — the address type is the member\'s choice, and each type has its own run', () => {
    /*
     * BIP84 (segwit, `bc1q…`) and BIP86 (taproot, `bc1p…`) are separate derivation paths with
     * separate cursors, because they are separate address families — switching type must not
     * rewind either one. The prefixes are the visible proof the app used the path it said it did.
     */
    openBitcoinReceive()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()

    cy.get('.address-qr-address--bitcoin', { timeout: 20000 }).should(($el) =>
      expect($el.text().trim()).to.match(/^bc1q/),
    )
    shownAddress().then((segwit) => {
      cy.get('input[name="btc-address-type"][value="taproot"]').check({ force: true })
      cy.get('.address-qr-address--bitcoin', { timeout: 20000 }).should(($el) =>
        expect($el.text().trim(), 'taproot derives a BIP86 address').to.match(/^bc1p/),
      )

      // Back to segwit: the member returns to their own run, and never to an address already used.
      cy.get('input[name="btc-address-type"][value="segwit"]').check({ force: true })
      cy.get('.address-qr-address--bitcoin', { timeout: 20000 }).should(($el) =>
        expect($el.text().trim()).to.match(/^bc1q/),
      )
      cy.contains('button', /^New address$/).click()
      addressAfterChange(segwit).then((next) => {
        expect(next, 'switching type and back did not rewind the segwit cursor').to.not.equal(segwit)
      })
    })
  })

  it('[BTC-04] bitcoin.missing-seed — a browser without the key says so, and never opens a different wallet', () => {
    /*
     * B-038. The seed is random and its wrapped copy lives in this browser's storage. When the copy
     * was missing the app made a new seed, which is a new and empty Bitcoin wallet shown as if it
     * were the member's own. Losing the copy must cost an explanation, never a second wallet.
     */
    const SEEDS = 'fairwins.passkey.wrappedSeeds.v1'
    const LEDGER = 'fairwins.bitcoin.ledger.v1'
    openBitcoinReceive()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    shownAddress().as('original')

    // Same member, same passkey, storage as another browser would have it.
    let saved
    cy.window().then((win) => {
      saved = win.localStorage.getItem(SEEDS)
      expect(saved, 'the wrapped seed was stored').to.be.a('string')
      win.localStorage.removeItem(SEEDS)
      win.localStorage.removeItem(LEDGER)
      win.sessionStorage.clear()
    })
    const reopen = () => {
      cy.reload()
      cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
      cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
      cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    }
    reopen()
    cy.contains(/encryption key/i, { timeout: 20000 }).should('be.visible')
    cy.get('.address-qr-address--bitcoin').should('not.exist')
    cy.window().then((win) => {
      expect(win.localStorage.getItem(SEEDS), 'no second seed was written').to.equal(null)
    })

    // With the original copy back, the original wallet opens: the refusal was about the copy.
    cy.window().then((win) => win.localStorage.setItem(SEEDS, saved))
    reopen()
    // Its ledger was cleared, so the same seed issues its first address again.
    cy.get('@original').then((original) => shownAddress().should('equal', original))
  })

  it('[BTC-05] bitcoin.restore-from-phrase — the written-down key brings back the same Bitcoin wallet', () => {
    /*
     * B-041. The authenticator stays the SAME and only storage is cleared: that is a synced passkey
     * on a new device. The words are compared and typed, never logged: `log: false` keeps them out
     * of the runner's command log, which is uploaded with a failed run.
     */
    openBitcoinReceive()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    shownAddress().as('original')

    const card = () => cy.get('#encryption-phrase-region', { timeout: 40000 }).should('be.visible')
    let phrase
    cy.visit('/wallet?tab=security#encryption-phrase')
    card()
    cy.contains('button', /show my phrase/i).click()
    cy.contains('button', /show with my passkey/i).click()
    cy.get('.encryption-phrase__words li', { timeout: 20000 }).should('have.length', 28)
    cy.get('.encryption-phrase__words li', { log: false }).then(($li) => {
      phrase = [...$li].map((li) => li.textContent).join(' ')
    })
    cy.contains('button', /i wrote it down/i).click()

    cy.window().then((win) => {
      win.localStorage.removeItem('fairwins.passkey.wrappedSeeds.v1')
      win.localStorage.removeItem('fairwins.bitcoin.ledger.v1')
      win.sessionStorage.clear()
    })

    // Visiting the URL we are already on is only a hash change and keeps the page, with its keys in
    // memory. A reload is what a new device would be.
    cy.reload()
    card()
    cy.contains('button', /restore from a phrase/i).click()
    cy.get('#encryption-phrase-input').then(($input) => cy.wrap($input, { log: false }).type(phrase, { log: false, delay: 0 }))
    cy.contains('button', /check these words/i).click()
    // The checks are bounded at 10 s each and run together. Any of their answers lets a restore go on.
    cy.contains('button', /restore (with my passkey|it anyway)/i, { timeout: 20000 }).click()
    cy.contains(/this browser now uses this key/i, { timeout: 20000 }).should('be.visible')
    cy.contains('[role="dialog"] button', /^done$/i).click()

    cy.visit('/wallet?tab=settings')
    cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
    cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    // Its ledger was cleared, so the same key issues its first address again.
    cy.get('@original').then((original) => shownAddress().should('equal', original))
  })

  it('[BTC-06] bitcoin.switch-key — switching keys shows the other wallet, and switching back returns the first one', () => {
    /*
     * B-042. Two keys saved for one passkey is what a member has after using two devices. The second
     * one comes from a phrase made here: the first copy is set aside, the account gets a second key,
     * then the first is restored from its words. As in BTC-05 the words are never logged.
     */
    const SEEDS = 'fairwins.passkey.wrappedSeeds.v1'
    const LEDGER = 'fairwins.bitcoin.ledger.v1'
    const HELD = 'fairwins.passkey.heldSeeds.v1'
    const openWallet = () => {
      cy.visit('/wallet?tab=settings')
      cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
      cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
      cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
      return shownAddress()
    }
    const openCard = () => {
      cy.visit('/wallet?tab=security#encryption-phrase')
      cy.get('#encryption-phrase-region', { timeout: 40000 }).should('be.visible')
    }
    const switchKey = () => {
      cy.contains('.encryption-phrase__keys button', /^switch$/i, { timeout: 20000 }).click()
      cy.contains('button', /check both with my passkey/i).click()
      // Bounded at 10 s each and run together. No answer of theirs stops a switch.
      cy.contains(/nothing has changed yet/i, { timeout: 20000 }).should('be.visible')
      // This tier has no bundler, so no key can be registered. The member is told before the switch.
      cy.contains(/this switch cannot be registered now/i).scrollIntoView().should('be.visible')
      cy.contains(/may still open the earlier key and its bitcoin wallet, without a warning/i).should('exist')
      cy.contains('button', /^switch this browser only$/i).click()
      cy.contains(/this browser now uses key/i, { timeout: 20000 }).should('contain.text', 'It is not registered')
      cy.contains('[role="dialog"] button', /^done$/i).click()
    }

    openBitcoinReceive()
    cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    shownAddress().as('first')

    let phrase
    openCard()
    cy.contains('button', /show my phrase/i).click()
    cy.contains('button', /show with my passkey/i).click()
    cy.get('.encryption-phrase__words li', { timeout: 20000 }).should('have.length', 28)
    cy.get('.encryption-phrase__words li', { log: false }).then(($li) => {
      phrase = [...$li].map((li) => li.textContent).join(' ')
    })
    cy.contains('button', /i wrote it down/i).click()

    // An account made moments ago in this tab gets a key without being asked. Saying that again, with
    // the first copy gone, is how this account comes by a second one.
    cy.window().then((win) => {
      const [holder] = Object.keys(JSON.parse(win.localStorage.getItem(SEEDS)))
      const cut = holder.indexOf(':')
      win.localStorage.removeItem(SEEDS)
      win.localStorage.removeItem(LEDGER)
      win.sessionStorage.setItem(
        'fairwins.passkey.newAccount.v1',
        JSON.stringify({ account: holder.slice(0, cut), credentialId: holder.slice(cut + 1), at: Date.now() })
      )
    })
    openWallet().as('second')
    cy.get('@first').then((first) => cy.get('@second').should('not.equal', first))

    openCard()
    cy.contains('button', /restore from a phrase/i).click()
    cy.get('#encryption-phrase-input').then(($input) => cy.wrap($input, { log: false }).type(phrase, { log: false, delay: 0 }))
    cy.contains('button', /check these words/i).click()
    cy.contains('button', /restore (with my passkey|it anyway)/i, { timeout: 20000 }).click()
    cy.contains(/already uses a different encryption key/i, { timeout: 20000 }).should('be.visible')
    cy.contains('[role="dialog"] button', /^done$/i).click()

    switchKey()
    cy.window().then((win) => {
      const [saved] = Object.values(JSON.parse(win.localStorage.getItem(HELD)))
      expect(saved, 'both keys are still saved').to.have.length(2)
    })
    // The ledger was cleared before the second wallet opened, so the first key issues its first address again.
    openWallet().then((address) => cy.get('@first').should('equal', address))

    openCard()
    switchKey()
    // Its ledger was kept, so this wallet goes on where it was instead of reissuing an address.
    openWallet().then((address) => {
      expect(address).to.match(/^bc1q/)
      cy.get('@second').should('not.equal', address)
      cy.get('@first').should('not.equal', address)
    })
  })

  describe('an account whose passkey makes its encryption key (B-040)', () => {
    const SEEDS = 'fairwins.passkey.wrappedSeeds.v1'
    const word = (hex) => hex.padStart(64, '0')
    const bytes = (hex) => `0x${word('20')}${word((hex.length / 2).toString(16))}${hex}`

    /** Every network answers: this account registered `key` (hex, '' for none) and has no backup. */
    function chainsAnswer(key) {
      cy.intercept({ method: 'POST', url: /^https:\/\// }, (req) => {
        const one = ({ method, id, params }) => {
          const data = String(params?.[0]?.data ?? '')
          const reads = { '0x857cdbb8': bytes(key), '0x6bd15a9f': bytes('') } // getPublicKey, getPointer
          const answers = { eth_chainId: '0x89', eth_blockNumber: '0x20', eth_getCode: '0x', eth_getBalance: '0x0' }
          const call = reads[data.slice(0, 10)] ?? `0x${word('0')}`
          return { jsonrpc: '2.0', id, result: method === 'eth_call' ? call : (answers[method] ?? '0x0') }
        }
        const rpc = Array.isArray(req.body) ? req.body : [req.body]
        if (!rpc[0]?.jsonrpc) return req.reply({ statusCode: 503, body: '' })
        return req.reply({ statusCode: 200, body: Array.isArray(req.body) ? rpc.map(one) : one(req.body) })
      })
    }

    function openWallet() {
      cy.visit('/wallet?tab=settings')
      cy.get('#wallet-display-header', { timeout: 40000 }).should('exist').click()
      cy.contains('button', /receive bitcoin/i, { timeout: 20000 }).click()
      cy.contains('button', /unlock with your passkey/i, { timeout: 20000 }).click()
    }

    /** The same passkey, storage as another device would have it. */
    function becomeAnotherDevice() {
      cy.window().then((win) => {
        for (const key of [SEEDS, 'fairwins.passkey.heldSeeds.v1', 'fairwins.bitcoin.ledger.v1']) win.localStorage.removeItem(key)
        win.sessionStorage.clear()
      })
    }

    function expectNoWallet() {
      cy.get('.address-qr-address--bitcoin').should('not.exist')
      cy.window().then((win) => expect(win.localStorage.getItem(SEEDS), 'no key was taken into use').to.equal(null))
    }

    beforeEach(() => {
      // Off in every build (`config/passkeyMakesKey.js`). A dev server reads this instead.
      cy.on('window:before:load', (win) => {
        win.__fwPasskeyMakesKey__ = true
      })
      chainsAnswer('')
      addAuthenticator({ prf: true })
      cy.visit('/fairwins')
      cy.contains('button', /connect wallet/i).click()
      choosePasskey()
      expectConnected()
      openWallet()
      shownAddress().as('original')
      becomeAnotherDevice()
    })

    it('[BTC-07] bitcoin.passkey-makes-key — another device asks first, and then opens the same wallet', () => {
      openWallet()
      cy.contains(/nothing this account has published shows/i, { timeout: 20000 }).should('be.visible')
      expectNoWallet()

      cy.visit('/wallet?tab=security#encryption-key')
      cy.get('#encryption-key-region', { timeout: 40000 }).should('be.visible')
      cy.contains('button', /register encryption key/i).click()
      cy.contains('[role="dialog"]', /if you switched to another key on a different device/i, { timeout: 20000 }).should('be.visible')
      expectNoWallet()
      cy.contains('button', /use my passkey.s key/i).click()
      // There is no bundler here, so the registration itself fails. The key is made before that.
      cy.window({ timeout: 30000 }).should((win) => expect(win.localStorage.getItem(SEEDS)).to.be.a('string'))

      openWallet()
      cy.get('@original').then((original) => shownAddress().should('equal', original))
    })

    it('[BTC-08] bitcoin.passkey-makes-key — a different registered key stops it, until the member decides', () => {
      chainsAnswer('11'.repeat(32))
      openWallet()
      cy.contains(/we found another encryption key for this account/i, { timeout: 30000 }).should('be.visible')
      expectNoWallet()

      cy.visit('/wallet?tab=security#encryption-phrase')
      cy.get('#encryption-phrase-region', { timeout: 40000 }).should('be.visible')
      cy.contains(/no key is in use here yet/i).should('exist')
      cy.contains('.encryption-phrase__keys button', /^switch$/i).click()
      cy.contains('button', /check it with my passkey/i).click()
      cy.contains(/nothing has changed yet/i, { timeout: 20000 }).should('be.visible')
      cy.contains(/it is not the encryption key registered on/i).should('exist')
      cy.contains(/stays registered\. other members keep locking private terms/i).should('exist')
      cy.contains('button', /^switch this browser only$/i).click()
      cy.contains(/this browser now uses key/i, { timeout: 20000 }).should('contain.text', 'It is not registered')

      // The card goes on saying it after a reload.
      cy.reload()
      cy.contains('[role="group"][aria-label="Registered key"]', /another encryption key is registered for your account/i, {
        timeout: 40000,
      }).should('exist')

      // The wallet the member chose opens, and not silently: another key is the registered one.
      openWallet()
      cy.get('@original').then((original) => shownAddress().should('equal', original))
      cy.contains(/this browser still uses key/i, { timeout: 30000 }).should('exist')
    })
  })
})
