/**
 * Spec 129 — the node console: the node that serves the edition, operated from the browser.
 *
 * Runs only against an edition build: `npm run test:e2e:classic:61` / `:63`. The stand-in node of
 * `classicEditionNode.js` serves the public namespaces only, as a stock node does; the operator
 * answers here are the shapes a real fukuii node gave (frontend/src/test/node/fukuiiFixtures.js).
 *
 * What is held here: the console needs no wallet; a namespace the listener does not serve is a
 * sentence in place and never a zero; a change is sent once, only on confirm, and a request whose
 * answer never came is never sent again.
 */
import { editionChain, openDrawer, serveEditionNode } from '../../support/classicEdition'

const CHAIN = editionChain()
const COINBASE = '0x00000000000000000000000000000000000000aa'

const OPERATOR = {
  rpc_modules: { eth: '1.0', net: '1.0', web3: '1.0', rpc: '1.0', miner: '1.0', admin: '1.0', pool: '1.0', txpool: '1.0' },
  eth_mining: true,
  eth_hashrate: '0xd2f0',
  eth_coinbase: COINBASE,
  eth_syncing: false,
  net_peerCount: '0x3',
  net_listening: true,
  web3_clientVersion: 'fukuii/v1.0.0/linux-amd64/java-25',
  miner_getStatus: { isMining: true, coinbase: COINBASE, hashRate: '0xd2f0' },
  miner_stop: true,
  miner_start: true,
  pool_status: {
    enabled: true,
    listeners: [{ addr: '127.0.0.1:8008', tls: false, dialects: ['es1', 'ethproxy'] }],
    sessions: 2,
    workers: 1,
    sharesPerMin: 12,
    draining: false,
    currentJob: null,
    soloCoinbases: { used: 1, max: 64 },
    outbox: { state: 'open', oldestSeq: '1', nextSeq: '9', healthy: true, dropped: '0' },
  },
  pool_workers: [],
  pool_foundBlocks: [],
  pool_bans: [],
}

/**
 * A node that also answers `answers` (method → result, or a function of the request). Everything
 * else goes to the stand-in, which refuses what a stock node refuses. Returns what was sent.
 */
function serveOperatorNode(answers = OPERATOR) {
  const sent = []
  const served = serveEditionNode({
    reply: (req, node) => {
      const { method, id } = req.body ?? {}
      if (method) sent.push(method)
      if (!Object.hasOwn(answers, method)) return req.reply(node.handle(req.body, req.url))
      const answer = answers[method]
      if (typeof answer === 'function') return answer(req)
      return req.reply({ jsonrpc: '2.0', id, result: answer })
    },
  })
  return { ...served, sent, count: (method) => sent.filter((m) => m === method).length }
}

const tile = (label) => cy.contains('.admin-stat-tile__label', label).closest('.admin-stat-tile')

describe(`Classic edition ${CHAIN}: the node console (spec 129)`, () => {
  beforeEach(() => {
    cy.clearLocalStorage()
  })

  it('is in the menu, opens with no wallet, and is met with no connect dialog', () => {
    const { traffic } = serveOperatorNode()
    cy.visit('/node', { autoDismissConnectModal: false })
    cy.contains('h1', 'Node console', { timeout: 60000 }).should('be.visible')
    cy.get('.connect-modal__backdrop').should('not.exist')
    tile('The node says').should('contain', 'Mining')
    tile('Peers').should('contain', '3')
    cy.contains('a', 'Mining').should('have.attr', 'href', '/node/mining')
    cy.a11yScan()

    openDrawer()
    cy.contains('.app-nav-drawer .portal-nav-item', 'Node').should('have.class', 'active')
    cy.then(() => {
      expect(traffic.outbound, 'requests to another origin').to.deep.equal([])
      expect(traffic.gateway, 'gateway requests').to.deep.equal([])
      expect(traffic.strayRpc, 'chain requests sent elsewhere').to.deep.equal([])
    })
  })

  it('a namespace the listener does not serve is a sentence in place, never a zero', () => {
    // The stock stand-in: public namespaces only.
    serveEditionNode()
    cy.visit('/node/mining')
    cy.contains('h1', 'Mining', { timeout: 60000 }).should('be.visible')
    tile('Sessions open').should('contain', 'Not served').and('not.contain', '0')
    tile('Workers').should('contain', 'Not served')
    cy.visit('/node/mining?view=workers')
    cy.contains('"pool" methods are not enabled', { timeout: 60000 }).should('be.visible')
    cy.get('table').should('not.exist')
    cy.contains('No worker has submitted a share.').should('not.exist')
  })

  it('stop mining is sent once, on confirm, and says what the node answered', () => {
    const node = serveOperatorNode()
    cy.visit('/node/mining?view=miner')
    cy.contains('button', 'Stop mining', { timeout: 60000 }).should('be.visible')
    // An app page, with its rail of sections: the launcher above has none.
    cy.a11yScan()
    cy.contains('button', 'Stop mining').click()
    cy.get('[role="dialog"]').within(() => {
      cy.focused().should('contain', 'Cancel')
      cy.contains('Disrupt').should('be.visible')
      cy.contains('.node-dialog-preview', 'Mining').should('be.visible')
    })
    cy.a11yScan({ context: '[role="dialog"]' })
    // Opening the dialog sent nothing.
    cy.then(() => expect(node.count('miner_stop')).to.equal(0))
    cy.get('[role="dialog"]').contains('button', 'Stop mining').click()
    cy.get('[role="dialog"]').contains('Done', { timeout: 30000 }).should('be.visible')
    cy.then(() => expect(node.count('miner_stop')).to.equal(1))
    cy.get('[role="dialog"]').contains('button', 'Close').click()
    cy.get('[role="dialog"]').should('not.exist')
    cy.then(() => expect(node.count('miner_stop')).to.equal(1))
  })

  it('cancel sends nothing', () => {
    const node = serveOperatorNode()
    cy.visit('/node/mining?view=miner')
    cy.contains('button', 'Stop mining', { timeout: 60000 }).click()
    cy.get('[role="dialog"]').contains('button', 'Cancel').click()
    cy.get('[role="dialog"]').should('not.exist')
    cy.then(() => expect(node.count('miner_stop')).to.equal(0))
  })

  it('a request whose answer never came is "outcome unknown", and is not sent again', () => {
    serveOperatorNode({ ...OPERATOR, miner_stop: (req) => req.destroy() })
    // Counted where the app calls `fetch`, not at the listener. The browser itself repeats a
    // request whose connection was reset before an answer, so the listener sees several
    // deliveries of the one request (six here on the first CI run). What is held is that the app
    // asked once; that every change is the same sent twice is held in actions.test.js.
    const asked = []
    cy.visit('/node/mining?view=miner', {
      onBeforeLoad(win) {
        const realFetch = win.fetch
        win.fetch = function countedFetch(input, init) {
          try {
            const { method } = JSON.parse(init?.body ?? '{}')
            if (method) asked.push(method)
          } catch {
            // not a JSON-RPC request
          }
          return realFetch.apply(this, arguments)
        }
      },
    })
    cy.contains('button', 'Stop mining', { timeout: 60000 }).click()
    cy.get('[role="dialog"]').contains('.node-dialog-preview', 'Mining').should('be.visible')
    cy.get('[role="dialog"]').contains('button', 'Stop mining').click()
    cy.get('[role="dialog"]').contains('Outcome unknown', { timeout: 30000 }).should('be.visible')
    cy.get('[role="dialog"]').contains('may have taken effect').should('be.visible')
    // The only way on is Close: nothing offers to send it again.
    cy.get('[role="dialog"] button').should('have.length', 1).and('contain', 'Close')
    cy.then(() => expect(asked.filter((method) => method === 'miner_stop')).to.have.length(1))
  })

  it('a node that refuses is quoted, and nothing is claimed', () => {
    const refusal = { code: -32052, message: 'stratum is disabled' }
    const node = serveOperatorNode({
      ...OPERATOR,
      admin_stratumDrain: (req) => req.reply({ jsonrpc: '2.0', id: req.body.id, error: refusal }),
    })
    cy.visit('/node/mining?view=stratum')
    cy.contains('button', 'Drain', { timeout: 60000 }).click()
    // Confirm is off until the state it applies to is shown.
    cy.get('[role="dialog"]').contains('.node-dialog-preview', 'Accepting connections').should('be.visible')
    cy.get('[role="dialog"]').contains('button', 'Drain').should('be.enabled').click()
    cy.get('[role="dialog"]').contains('The node refused', { timeout: 30000 }).should('be.visible')
    cy.get('[role="dialog"]').contains('stratum is disabled').should('be.visible')
    cy.then(() => expect(node.count('admin_stratumDrain')).to.equal(1))
  })

  it('read-only on this device: the confirm control is off and nothing is sent', () => {
    const node = serveOperatorNode()
    cy.visit('/node')
    cy.contains('label', 'Read-only on this device', { timeout: 60000 }).find('input').check()
    cy.visit('/node/mining?view=miner')
    cy.contains('button', 'Stop mining', { timeout: 60000 }).click()
    cy.get('[role="dialog"]').contains('button', 'Stop mining').should('be.disabled')
    cy.get('[role="dialog"]').contains('read-only on this device').should('be.visible')
    cy.then(() => expect(node.count('miner_stop')).to.equal(0))
  })

  it('a host that is not a node: the console says so and sends no command', () => {
    const sent = []
    serveEditionNode({
      reply: (req) => {
        sent.push(req.body?.method)
        req.reply({ statusCode: 405, headers: { 'content-type': 'text/html' }, body: '<!doctype html>' })
      },
    })
    cy.visit('/node/mining?view=miner')
    cy.contains('h1', 'Mining', { timeout: 60000 }).should('be.visible')
    cy.contains('does not answer node requests', { timeout: 60000 }).should('be.visible')
    cy.then(() => {
      // The chain is asked first and was not answered, so no operator request followed it.
      const operator = sent.filter((method) => /^(miner|admin|pool|txpool)_|^tools\/call$|^resources\/read$/.test(method ?? ''))
      expect(operator).to.deep.equal([])
    })
  })
})
