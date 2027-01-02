import { isNotServed, isRefused } from '../../../lib/node/reading'

/** Two or three words for a tile: which of the non-answers this is. */
export function readingWord(reading) {
  if (!reading) return 'Reading…'
  if (isNotServed(reading)) return 'Not served'
  if (isRefused(reading)) return 'Refused'
  return 'Could not be read'
}
