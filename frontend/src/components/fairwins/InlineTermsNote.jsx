import { MAX_INLINE_DESCRIPTION_BYTES, utf8ByteLength } from '../../utils/crypto/inlineEnvelope'
import { inlineTermsProblem } from '../../utils/wagerTerms'

/**
 * Under the description field where the terms will be stored on the network (spec 128): how much of
 * the limit is used, and that what is stored stays. Counts bytes, because bytes are what is limited.
 * Without `text` there is nothing the member typed to count; `problem` then says what is wrong.
 */
export default function InlineTermsNote({ id, text, problem = text === undefined ? null : inlineTermsProblem(text) }) {
  return (
    <div id={id}>
      {(problem || text !== undefined) && (
        <span className={problem ? 'fm-error' : 'fm-hint'} role={problem ? 'status' : undefined}>
          {problem ?? `${utf8ByteLength(text)} of ${MAX_INLINE_DESCRIPTION_BYTES} bytes used. Accented letters and emoji use more than one.`}
        </span>
      )}
      <p className="fm-hint">
        Your terms are encrypted, then stored permanently on the network with the wager. They cannot be changed or removed.
      </p>
    </div>
  )
}
