// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sb = vi.hoisted(() => ({ pushed: [], marked: [], rows: [] }))
vi.mock('./supabase.js', () => ({
  loadConfig: () => ({ url: 'https://x.supabase.co', key: 'k' }),
  accessToken: async () => 'tok',
  pushSnapshot: async (cfg, token, snap) => { sb.pushed.push(snap) },
  newInbox: async () => sb.rows,
  markInbox: async (cfg, token, id, status) => { sb.marked.push([id, status]) },
}))
const { syncNow, cloudState, applyInboxItem, dismissInboxItem, _resetCloudForTest, _setStoreForTest } = await import('./cloud-sync.js')

const TODAY = new Date().toISOString().slice(0, 10)
let S
const store = { getState: () => ({ S, update: fn => fn(S) }) }

beforeEach(() => {
  _resetCloudForTest(); _setStoreForTest(store)
  sb.pushed = []; sb.marked = []
  S = { unit: 'kg', workouts: [], runs: [], bodyweight: [], foodLog: {}, routines: [{ id: 'r1', name: 'Push', ex: [] }] }
  sb.rows = [
    { id: 'a', kind: 'food', payload: { meal: 'lunch', name: 'Chicken wrap', kcal: 550, protein: 38 } },
    { id: 'b', kind: 'plan', payload: { kind: 'schedule', routineId: 'missing', on: { date: TODAY } } },
    { id: 'c', kind: 'note', payload: { text: 'Good week.' } },
  ]
})

describe('cloud sync', () => {
  it('sends the profile once, and again only when it changed', async () => {
    await syncNow()
    await syncNow()
    expect(sb.pushed).toHaveLength(1)
    S = { ...S, bodyweight: [{ d: TODAY, w: 89 }] }
    await syncNow()
    expect(sb.pushed).toHaveLength(2)
    expect(cloudState().status.state).toBe('ok')
  })
  it('turns the inbox into cards, answers what cannot apply, and applies or dismisses the rest', async () => {
    await syncNow()
    expect(cloudState().inbox.map(x => x.id)).toEqual(['a', 'c'])
    expect(sb.marked).toEqual([['b', 'dismissed']])                  // no such routine: answered at once
    await applyInboxItem('a')
    expect(S.foodLog[TODAY][0]).toMatchObject({ name: 'Chicken wrap', n: { kcal: 550, protein: 38 } })
    await dismissInboxItem('c')
    expect(sb.marked).toEqual([['b', 'dismissed'], ['a', 'applied'], ['c', 'dismissed']])
    expect(cloudState().inbox).toEqual([])
  })
})
