// GymTrack in Supabase (lib/cloud-sync.js): the profile as the rows of supabase/schema.sql, the
// snapshot gymtrack_sync() replaces them with. Pure: state in, plain JSON out. Field names match
// the columns; anything the tables do not hold is in `doc`, the profile itself.
//
// Left out of `doc`: what is only this phone's (the Coach's chat, the tour) and anything large
// that Claude does not read (photos and videos are never in the state to begin with).
import { EXIDX } from './exercises.js'
import { exerciseNameText } from './format.js'
import { isWarmupRow } from './workout-model.js'
import { sessionVolume } from './history.js'
import { workoutCalories, sessionHrOf, runCalories } from './calories.js'
import { MEASUREMENT_KEYS } from './measurements.js'

const DOC_LEFT_OUT = ['coach', 'tourSandbox', 'aiReviews', 'weekSummaryDone']
const nameOf = id => (EXIDX[id] ? exerciseNameText(EXIDX[id]) : null)
const num = v => (Number.isFinite(Number(v)) ? Number(v) : null)
const int = v => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null)
const r1 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null)
const isoDay = d => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null)

export function workoutRows(S) {
  const workouts = [], sets = []
  for (const w of S?.workouts || []) {
    const d = isoDay(w?.d)
    if (!d || !w.id) continue
    let done = 0
    let pos = 0
    for (const e of w.entries || []) {
      let setNo = 0
      for (const s of e?.sets || []) {
        if (!s || !s.done) continue
        const warm = isWarmupRow(s)
        if (!warm) { setNo++; done++ }
        sets.push({
          workout_id: String(w.id), pos: pos++, d, exercise_id: e.id || null, exercise: nameOf(e.id) || e.name || null,
          set_no: warm ? null : setNo, weight: num(s.w), reps: int(s.r), seconds: int(s.sec ?? s.t), warmup: warm,
          to_failure: !!s.f, hr_avg: int(s.hr?.avg),
        })
      }
    }
    const cal = workoutCalories(S, w)
    workouts.push({
      id: String(w.id), d, name: w.name || null,
      started_at: Number(w.start) > 0 ? new Date(Number(w.start)).toISOString() : null,
      minutes: Number(w.end) > Number(w.start) ? Math.round((w.end - w.start) / 60000) : null,
      sets: done, volume: r1(sessionVolume(w, S)), hr_avg: sessionHrOf(w)?.avg ?? null, kcal: cal.kcal ?? null,
      routine_id: w.routineId || null,
    })
  }
  return { workouts, sets }
}

export function runRows(S) {
  return (S?.runs || []).filter(r => r && r.id && isoDay(r.d)).map(r => {
    const minutes = Number(r.end) > Number(r.start) ? Math.round((r.end - r.start) / 60000) : null
    return {
      id: String(r.id), d: r.d, title: r.title || null, km: r1(r.km), minutes,
      pace_min_per_km: minutes && r.km > 0 ? Math.round(minutes / r.km * 100) / 100 : null,
      hr_avg: int(r.hr?.avg), hr_max: int(r.hr?.max), kcal: runCalories(S, r), cadence: int(r.cadence), elevation_m: int(r.elevM),
    }
  })
}

export function foodRows(S) {
  const out = []
  for (const [d, list] of Object.entries(S?.foodLog || {})) {
    if (!isoDay(d)) continue
    for (const e of list || []) {
      if (!e?.id || !e.n) continue
      out.push({ id: String(e.id), d, meal: e.meal || null, food: e.name || null, grams: num(e.grams), servings: num(e.servings),
        kcal: int(e.n.kcal), protein: r1(e.n.protein), carbs: r1(e.n.carbs), fat: r1(e.n.fat), sugars: r1(e.n.sugars), fibre: r1(e.n.fibre), salt: r1(e.n.salt) })
    }
  }
  return out
}

export function weighInRows(S) {
  const byDay = new Map()
  for (const b of S?.bodyweight || []) if (b && isoDay(b.d) && +b.w > 0) byDay.set(b.d, Number(b.w))
  return [...byDay].map(([d, weight]) => ({ d, weight }))
}

export function measurementRows(S) {
  const out = []
  for (const m of S?.measurements || []) {
    if (!m || !isoDay(m.d)) continue
    for (const k of MEASUREMENT_KEYS) if (Number(m[k]) > 0) out.push({ d: m.d, part: k, value: r1(m[k]) })
  }
  // One reading per day and part (a day's later check-in wins).
  return [...new Map(out.map(r => [r.d + '|' + r.part, r])).values()]
}

export function exerciseRows(S) {
  const out = []
  for (const [d, list] of Object.entries(S?.exerciseLog || {})) {
    if (!isoDay(d)) continue
    for (const x of list || []) if (x?.id && Number(x.kcal) > 0) out.push({ id: String(x.id), d, name: x.name || null, kcal: int(x.kcal) })
  }
  return out
}

/** Everything gymtrack_sync(snapshot) takes. */
export function cloudSnapshot(S) {
  const doc = {}
  for (const [k, v] of Object.entries(S || {})) if (!DOC_LEFT_OUT.includes(k)) doc[k] = v
  const { workouts, sets } = workoutRows(S)
  return {
    unit: S?.unit === 'lb' ? 'lb' : 'kg',
    doc, workouts, sets,
    runs: runRows(S), food: foodRows(S), weighIns: weighInRows(S), measurements: measurementRows(S), exercise: exerciseRows(S),
  }
}
