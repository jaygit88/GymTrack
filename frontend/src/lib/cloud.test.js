// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cloudSnapshot, workoutRows } from './cloud-rows.js'
import { checkInbox, applyInbox } from './cloud-inbox.js'
import { cleanUrl, signIn, accessToken, pushSnapshot, newInbox, markInbox } from './supabase.js'

const TODAY = '2026-12-09'
const S = () => ({
  unit: 'kg', birthYear: 1988, sex: 'male', coach: { chat: [{ text: 'private' }] },
  bodyweight: [{ d: '2026-12-01', w: 89.4 }, { d: '2026-12-08', w: 89.6 }],
  workouts: [{ id: 'w1', d: '2026-12-08', name: 'Push', start: 1, end: 1 + 50 * 60e3, hr: { avg: 120, max: 150 },
    entries: [{ id: '0025', sets: [{ w: 40, r: 10, done: true, warmup: true }, { w: 80, r: 8, done: true }, { w: 80, r: 7, done: true, f: true }, { w: 80, r: 5, done: false }] }] }],
  runs: [{ id: 'r1', d: '2026-12-07', start: 0, end: 31 * 60e3, km: 6.2, hr: { avg: 158, max: 175 } }],
  foodLog: { '2026-12-08': [{ id: 'f1', meal: 'recovery', name: 'GetPRO', grams: 300, n: { kcal: 150, protein: 24.9, carbs: 12, fat: 1 } }] },
  exerciseLog: { '2026-12-06': [{ id: 'x1', name: 'Padel', kcal: 450 }] },
  measurements: [{ d: '2026-12-01', chest: 104, waist: 86 }],
  routines: [{ id: 'r-push', name: 'Push', ex: [{ id: '0025', sets: 3, reps: 8, mode: 'reps' }] }],
})

describe('cloud rows', () => {
  it('turns the profile into the tables of the schema', () => {
    const snap = cloudSnapshot(S())
    expect(snap.unit).toBe('kg')
    expect(snap.doc.coach).toBeUndefined()                         // this phone's chat stays here
    expect(snap.doc.routines[0].name).toBe('Push')
    expect(snap.workouts[0]).toMatchObject({ id: 'w1', d: '2026-12-08', minutes: 50, sets: 2, hr_avg: 120 })
    expect(snap.workouts[0].kcal).toBeGreaterThan(0)
    expect(snap.sets.map(s => [s.set_no, s.weight, s.reps, s.warmup, s.to_failure])).toEqual([[null, 40, 10, true, false], [1, 80, 8, false, false], [2, 80, 7, false, true]])
    expect(snap.sets[1].exercise).toMatch(/bench press/i)
    expect(snap.runs[0]).toMatchObject({ km: 6.2, minutes: 31, pace_min_per_km: 5, hr_avg: 158 })
    expect(snap.food[0]).toMatchObject({ d: '2026-12-08', meal: 'recovery', food: 'GetPRO', kcal: 150, protein: 24.9 })
    expect(snap.weighIns).toEqual([{ d: '2026-12-01', weight: 89.4 }, { d: '2026-12-08', weight: 89.6 }])
    expect(snap.measurements).toEqual([{ d: '2026-12-01', part: 'chest', value: 104 }, { d: '2026-12-01', part: 'waist', value: 86 }])
    expect(snap.exercise).toEqual([{ id: 'x1', d: '2026-12-06', name: 'Padel', kcal: 450 }])
  })
  it('skips workouts without an id or a day', () => {
    expect(workoutRows({ workouts: [{ d: 'x', id: 'a', entries: [] }, { id: null, d: TODAY }] }).workouts).toEqual([])
  })
})

describe('the inbox', () => {
  it('checks food and applies it as a quick entry', () => {
    const s = S()
    const card = checkInbox(s, { kind: 'food', payload: { meal: 'lunch', name: ' Chicken wrap ', kcal: 550, protein: 38, carbs: 50, fat: 18 } }, TODAY)
    expect(card).toMatchObject({ ok: true, d: TODAY, meal: 'lunch', name: 'Chicken wrap', kcal: 550 })
    applyInbox(s, card)
    expect(s.foodLog[TODAY][0]).toMatchObject({ meal: 'lunch', name: 'Chicken wrap', n: { kcal: 550, protein: 38, carbs: 50, fat: 18 } })
  })
  it('checks plans like GymTrackAI cards, and weigh-ins and notes', () => {
    const s = S()
    const plan = checkInbox(s, { kind: 'plan', payload: { kind: 'schedule', routineId: 'r-push', on: { date: TODAY } } }, TODAY)
    expect(plan.ok).toBe(true)
    applyInbox(s, plan)
    expect(s.dayPlan?.[TODAY]).toBe('r-push')
    const w = checkInbox(s, { kind: 'weigh_in', payload: { d: TODAY, weight: 89.75 } }, TODAY)
    expect(w).toMatchObject({ ok: true, weight: 89.8 })
    expect(checkInbox(s, { kind: 'note', payload: { text: 'Nice week.' } }, TODAY)).toMatchObject({ ok: true, text: 'Nice week.' })
  })
  it('turns away what cannot be right', () => {
    const s = S()
    expect(checkInbox(s, { kind: 'food', payload: { name: 'x', kcal: 99999 } }, TODAY).ok).toBe(false)
    expect(checkInbox(s, { kind: 'food', payload: { name: 'x', kcal: 100, d: '2026-01-01' } }, TODAY).ok).toBe(false)
    expect(checkInbox(s, { kind: 'weigh_in', payload: { weight: 900 } }, TODAY).ok).toBe(false)
    expect(checkInbox(s, { kind: 'plan', payload: { kind: 'schedule', routineId: 'gone', on: { date: TODAY } } }, TODAY).ok).toBe(false)
    expect(checkInbox(s, { kind: 'shell', payload: {} }, TODAY).ok).toBe(false)
  })
})

describe('the Supabase client', () => {
  const cfg = { url: 'https://abcd.supabase.co', key: 'sb_publishable_x' }
  const ok = body => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
  it('cleans the project URL', () => {
    expect(cleanUrl('abcd.supabase.co/')).toBe('https://abcd.supabase.co')
    expect(cleanUrl('https://abcd.supabase.co/rest/v1/')).toBe('https://abcd.supabase.co')
  })
  it('signs in, refreshes a token about to run out, and calls the sync and the inbox', async () => {
    let saved = null
    const fetchFn = vi.fn(async (url, init) => {
      if (url.includes('grant_type=password')) return ok({ access_token: 'a1', refresh_token: 'r1', expires_in: 3600, user: { id: 'u1', email: 'me@x' } })
      if (url.includes('grant_type=refresh_token')) return ok({ access_token: 'a2', refresh_token: 'r2', expires_in: 3600 })
      if (url.includes('/rpc/gymtrack_sync')) return ok('2026-12-09T10:00:00Z')
      if (init?.method === 'PATCH') return { ok: true, status: 204, text: async () => '' }
      return ok([{ id: 'i1', kind: 'note', payload: { text: 'hi' } }])
    })
    expect(await signIn(cfg, 'me@x', 'pw', { fetchFn, save: async s => { saved = s } })).toEqual({ userId: 'u1', email: 'me@x' })
    expect(fetchFn.mock.calls[0][1].headers.apikey).toBe('sb_publishable_x')
    expect(saved).toMatchObject({ access: 'a1', refresh: 'r1', userId: 'u1' })
    expect(JSON.stringify(saved)).not.toContain('pw')                    // never the password
    expect(await accessToken(cfg, { read: async () => saved, fetchFn })).toBe('a1')
    const old = { ...saved, expiresAt: Date.now() + 1000 }
    expect(await accessToken(cfg, { read: async () => old, save: async () => {}, fetchFn })).toBe('a2')
    await pushSnapshot(cfg, 'a2', { unit: 'kg' }, { fetchFn })
    const push = fetchFn.mock.calls.find(c => c[0].includes('rpc/gymtrack_sync'))
    expect(push[1].headers.Authorization).toBe('Bearer a2')
    expect(JSON.parse(push[1].body)).toEqual({ snapshot: { unit: 'kg' } })
    expect(await newInbox(cfg, 'a2', { fetchFn })).toHaveLength(1)
    await markInbox(cfg, 'a2', 'i1', 'applied', { fetchFn })
    expect(fetchFn.mock.calls.at(-1)[0]).toBe('https://abcd.supabase.co/rest/v1/inbox?id=eq.i1')
  })
  it('says when the sign-in is refused', async () => {
    const fetchFn = async () => ({ ok: false, status: 400, text: async () => JSON.stringify({ error_description: 'Invalid login credentials' }) })
    await expect(signIn(cfg, 'me@x', 'bad', { fetchFn, save: async () => {} })).rejects.toThrow('Invalid login credentials')
  })
})
