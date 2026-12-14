import { describe, expect, it } from 'vitest'
import { skippableSpans, removeSpans } from './skip-sets.js'

const row = (done = false, extra = {}) => ({ w: 60, r: 8, done, ...extra })

describe('skippableSpans', () => {
  it('skips just the one open set', () => {
    const sets = [row(true), row(true), row()]
    expect(skippableSpans(sets, 2)).toEqual([[2, 1]])
    expect(removeSpans(sets, skippableSpans(sets, 2))).toEqual([row(true), row(true)])
  })

  it('skips every open work set from here on, last first', () => {
    const sets = [row(true), row(), row(), row()]
    expect(skippableSpans(sets, 1, { rest: true })).toEqual([[3, 1], [2, 1], [1, 1]])
    expect(removeSpans(sets, skippableSpans(sets, 1, { rest: true }))).toEqual([row(true)])
  })

  it('leaves a set logged out of order and warm-ups alone', () => {
    const sets = [row(true), row(), row(true), row(false, { warmup: true }), row()]
    expect(skippableSpans(sets, 1, { rest: true })).toEqual([[4, 1], [1, 1]])
  })

  it('never skips a logged set or a warm-up', () => {
    expect(skippableSpans([row(true), row(true)], 1)).toEqual([])
    expect(skippableSpans([row(false, { warmup: true }), row()], 0)).toEqual([])
    expect(skippableSpans([row(), row(false, { sides: { L: { done: true }, R: {} } })], 1)).toEqual([])
  })

  it('keeps at least one row', () => {
    expect(skippableSpans([row()], 0)).toEqual([])
    expect(skippableSpans([row(), row()], 0, { rest: true })).toEqual([])
    expect(skippableSpans([row(), row()], 0)).toEqual([[0, 1]])
  })

  it('takes a timed per-side pair as one set', () => {
    const sets = [row(true, { side: 'L' }), row(true, { side: 'R' }), row(false, { side: 'L' }), row(false, { side: 'R' })]
    expect(skippableSpans(sets, 3)).toEqual([[2, 2]])
    expect(removeSpans(sets, [[2, 2]])).toHaveLength(2)
  })
})
