import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  appIpfsGateway,
  appIpfsUploadEndpoint,
  ipfsReadGateway,
  ipfsReadsOff,
  ipfsUploadEndpoint,
} from '../../config/externalServices'
import { AUTH_MODES, redactRpcUrl } from '../../lib/network/endpointStore'
import {
  GATEWAY_MODES,
  UPLOAD_API_TYPES,
  UPLOAD_MODES,
  ipfsSettingsRevision,
  loadIpfsSettings,
  saveIpfsGateway,
  saveIpfsUpload,
  subscribeIpfsSettings,
  validateGatewayEntry,
  validateUploadEntry,
} from '../../lib/network/ipfsSettingsStore'
import { probeIpfsGateway, probeIpfsUpload } from '../../lib/network/ipfsProbe'
import './IpfsSettings.css'

// The menu is built once, from the setting as it was when the app loaded.
const readsOffAtLoad = ipfsReadsOff()

/** An address as it may be shown. A path is on the app's own origin. */
const shown = (url) => (url.startsWith('/') ? 'this app’s own address' : redactRpcUrl(url))

/**
 * Whether a member-named address answers, asked when this is shown and when the address changes.
 * The app's own default is not asked until the member presses Test.
 */
function useReach(target, probe) {
  const [reach, setReach] = useState({ key: '', result: null })
  const key = target ? JSON.stringify(target) : ''
  useEffect(() => {
    if (!key) return undefined
    let live = true
    probe(JSON.parse(key)).then((result) => {
      if (live) setReach({ key, result })
    })
    return () => {
      live = false
    }
  }, [key, probe])
  if (!key) return null
  return reach.key === key ? reach.result : 'checking'
}

function ReachChip({ off, reach }) {
  if (off) return <span className="ipfs-chip">{off}</span>
  if (reach === null) return <span className="ipfs-chip">Not tested</span>
  if (reach === 'checking') return <span className="ipfs-chip">Checking…</span>
  if (reach.ok) {
    return <span className="ipfs-chip ok">{reach.code === 'unverified' ? 'Answers, uploads untested' : 'Answering'}</span>
  }
  return <span className="ipfs-chip failed">{reach.code === 'denied' ? 'Refused' : 'Not answering'}</span>
}

function Choice({ name, value, current, onChange, children }) {
  return (
    <label className="ipfs-choice">
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} />
      <span>{children}</span>
    </label>
  )
}

function Field({ id, label, error, hint, children }) {
  return (
    <div className="network-endpoint-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="network-endpoint-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="network-endpoint-error" id={`${id}-error`} role="alert">{error}</p>}
    </div>
  )
}

const inputProps = (id, error, hinted) => ({
  id,
  autoComplete: 'off',
  spellCheck: 'false',
  'aria-invalid': error ? 'true' : undefined,
  'aria-describedby': error ? `${id}-error` : hinted ? `${id}-hint` : undefined,
})

function Outcome({ outcome }) {
  if (!outcome) return null
  return (
    <>
      {outcome.result && (
        <p className={`network-endpoint-probe ${outcome.result.ok ? 'ok' : 'failed'}`} role="status">
          {outcome.result.message}
        </p>
      )}
      {outcome.saved && (
        <p
          className={outcome.result && !outcome.result.ok ? 'network-endpoint-warning' : 'network-endpoint-saved'}
          role="status"
        >
          {outcome.saved}
        </p>
      )}
    </>
  )
}

function Actions({ busy, canTest, onTest, onClose }) {
  return (
    <div className="network-endpoint-actions">
      <button type="button" className="network-endpoint-btn" onClick={onTest} disabled={busy || !canTest}>
        {busy ? 'Testing…' : 'Test'}
      </button>
      <button type="submit" className="network-endpoint-btn primary" disabled={busy}>Save</button>
      <button type="button" className="network-endpoint-btn subtle" onClick={onClose}>Close</button>
    </div>
  )
}

function GatewayForm({ saved, onClose }) {
  const builtIn = appIpfsGateway()
  const [mode, setMode] = useState(saved?.mode || GATEWAY_MODES.DEFAULT)
  const [url, setUrl] = useState(saved?.url || '')
  const [errors, setErrors] = useState({})
  const [outcome, setOutcome] = useState(null)
  const [busy, setBusy] = useState(false)
  const target = mode === GATEWAY_MODES.MEMBER ? url : mode === GATEWAY_MODES.DEFAULT ? builtIn : null

  const change = (setter) => (value) => {
    setter(value)
    setErrors({})
    setOutcome(null)
  }
  const check = async () => {
    const checked = validateGatewayEntry({ mode, url })
    setErrors(checked.errors)
    if (!checked.ok) return null
    setBusy(true)
    try {
      return await probeIpfsGateway(target.trim())
    } finally {
      setBusy(false)
    }
  }
  const test = async () => {
    const result = await check()
    if (result) setOutcome({ result })
  }
  const save = async (event) => {
    event.preventDefault()
    let result = null
    if (mode === GATEWAY_MODES.MEMBER) {
      result = await check()
      if (!result) return
      if (result.refused) {
        setOutcome({ result, saved: 'Not saved.' })
        return
      }
    }
    saveIpfsGateway({ mode, url })
    setOutcome({ result, saved: result && !result.ok ? 'Saved, although it did not answer.' : 'Saved.' })
  }

  return (
    <form className="network-endpoint-form" onSubmit={save} noValidate>
      <fieldset className="ipfs-choices">
        <legend>Where the app reads IPFS content</legend>
        <Choice name="ipfs-gateway" value={GATEWAY_MODES.DEFAULT} current={mode} onChange={change(setMode)}>
          App default ({builtIn === null ? 'off' : shown(builtIn)})
        </Choice>
        <Choice name="ipfs-gateway" value={GATEWAY_MODES.MEMBER} current={mode} onChange={change(setMode)}>
          A gateway I name
        </Choice>
        <Choice name="ipfs-gateway" value={GATEWAY_MODES.OFF} current={mode} onChange={change(setMode)}>
          Off: read nothing from IPFS
        </Choice>
      </fieldset>
      {mode === GATEWAY_MODES.MEMBER && (
        <Field
          id="ipfs-gateway-url"
          label="Gateway address"
          error={errors.url}
          hint="An https gateway, or one on this device. For a local kubo node use http://127.0.0.1:8080: at localhost it redirects to an address the app cannot reach."
        >
          <input
            {...inputProps('ipfs-gateway-url', errors.url, true)}
            type="url"
            inputMode="url"
            placeholder="http://127.0.0.1:8080"
            value={url}
            onChange={(e) => change(setUrl)(e.target.value)}
          />
        </Field>
      )}
      {mode === GATEWAY_MODES.OFF && (
        <p className="network-endpoint-hint">
          Apps, wager terms kept on IPFS and data backup are not available while this is off. Nothing is uploaded either.
        </p>
      )}
      <Outcome outcome={outcome} />
      <Actions busy={busy} canTest={Boolean(target)} onTest={test} onClose={onClose} />
    </form>
  )
}

/** The two commands a kubo node needs before a browser may call its API. */
function NodeCorsHelp() {
  const origin = window.location.origin
  return (
    <div className="ipfs-help">
      <p className="network-endpoint-hint">
        Your node must allow this app’s address. Run these, then restart the node:
      </p>
      <pre className="ipfs-command" tabIndex={0} aria-label="Commands to allow this app on your node">
        {`ipfs config --json API.HTTPHeaders.Access-Control-Allow-Origin '["${origin}"]'\nipfs config --json API.HTTPHeaders.Access-Control-Allow-Methods '["POST"]'`}
      </pre>
      <p className="network-endpoint-hint">
        The node API controls the whole node. Keep it on this device and do not open its port to a network.
      </p>
    </div>
  )
}

function UploadForm({ saved, onClose }) {
  const builtIn = appIpfsUploadEndpoint()
  const [mode, setMode] = useState(saved?.mode || UPLOAD_MODES.DEFAULT)
  const [apiType, setApiType] = useState(saved?.apiType || UPLOAD_API_TYPES.PINNING)
  const [url, setUrl] = useState(saved?.url || '')
  const [authMode, setAuthMode] = useState(saved?.authMode || AUTH_MODES.NONE)
  const [authHeaderName, setAuthHeaderName] = useState(saved?.authHeaderName || '')
  const [authToken, setAuthToken] = useState(saved?.authToken || '')
  const [showToken, setShowToken] = useState(false)
  const [errors, setErrors] = useState({})
  const [outcome, setOutcome] = useState(null)
  const [busy, setBusy] = useState(false)
  const node = apiType === UPLOAD_API_TYPES.NODE
  const entry = { mode, apiType, url: url.trim(), authMode, authHeaderName: authHeaderName.trim(), authToken: authToken.trim() }

  const change = (setter) => (value) => {
    setter(value)
    setErrors({})
    setOutcome(null)
  }
  const check = async () => {
    const checked = validateUploadEntry(entry)
    setErrors(checked.errors)
    if (!checked.ok) return null
    setBusy(true)
    try {
      return await probeIpfsUpload(authMode === AUTH_MODES.NONE ? { ...entry, authToken: '' } : entry)
    } finally {
      setBusy(false)
    }
  }
  const test = async () => {
    const result = await check()
    if (result) setOutcome({ result })
  }
  const save = async (event) => {
    event.preventDefault()
    let result = null
    if (mode === UPLOAD_MODES.MEMBER) {
      result = await check()
      if (!result) return
      if (result.refused) {
        setOutcome({ result, saved: 'Not saved.' })
        return
      }
    }
    saveIpfsUpload(entry)
    setOutcome({ result, saved: result && !result.ok ? 'Saved, although the check failed.' : 'Saved.' })
  }

  return (
    <form className="network-endpoint-form" onSubmit={save} noValidate>
      <fieldset className="ipfs-choices">
        <legend>Where the app uploads</legend>
        <Choice name="ipfs-upload" value={UPLOAD_MODES.DEFAULT} current={mode} onChange={change(setMode)}>
          App default ({builtIn === null ? 'no upload endpoint' : shown(builtIn)})
        </Choice>
        <Choice name="ipfs-upload" value={UPLOAD_MODES.MEMBER} current={mode} onChange={change(setMode)}>
          An endpoint I name
        </Choice>
        {(builtIn !== null || mode === UPLOAD_MODES.OFF) && (
          <Choice name="ipfs-upload" value={UPLOAD_MODES.OFF} current={mode} onChange={change(setMode)}>
            Off: upload nothing
          </Choice>
        )}
      </fieldset>
      {mode === UPLOAD_MODES.MEMBER && (
        <>
          <Field id="ipfs-api-type" label="API type">
            <select id="ipfs-api-type" value={apiType} onChange={(e) => change(setApiType)(e.target.value)}>
              <option value={UPLOAD_API_TYPES.PINNING}>Pinning service (pinJSONToIPFS)</option>
              <option value={UPLOAD_API_TYPES.NODE}>IPFS node (/api/v0/add)</option>
            </select>
          </Field>
          <Field
            id="ipfs-upload-url"
            label="Upload address"
            error={errors.url}
            hint={node
              ? 'The node API address, for example http://127.0.0.1:5001.'
              : 'The address that ends before /pinJSONToIPFS, for example https://api.pinata.cloud/pinning.'}
          >
            <input
              {...inputProps('ipfs-upload-url', errors.url, true)}
              type="url"
              inputMode="url"
              placeholder={node ? 'http://127.0.0.1:5001' : 'https://api.pinata.cloud/pinning'}
              value={url}
              onChange={(e) => change(setUrl)(e.target.value)}
            />
          </Field>
          <Field
            id="ipfs-auth-mode"
            label="Authentication"
            hint="A key is sent in a request header to this address only. It stays on this device and is never backed up."
          >
            <select id="ipfs-auth-mode" value={authMode} onChange={(e) => change(setAuthMode)(e.target.value)}>
              <option value={AUTH_MODES.NONE}>None</option>
              <option value={AUTH_MODES.BEARER}>Bearer token</option>
              <option value={AUTH_MODES.HEADER}>Custom header</option>
            </select>
          </Field>
          {authMode === AUTH_MODES.HEADER && (
            <Field id="ipfs-header-name" label="Header name" error={errors.authHeaderName}>
              <input
                {...inputProps('ipfs-header-name', errors.authHeaderName)}
                type="text"
                placeholder="x-api-key"
                value={authHeaderName}
                onChange={(e) => change(setAuthHeaderName)(e.target.value)}
              />
            </Field>
          )}
          {authMode !== AUTH_MODES.NONE && (
            <Field id="ipfs-token" label="Key" error={errors.authToken}>
              <div className="network-endpoint-secret">
                <input
                  {...inputProps('ipfs-token', errors.authToken)}
                  type={showToken ? 'text' : 'password'}
                  value={authToken}
                  onChange={(e) => change(setAuthToken)(e.target.value)}
                />
                <button
                  type="button"
                  className="network-endpoint-reveal"
                  onClick={() => setShowToken((v) => !v)}
                  aria-pressed={showToken}
                >
                  {showToken ? 'Hide' : 'Show'}
                </button>
              </div>
            </Field>
          )}
          {node && <NodeCorsHelp />}
          <p className="network-endpoint-hint">
            What you upload is only as available as where you put it. If your node or service stops serving it, a
            backup stored there cannot be restored. Wager terms are not uploaded: they are stored in the wager.
          </p>
        </>
      )}
      <Outcome outcome={outcome} />
      <Actions busy={busy} canTest={mode === UPLOAD_MODES.MEMBER && Boolean(url.trim())} onTest={test} onClose={onClose} />
    </form>
  )
}

function Row({ title, source, address, chip, editing, onToggle, children }) {
  return (
    <div className="ipfs-row">
      <div className="network-endpoint-row">
        <div className="network-endpoint-summary">
          <span className="network-name">{title}</span>
          <span className={`network-endpoint-source ${source.mine ? 'member' : 'default'}`}>{source.label}</span>
          {address && <span className="network-endpoint-url">{address}</span>}
          {chip}
        </div>
        <button
          type="button"
          className="network-endpoint-edit-btn"
          onClick={onToggle}
          aria-expanded={editing}
          aria-label={`${editing ? 'Close' : 'Edit'} IPFS ${title.toLowerCase()}`}
        >
          {editing ? 'Close' : 'Edit'}
        </button>
      </div>
      {editing && children}
    </div>
  )
}

const sourceOf = (saved, mineLabel) => {
  if (!saved) return { mine: false, label: 'App default' }
  return { mine: true, label: saved.mode === 'off' ? 'Your choice' : mineLabel }
}

/**
 * The member's IPFS gateway and upload endpoint (spec 128), beside the RPC endpoints. Three states
 * for each: answering, not answering, or off. Off is a choice and is not drawn as a failure.
 */
export default function IpfsSettings() {
  useSyncExternalStore(subscribeIpfsSettings, ipfsSettingsRevision, ipfsSettingsRevision)
  const [editing, setEditing] = useState(null)
  const { gateway, upload } = loadIpfsSettings()
  const readUrl = ipfsReadGateway()
  const uploadUrl = ipfsUploadEndpoint()
  const readsOff = ipfsReadsOff()

  const gatewayReach = useReach(gateway?.mode === GATEWAY_MODES.MEMBER ? readUrl : null, probeIpfsGateway)
  const uploadReach = useReach(upload?.mode === UPLOAD_MODES.MEMBER && uploadUrl ? upload : null, probeIpfsUpload)
  const toggle = (id) => () => setEditing((current) => (current === id ? null : id))
  const uploadOff = readsOff ? 'Off while reading is off' : upload?.mode === UPLOAD_MODES.OFF ? 'Off' : !uploadUrl ? 'Not set' : null

  return (
    <section className="ipfs-settings" aria-labelledby="ipfs-settings-title">
      <h3 className="section-title" id="ipfs-settings-title">IPFS</h3>
      <p className="section-description">
        Apps, some wager terms and data backups are kept on IPFS. These settings stay on this device.
      </p>
      {readsOff !== readsOffAtLoad && (
        <p className="network-reload-note" role="status">Reload the app to update the menu.</p>
      )}
      <Row
        title="Gateway"
        source={sourceOf(gateway, 'Your gateway')}
        address={readUrl ? shown(readUrl) : null}
        chip={<ReachChip off={readUrl ? null : 'Off'} reach={gatewayReach} />}
        editing={editing === 'gateway'}
        onToggle={toggle('gateway')}
      >
        <GatewayForm saved={gateway} onClose={() => setEditing(null)} />
      </Row>
      <Row
        title="Uploads"
        source={sourceOf(upload, upload?.apiType === UPLOAD_API_TYPES.NODE ? 'Your node' : 'Your service')}
        address={uploadUrl ? shown(uploadUrl) : null}
        chip={<ReachChip off={uploadOff} reach={uploadReach} />}
        editing={editing === 'uploads'}
        onToggle={toggle('uploads')}
      >
        <UploadForm saved={upload} onClose={() => setEditing(null)} />
      </Row>
    </section>
  )
}
