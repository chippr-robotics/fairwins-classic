/**
 * How a reading is put on screen (spec 129).
 *
 * A reading that holds no value is a SENTENCE, never a figure: "not served", "refused" and
 * "could not be read" are set smaller than a number and are never a zero, a dash or an empty
 * table. A figure the node did not give inside an answer it did give is "—", with the reason.
 */
import PropTypes from 'prop-types'
import { describeReading, isRead } from '../../../lib/node/reading'
import { readingWord } from './readingWords'

const readingShape = PropTypes.shape({ state: PropTypes.string.isRequired })

/** The sentence for a reading with no value, in place of the content it would have filled. */
export function ReadingNote({ reading }) {
  if (!reading) {
    return (
      <p className="node-note" role="status">
        Reading…
      </p>
    )
  }
  if (isRead(reading)) return null
  return (
    <p className={`node-note node-note--${reading.state}`} role="status">
      {describeReading(reading)}
    </p>
  )
}

ReadingNote.propTypes = { reading: readingShape }

/** A headline figure. `format(value)` answers text, or `null` when the node gave no figure. */
export function NodeStat({ label, reading, format = String, tone }) {
  const value = isRead(reading) ? format(reading.value) : null
  const state = !reading ? 'pending' : isRead(reading) ? (value === null ? 'absent' : 'read') : reading.state
  const body = state === 'read' ? value : state === 'absent' ? '—' : readingWord(reading)
  const title =
    state === 'absent' ? 'The node answered, and gave no figure for this.' : (describeReading(reading) ?? undefined)
  return (
    <div
      className={`admin-stat-tile node-stat node-stat--${state}${tone && state === 'read' ? ` admin-stat-tile--${tone}` : ''}`}
      title={title}
    >
      <span className="admin-stat-tile__value">{body}</span>
      <span className="admin-stat-tile__label">{label}</span>
    </div>
  )
}

NodeStat.propTypes = {
  label: PropTypes.string.isRequired,
  reading: readingShape,
  format: PropTypes.func,
  tone: PropTypes.oneOf(['accent', 'alert']),
}

/** A titled card whose body is the reading's value, or the sentence for why there is none. */
export function NodeCard({ title, reading, children, actions, wide = false, info }) {
  return (
    <section className={`admin-card node-card${wide ? ' full-width' : ''}`}>
      <div className="admin-card-header">
        <h3>{title}</h3>
        {actions ? <div className="node-card-actions">{actions}</div> : null}
      </div>
      {info ? <p className="card-info">{info}</p> : null}
      {typeof children !== 'function' ? (
        children
      ) : isRead(reading) ? (
        children(reading.value)
      ) : (
        <ReadingNote reading={reading} />
      )}
    </section>
  )
}

NodeCard.propTypes = {
  title: PropTypes.string.isRequired,
  reading: readingShape,
  children: PropTypes.oneOfType([PropTypes.func, PropTypes.node]),
  actions: PropTypes.node,
  wide: PropTypes.bool,
  info: PropTypes.node,
}

/** A plain table. No rows is a sentence the caller writes, because "none" is a fact here. */
export function NodeTable({ caption, columns, rows, empty, rowKey }) {
  if (rows.length === 0) return <p className="node-note node-note--empty">{empty}</p>
  return (
    <div className="admin-table-scroll">
      <table className="admin-table node-table">
        <caption className="node-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey ? rowKey(row, index) : index}>
              {columns.map((column) => (
                <td key={column.key} className={column.mono ? 'node-mono' : undefined}>
                  {column.render(row) ?? <span title="The node gave no value for this.">—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

NodeTable.propTypes = {
  caption: PropTypes.string.isRequired,
  columns: PropTypes.arrayOf(
    PropTypes.shape({
      key: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      render: PropTypes.func.isRequired,
      mono: PropTypes.bool,
    }),
  ).isRequired,
  rows: PropTypes.array.isRequired,
  empty: PropTypes.string.isRequired,
  rowKey: PropTypes.func,
}

/** The node's own words, as it wrote them. Text only: nothing in it is a link or a command. */
export function NodeText({ text, label }) {
  return (
    <pre className="node-text" tabIndex={0} aria-label={label}>
      {text}
    </pre>
  )
}

NodeText.propTypes = { text: PropTypes.string.isRequired, label: PropTypes.string.isRequired }

/** Label and value pairs. A `null` value is "—": the node answered and left this out. */
export function NodeFacts({ facts }) {
  return (
    <dl className="node-facts">
      {facts.map(([label, value, mono]) => (
        <div key={label} className="node-fact">
          <dt>{label}</dt>
          <dd className={mono ? 'node-mono' : undefined}>
            {value === null || value === undefined || value === '' ? (
              <span title="The node gave no value for this.">—</span>
            ) : (
              value
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

NodeFacts.propTypes = { facts: PropTypes.arrayOf(PropTypes.array).isRequired }
