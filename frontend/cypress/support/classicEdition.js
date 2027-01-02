/**
 * Spec 128 — shared setup for the `*-classic-edition-*` specs.
 *
 * They run against an edition build (`VITE_TENANT_ID=classic`, `VITE_NETWORK_ID` 61 or 63,
 * `same-origin` RPC, no relayer URL), so the only host the app may talk to is the one that served
 * it. Chain reads are answered by `classicEditionNode.js` at the serving origin; every request to
 * any other origin, and every gateway (`/v1/`) path, is recorded and refused.
 */
import { createClassicNode } from './classicEditionNode'

export const NETWORK_NAMES = { 61: 'Ethereum Classic', 63: 'Ethereum Classic Mordor' }
export const MEMBER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

export function editionChain() {
  const id = Number(Cypress.env('EDITION_CHAIN_ID'))
  // Thrown, never skipped: a leg that forgot the variable must be red, not empty.
  if (!NETWORK_NAMES[id]) {
    throw new Error('Set CYPRESS_EDITION_CHAIN_ID to 61 or 63, matching the build being served.')
  }
  return id
}

export const appOrigin = () => new URL(Cypress.config('baseUrl')).origin

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Serve the chain at the app's own origin and record everything that tries to go elsewhere.
 * `reply(req)` may answer a node request itself (a host that is not a node).
 */
export function serveEditionNode({ chain = editionChain(), wallet = 'accept', reply } = {}) {
  const origin = appOrigin()
  const node = createClassicNode({ chainId: chain, wallet })
  const traffic = { outbound: [], gateway: [], strayRpc: [] }
  const root = new RegExp(`^${escapeRe(origin)}/(\\?.*)?$`)

  cy.intercept({ method: 'POST', url: /.*/ }, (req) => {
    if (req.body?.jsonrpc || Array.isArray(req.body)) {
      if (!root.test(req.url)) traffic.strayRpc.push(req.url)
    }
  })
  cy.intercept({ url: new RegExp(`^https?://(?!${escapeRe(new URL(origin).host)}/)`) }, (req) => {
    traffic.outbound.push(req.url)
    req.reply({ statusCode: 503, body: '' })
  })
  cy.intercept({ pathname: /^\/v1\// }, (req) => {
    traffic.gateway.push(req.url)
    req.reply({ statusCode: 404, body: '' })
  })
  cy.intercept({ method: 'POST', url: root }, (req) => {
    if (reply) reply(req, node)
    else req.reply(node.handle(req.body, req.url))
  })

  return { node, traffic, origin }
}

/** An injected wallet on the edition's network, its node being the serving origin. */
export function connectEditionWallet({ chain = editionChain(), networkId = chain, ...rest } = {}) {
  cy.mockWeb3Provider({
    account: MEMBER,
    preAuthorized: true,
    networkId,
    rpcUrl: `${appOrigin()}/`,
    ...rest,
  })
}

/**
 * Visit with outbound navigation blocked: `window.open` opens nothing and is recorded, and a click
 * on an anchor that leaves the origin is cancelled and recorded.
 */
export function visitGuarded(path, navigations) {
  cy.visit(path, {
    onBeforeLoad(win) {
      win.open = (url) => {
        navigations.push(`window.open ${url}`)
        return null
      }
      win.document.addEventListener(
        'click',
        (event) => {
          const anchor = event.target.closest?.('a[href]')
          if (!anchor) return
          const url = new URL(anchor.getAttribute('href'), win.location.href)
          if (url.origin === win.location.origin) return
          event.preventDefault()
          navigations.push(`anchor ${url.href}`)
        },
        true,
      )
    },
  })
}

export function openDrawer() {
  cy.get('.header-logo', { timeout: 60000 }).click()
  cy.get('.app-nav-drawer').should('be.visible')
}

/** `{ to, data, value }` of every transaction the node was handed. */
export const sentTo = (node, address) =>
  node.sent.filter((tx) => tx.to?.toLowerCase() === address.toLowerCase())
