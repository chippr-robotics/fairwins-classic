/**
 * The node console's apps and their views (spec 129). Pure data: the launcher's tiles, each
 * app's rail, the route and the menu search all read this, and nothing else decides what exists.
 *
 * These are FIRST-PARTY screens bundled with the app, like the admin mini-apps (spec 093), and
 * not registry packages (spec 073): a package is third-party code, and the console sends
 * requests that start a miner. They are a family of their own, outside `adminApps.js`, because
 * the authority is different: an admin app is gated by a role a contract holds; these are
 * gated by nothing in this app. The NODE decides what it serves, and says so per request.
 *
 * A view is listed whether or not the node serves what it needs. A view whose namespace is off
 * says so in place; it does not disappear, because "this node does not serve `pool`" is what
 * the operator came to find out.
 */
const view = (id, label, icon, namespaces) => Object.freeze({ id, label, icon, namespaces: Object.freeze(namespaces) })

export const NODE_CONSOLE_PATH = '/node'
export const DASHBOARD_VIEW_ID = 'dashboard'

export const NODE_APPS = Object.freeze([
  Object.freeze({
    id: 'mining',
    name: 'Mining',
    icon: 'coin',
    blurb: "The node's own miner and its stratum service: what is mining, to which address, and who is connected.",
    views: Object.freeze([
      view('miner', 'Miner', 'power', ['eth', 'miner', 'mcp']),
      view('stratum', 'Stratum', 'broadcast', ['pool', 'admin']),
      view('workers', 'Workers', 'users', ['pool']),
      view('blocks', 'Found blocks', 'layers', ['pool']),
      view('bans', 'Bans', 'ban', ['pool', 'admin']),
      view('miners', 'Managed miners', 'sliders', ['mcp']),
    ]),
  }),
  Object.freeze({
    id: 'node',
    name: 'Node',
    icon: 'broadcast',
    blurb: 'The node serving this app: its health, the chain it follows, its peers, its transaction pool and its log.',
    views: Object.freeze([
      view('chain', 'Chain', 'layers', ['eth', 'mcp']),
      view('peers', 'Peers', 'users', ['admin', 'mcp']),
      view('mempool', 'Mempool', 'list', ['txpool']),
      view('logs', 'Logs', 'table', ['mcp', 'admin']),
      view('system', 'System', 'settings', ['mcp', 'admin']),
    ]),
  }),
])

export function nodeAppById(id) {
  return NODE_APPS.find((app) => app.id === id) ?? null
}

export const nodeAppPath = (appId, viewId) =>
  `${NODE_CONSOLE_PATH}/${appId}${viewId && viewId !== DASHBOARD_VIEW_ID ? `?view=${viewId}` : ''}`
