// What Claude leaves in the Supabase inbox (supabase/schema.sql `inbox`), checked and applied.
// Pure: an inbox row and the state in, a card's content or a changed state out. Nothing is
// written until you tap Apply on the card (components/CloudInbox.jsx).
//
//   food      { d?, meal, name, kcal, protein?, carbs?, fat? }   a quick entry in the food diary
//   plan      a GymTrackAI proposal (lib/ai-plan.js): a routine to save, change or put on a day
//   weigh_in  { d, weight }                                     a weigh-in in the profile's unit
//   note      { text }                                          a message, nothing to apply
import { MEALS, makeEntry, addEntry } from './nutrition.js'
import { checkProposal, applyProposal } from './ai-plan.js'
import { addWeighIn } from './weigh-ins.js'
import { isoOf, uid } from './format.js'

const DAY = 86400e3
const r1 = n => Math.round(n * 10) / 10

function dayOk(d, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return false
  const t = new Date(d + 'T12:00:00').getTime(), t0 = new Date(today + 'T12:00:00').getTime()
  return t <= t0 && t >= t0 - 14 * DAY
}

/**
 * An inbox row as a card: { ok, kind, ... } with what the card shows, or { ok: false } for a row
 * that cannot be applied (it is dismissed, so it does not come back).
 */
export function checkInbox(S, row, today = isoOf(new Date())) {
  const p = row?.payload && typeof row.payload === 'object' ? row.payload : null
  if (!p) return { ok: false }
  if (row.kind === 'food') {
    const kcal = Math.round(Number(p.kcal))
    if (!(kcal >= 0 && kcal <= 5000) || !String(p.name || '').trim()) return { ok: false }
    const d = p.d == null ? today : String(p.d)
    if (!dayOk(d, today)) return { ok: false }
    const g = k => { const v = Number(p[k]); return Number.isFinite(v) && v >= 0 && v <= 500 ? r1(v) : 0 }
    return { ok: true, kind: 'food', d, meal: MEALS.includes(p.meal) ? p.meal : 'snacks', name: String(p.name).trim().slice(0, 80), kcal, protein: g('protein'), carbs: g('carbs'), fat: g('fat') }
  }
  if (row.kind === 'plan') {
    const c = checkProposal(S, p, today)
    return c.ok ? { ok: true, kind: 'plan', proposal: c.proposal, dropped: c.dropped || [] } : { ok: false }
  }
  if (row.kind === 'weigh_in') {
    const w = Number(p.weight)
    const d = p.d == null ? today : String(p.d)
    const lo = S?.unit === 'lb' ? 60 : 25, hi = S?.unit === 'lb' ? 700 : 320
    return w >= lo && w <= hi && dayOk(d, today) ? { ok: true, kind: 'weigh_in', d, weight: r1(w) } : { ok: false }
  }
  if (row.kind === 'note') {
    const text = String(p.text || '').trim().slice(0, 1000)
    return text ? { ok: true, kind: 'note', text } : { ok: false }
  }
  return { ok: false }
}

/** Applies a checked card to S (a store draft). Returns what Undo would need for a plan, else null. */
export function applyInbox(S, card) {
  if (card.kind === 'food') {
    const e = makeEntry({ id: uid(), meal: card.meal, quick: { name: card.name, kcal: card.kcal, protein: card.protein } })
    e.n.carbs = card.carbs; e.n.fat = card.fat
    addEntry(S, card.d, e)
    return null
  }
  if (card.kind === 'plan') return applyProposal(S, card.proposal)
  if (card.kind === 'weigh_in') { addWeighIn(S, { d: card.d, w: card.weight, src: 'claude' }); return null }
  return null
}
