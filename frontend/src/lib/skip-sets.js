// Skipping sets mid-workout (a tweaked wrist, a bad day): the set menu's "Skip this set" and
// "Skip the rest of this exercise". A skipped set is not logged, so it goes from the workout like
// a removed one, and the exercise is kept out of progression this session: fewer sets than the
// plan is neither a success to build on nor a stall to deload for.
import { setSpanAt } from './history.js'
import { isWarmupRow } from './workout-model.js'

const logged = x => !!(x?.done || x?.sides?.L?.done || x?.sides?.R?.done)

/**
 * The [start, count] spans that skipping would remove, last first so they can be spliced in
 * order. Just the set at `i`, or with `rest` every work set from it on that is not logged yet.
 * Warm-ups and logged sets are never skipped, and the exercise keeps at least one row: when
 * skipping would leave none, there is nothing to skip (that is removing the exercise).
 */
export function skippableSpans(sets, i, { rest = false } = {}) {
  const rows = Array.isArray(sets) ? sets : []
  const at = setSpanAt(rows, i)
  const open = ([start, count]) => rows.slice(start, start + count).every(x => x && !logged(x) && !isWarmupRow(x))
  if (!rows[i] || !open(at)) return []
  const spans = [at]
  if (rest) {
    for (let j = at[0] + at[1]; j < rows.length;) {
      const span = setSpanAt(rows, j)
      if (open(span)) spans.push(span)
      j = span[0] + span[1]
    }
  }
  const gone = spans.reduce((n, [, count]) => n + count, 0)
  if (rows.length - gone < 1) return []
  return spans.reverse()
}

/** The rows with those spans (as skippableSpans gives them, last first) taken out. */
export function removeSpans(sets, spans) {
  const next = sets.slice()
  for (const [start, count] of spans) next.splice(start, count)
  return next
}
