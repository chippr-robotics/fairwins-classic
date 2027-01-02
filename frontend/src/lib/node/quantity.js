/**
 * Reading and showing the node's numbers (spec 129).
 *
 * A number exists only where the node gave one. `Number('')` and `Number(null)` are 0, and a
 * zero on an operator's screen is a fact, so every reader here answers `null` for anything that
 * is not the form it expects.
 */
import { ShapeError } from './reading'

const HEX_QUANTITY = /^0x[0-9a-f]+$/i
const DECIMAL = /^[0-9]+$/

/** A `0x` quantity as a BigInt, else `null`. */
export function hexQuantity(value) {
  return typeof value === 'string' && HEX_QUANTITY.test(value) ? BigInt(value) : null
}

/** A JSON number, a decimal string or a `0x` quantity as a BigInt, else `null`. */
export function anyQuantity(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null
  if (typeof value !== 'string') return null
  if (DECIMAL.test(value)) return BigInt(value)
  return hexQuantity(value)
}

/** A non-negative safe integer from a JSON number or a quantity string, else `null`. */
export function safeCount(value) {
  const quantity = anyQuantity(value)
  return quantity !== null && quantity <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(quantity) : null
}

/** Shape readers: the value, or a `ShapeError` naming the field. */
export function need(condition, what) {
  if (!condition) throw new ShapeError(what)
}
export function needObject(value, what) {
  need(value !== null && typeof value === 'object' && !Array.isArray(value), what)
  return value
}
export function needArray(value, what) {
  need(Array.isArray(value), what)
  return value
}
/** An array whose every entry is a string. One that is not makes the whole list unreadable. */
export function needStrings(value, what) {
  need(Array.isArray(value) && value.every((entry) => typeof entry === 'string'), what)
  return value
}
export function needBoolean(value, what) {
  need(typeof value === 'boolean', what)
  return value
}
export function needString(value, what) {
  need(typeof value === 'string', what)
  return value
}
export function needCount(value, what) {
  const count = safeCount(value)
  need(count !== null, what)
  return count
}
export function needQuantity(value, what) {
  const quantity = anyQuantity(value)
  need(quantity !== null, what)
  return quantity
}
/** A string, or `null` where the node sent `null` or nothing. Anything else is a shape error. */
export function optionalString(value, what) {
  if (value === null || value === undefined) return null
  return needString(value, what)
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/
export const isAddress = (value) => typeof value === 'string' && ADDRESS.test(value)

const RATE_UNITS = ['H/s', 'kH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s']

/** A hashrate in H/s (BigInt) as text. `null` stays `null`. */
export function formatHashrate(hashesPerSecond) {
  if (typeof hashesPerSecond !== 'bigint') return null
  let unit = 0
  let whole = hashesPerSecond
  let remainder = 0n
  while (whole >= 1000n && unit < RATE_UNITS.length - 1) {
    remainder = whole % 1000n
    whole /= 1000n
    unit += 1
  }
  const tenths = unit === 0 ? '' : `.${(remainder / 100n).toString()}`
  return `${whole.toString()}${tenths} ${RATE_UNITS[unit]}`
}

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB']

/** A byte count as text. `null` stays `null`. */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return null
  let unit = 0
  let value = bytes
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1)} ${BYTE_UNITS[unit]}`
}

/** A whole number with thousands separators. `null` stays `null`. */
export function formatCount(value) {
  if (typeof value === 'bigint') return value.toLocaleString('en-US')
  if (typeof value === 'number' && Number.isFinite(value)) return value.toLocaleString('en-US')
  return null
}

/** Seconds as "3 d 4 h", "5 min", "12 s". `null` stays `null`. */
export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return null
  const s = Math.floor(seconds)
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
  return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`
}

/** `0x1234…abcd`. Anything that is not a long hex string is returned as it is. */
export function shortHex(value, head = 6, tail = 4) {
  if (typeof value !== 'string' || value.length <= head + tail + 3) return value
  return `${value.slice(0, head + 2)}…${value.slice(-tail)}`
}
