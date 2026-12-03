import { describe, it, expect } from 'vitest'
import { weightTrend, weeklyCheckin, checkinDue, applySuggestion, finishCheckin, liftsWithoutProgression } from './checkin.js'

const NOW = new Date('2026-12-03T09:00:00').getTime()
const iso = n => { const d = new Date(NOW); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }
// Two weeks of weigh-ins every other day going down 0.2 kg a week, and the same 2,300 kcal day logged.
const S = () => {
  const bodyweight = [], foodLog = {}
  for (let i = 20; i >= 0; i -= 2) bodyweight.push({ d: iso(i), w: Math.round((90 - (20 - i) * 0.2 / 7) * 100) / 100 })
  for (let i = 1; i <= 14; i++) foodLog[iso(i)] = [{ id: 'f' + i, meal: 'lunch', n: { kcal: 2300, protein: 140 } }]
  return {
    unit: 'kg', bodyweight, foodLog, workouts: [], runs: [], exerciseLog: {},
    nutritionTargets: { kcal: 2400, protein: 150, earnBack: 0.5 },
    routines: [{ id: 'r1', name: 'Push', ex: [{ id: '0025', sets: 3, reps: 10, mode: 'reps', prog: 'off' }, { id: '0047', sets: 3, reps: 10, mode: 'reps', prog: 'double' }] }],
  }
}

describe('the weekly check-in', () => {
  it('smooths the weigh-ins into a trend', () => {
    const t = weightTrend(S(), iso(0))
    expect(t.length).toBe(11)
    expect(t[0].trend).toBe(90)
    expect(t.at(-1).trend).toBeLessThan(t[0].trend)
    expect(t.at(-1).trend).toBeGreaterThan(t.at(-1).kg)      // a trend lags behind the scale
  })
  it('works out the rate, the maintenance it implies, and a calorie target for a lean gain', () => {
    const ci = weeklyCheckin(S(), NOW)
    expect(ci.weight.perWeek).toBeLessThan(0)
    expect(ci.energy).toMatchObject({ foodDays: 14, avgKcal: 2300 })
    expect(ci.energy.maintenance).toBeGreaterThan(2350)                  // losing on 2,300: maintenance is above it
    const kcal = ci.suggestions.find(s => s.kind === 'kcal')
    expect(kcal).toMatchObject({ from: 2400, goal: 0.25 })
    expect(kcal.to).toBeLessThanOrEqual(2700)                            // a week moves it 300 at most
    expect(kcal.to % 50).toBe(0)
  })
  it('suggests protein from the trend weight, and double progression for lifts without a rule', () => {
    const ci = weeklyCheckin(S(), NOW)
    expect(ci.suggestions.find(s => s.kind === 'protein')).toMatchObject({ from: 150, to: 160 })
    expect(ci.suggestions.find(s => s.kind === 'progression')).toMatchObject({ count: 1 })
    expect(liftsWithoutProgression(S()).map(l => l.id)).toEqual(['0025'])
  })
  it('stays quiet about calories with too little data', () => {
    const s = S()
    s.foodLog = { [iso(1)]: s.foodLog[iso(1)] }
    expect(weeklyCheckin(s, NOW).suggestions.some(x => x.kind === 'kcal')).toBe(false)
    expect(weeklyCheckin({ ...S(), bodyweight: [] }, NOW).weight).toBeNull()
  })
  it('applies what you choose, and comes round again a week later on a weigh-in day', () => {
    const s = S()
    const ci = weeklyCheckin(s, NOW)
    expect(applySuggestion(s, ci.suggestions.find(x => x.kind === 'protein'))).toEqual({ kind: 'protein', from: 150, to: 160 })
    expect(s.nutritionTargets).toMatchObject({ kcal: 2400, protein: 160, earnBack: 0.5 })
    applySuggestion(s, ci.suggestions.find(x => x.kind === 'progression'))
    expect(s.routines[0].ex[0].prog).toBe('double')
    expect(checkinDue(s, NOW)).toBe(true)                                // a weigh-in today, none before
    finishCheckin(s, ci, ['protein', 'progression'], NOW)
    expect(checkinDue(s, NOW + 2 * 86400e3)).toBe(false)
    expect(s.checkins.history[0]).toMatchObject({ applied: ['protein', 'progression'] })
  })
})
