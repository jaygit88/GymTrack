// GymTrack's weekly check-in: once a week, after a weigh-in, what the week says and what to change.
// Pure: state in, numbers and suggestions out (views/WeeklyCheckIn.jsx shows them, each with
// Apply or Ignore).
//
//   weight      a smoothed trend of the weigh-ins (an exponential average, so one salty dinner
//               does not move it) and its rate over the last two weeks, in kg a week
//   energy      the average logged day over those two weeks; with the rate, the maintenance
//               it implies (7,700 kcal is about a kilo of body weight)
//   suggestions a calorie target that gets the rate you chose (a lean gain by default), a
//               protein target of 1.8 g per kg of trend weight, double progression for lifts
//               that have none, and the lifts that have stalled
//
// S.checkins: { lastAt, rate, history: [{ at, weight, perWeek, maintenance, applied }] }
// S.weightGoalRate: kg a week to aim for: 0 maintain, 0.25 lean gain (default), 0.4 faster.
import { dayTotals, dayEntries, targetsOf, dayBudget } from './nutrition.js'
import { policyFor, profileRule, sessionsFor, stallCount } from './progression.js'
import { modeOf } from './history.js'
import { isPyramid } from './pyramid.js'
import { EXIDX } from './exercises.js'
import { exerciseNameText, isoOf } from './format.js'

const DAY = 86400e3
const LB_PER_KG = 2.2046226218
const KCAL_PER_KG = 7700
export const WINDOW_DAYS = 14
export const RATES = [0, 0.25, 0.4]
const ALPHA = 0.15                 // the trend's weight on each new day
const MIN_WEIGH_INS = 4
const MIN_FOOD_DAYS = 6
const MAX_STEP = 300               // the most a week's suggestion moves the calorie target
const STALLED_AFTER = 3

const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
const r1 = n => Math.round(n * 10) / 10
const r2 = n => Math.round(n * 100) / 100
const round50 = n => Math.round(n / 50) * 50

export const goalRateOf = S => (RATES.includes(S?.weightGoalRate) ? S.weightGoalRate : 0.25)

/** A check-in is due a week after the last one (or with none yet), on a day with a weigh-in. */
export function checkinDue(S, now = Date.now()) {
  const last = Number(S?.checkins?.lastAt) || 0
  if (now - last < 6.5 * DAY) return false
  const today = isoOf(new Date(now))
  return (S?.bodyweight || []).some(b => b && b.d === today && +b.w > 0) || (now - last > 9 * DAY && (S?.bodyweight || []).length > 0)
}

/** The weigh-ins as kg a day, and their smoothed trend: [{ d, kg, trend }], oldest first. */
export function weightTrend(S, today, days = 60) {
  const toKg = w => (S?.unit === 'lb' ? w / LB_PER_KG : w)
  const from = shift(today, -days)
  const byDay = new Map()
  for (const b of S?.bodyweight || []) if (b && b.d >= from && b.d <= today && +b.w > 0) byDay.set(b.d, toKg(+b.w))
  const points = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
  let t = null
  return points.map(([d, kg]) => { t = t == null ? kg : t + ALPHA * (kg - t); return { d, kg: r2(kg), trend: r2(t) } })
}

/** The rate of the trend over the last `days`, in kg a week (a least-squares line), or null. */
function rateOf(points, today, days) {
  const from = shift(today, -days)
  const xs = points.filter(p => p.d >= from)
  if (xs.length < MIN_WEIGH_INS) return null
  const span = (new Date(xs[xs.length - 1].d) - new Date(xs[0].d)) / DAY
  if (span < 9) return null
  const t0 = new Date(xs[0].d).getTime()
  const X = xs.map(p => (new Date(p.d).getTime() - t0) / DAY), Y = xs.map(p => p.trend)
  const mx = X.reduce((a, b) => a + b, 0) / X.length, my = Y.reduce((a, b) => a + b, 0) / Y.length
  const num = X.reduce((a, x, i) => a + (x - mx) * (Y[i] - my), 0), den = X.reduce((a, x) => a + (x - mx) ** 2, 0)
  return den ? r2(num / den * 7) : null
}

/** The lifts in your routines that progress by no rule ('off'), as { routineId, index, id }. */
export function liftsWithoutProgression(S) {
  const out = []
  for (const r of S?.routines || []) {
    if (!r || r.excludeFromProgression) continue
    ;(r.ex || []).forEach((cfg, index) => {
      if (!cfg?.id || modeOf(cfg) !== 'reps' || isPyramid(cfg)) return
      if (policyFor(cfg, r, 'reps', profileRule(S)) === 'off') out.push({ routineId: r.id, index, id: cfg.id })
    })
  }
  return out
}

/** Lifts whose last sessions missed in a row, by the rule they follow (or double progression). */
export function stalledLifts(S) {
  const seen = new Set(), out = []
  for (const r of S?.routines || []) for (const cfg of r?.ex || []) {
    if (!cfg?.id || seen.has(cfg.id) || modeOf(cfg) !== 'reps' || isPyramid(cfg)) continue
    seen.add(cfg.id)
    const policy = policyFor(cfg, r, 'reps', profileRule(S))
    let n = 0
    try { n = stallCount(sessionsFor(S, cfg.id, cfg, r.id), policy === 'off' ? 'double' : policy) } catch { n = 0 }
    if (n >= STALLED_AFTER) out.push({ id: cfg.id, name: EXIDX[cfg.id] ? exerciseNameText(EXIDX[cfg.id]) : cfg.id, sessions: n })
  }
  return out
}

/**
 * The week's check-in: { weight, energy, rate, suggestions }. Each suggestion is
 * { id, kind, title args, from, to, ... }; the page words them.
 */
export function weeklyCheckin(S, now = Date.now()) {
  const today = isoOf(new Date(now))
  const points = weightTrend(S, today)
  const last = points[points.length - 1] || null
  const perWeek = rateOf(points, today, WINDOW_DAYS)
  const goal = goalRateOf(S)

  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => shift(today, -i - 1)).filter(d => dayEntries(S, d).length)
  const avgKcal = days.length ? Math.round(days.reduce((a, d) => a + dayTotals(S, d).kcal, 0) / days.length) : null
  const maintenance = perWeek != null && avgKcal != null && days.length >= MIN_FOOD_DAYS
    ? Math.round(avgKcal - perWeek * KCAL_PER_KG / 7) : null

  const tg = targetsOf(S)
  const suggestions = []
  if (maintenance && tg?.kcal) {
    // The target is the base the exercise you eat back goes on top of: what that added on an
    // average day comes off, or the food it pays for would count twice.
    const earned = Math.round(days.reduce((a, d) => a + (dayBudget(S, d)?.earned || 0), 0) / days.length)
    const ideal = round50(maintenance + goal * KCAL_PER_KG / 7 - earned)
    const to = round50(Math.max(tg.kcal - MAX_STEP, Math.min(tg.kcal + MAX_STEP, ideal)))
    if (Math.abs(to - tg.kcal) >= 100) suggestions.push({ id: 'kcal', kind: 'kcal', from: tg.kcal, to, maintenance, perWeek, goal })
  }
  if (last && tg) {
    const protein = Math.round(last.trend * 1.8 / 5) * 5
    if (!tg.protein || Math.abs(protein - tg.protein) >= 10) suggestions.push({ id: 'protein', kind: 'protein', from: tg.protein || null, to: protein, kg: r1(last.trend) })
  }
  const noProg = liftsWithoutProgression(S)
  if (noProg.length) suggestions.push({ id: 'progression', kind: 'progression', count: noProg.length, lifts: noProg })
  const stalled = stalledLifts(S)
  if (stalled.length) suggestions.push({ id: 'stalled', kind: 'stalled', lifts: stalled })

  return {
    today,
    weight: last ? { trend: r1(last.trend), latest: r1(last.kg), perWeek, points: points.slice(-30) } : null,
    energy: { foodDays: days.length, avgKcal, maintenance },
    goal,
    suggestions,
  }
}

/** Applies one suggestion to S (a store draft). Returns what it changed, for the history. */
export function applySuggestion(S, sug) {
  if (sug.kind === 'kcal') {
    S.nutritionTargets = { ...(S.nutritionTargets || {}), kcal: sug.to }
    return { kind: 'kcal', from: sug.from, to: sug.to }
  }
  if (sug.kind === 'protein') {
    S.nutritionTargets = { ...(S.nutritionTargets || {}), protein: sug.to }
    return { kind: 'protein', from: sug.from, to: sug.to }
  }
  if (sug.kind === 'progression') {
    let n = 0
    for (const { routineId, index, id } of sug.lifts) {
      const cfg = (S.routines || []).find(r => r.id === routineId)?.ex?.[index]
      if (cfg && cfg.id === id) { cfg.prog = 'double'; n++ }
    }
    return { kind: 'progression', count: n }
  }
  return null
}

/** Marks this week's check-in done, with what was applied. */
export function finishCheckin(S, ci, applied, now = Date.now()) {
  const prev = S.checkins && typeof S.checkins === 'object' ? S.checkins : {}
  const entry = { at: now, weight: ci.weight?.trend ?? null, perWeek: ci.weight?.perWeek ?? null, maintenance: ci.energy.maintenance, applied }
  S.checkins = { ...prev, lastAt: now, history: [...(prev.history || []), entry].slice(-26) }
}
