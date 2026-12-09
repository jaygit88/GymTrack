// GymTrack in Supabase, the running part: after a change (15 s later, so a workout's ticks go up
// as one) and when the app comes back to the screen, the profile goes up as one snapshot
// (lib/cloud-rows.js → gymtrack_sync), and the inbox is read: what Claude left there becomes
// cards on Home (components/CloudInbox.jsx), each applied or dismissed by you.
//
// Off until Settings → Claude & Supabase is set up and signed in. A snapshot that has not
// changed is not sent again. Failures wait for the next change; Settings shows the last one.
import { loadConfig, accessToken, pushSnapshot, newInbox, markInbox } from './supabase.js'
import { cloudSnapshot } from './cloud-rows.js'
import { checkInbox, applyInbox } from './cloud-inbox.js'

const DEBOUNCE_MS = 15000

let store = null
let lastSent = null
let timer = null
let running = null
let status = { state: 'off', at: 0, error: null }
let inbox = []                                  // [{ id, created_at, card }]
const listeners = new Set()
const emit = () => { for (const l of listeners) l({ status, inbox }) }

export const cloudState = () => ({ status, inbox })
export function onCloudChange(fn) { listeners.add(fn); return () => listeners.delete(fn) }

function setStatus(next) { status = { ...status, ...next }; emit() }

/** Sends the snapshot (when it changed) and reads the inbox. Resolves when done; never throws. */
export function syncNow({ force = false } = {}) {
  if (running) return running
  running = (async () => {
    const cfg = loadConfig()
    if (!cfg || !store) { setStatus({ state: 'off' }); return }
    try {
      const token = await accessToken(cfg)
      if (!token) { setStatus({ state: 'off' }); return }
      setStatus({ state: 'syncing' })
      const S = store.getState().S
      const snap = cloudSnapshot(S)
      const json = JSON.stringify(snap)
      if (force || json !== lastSent) { await pushSnapshot(cfg, token, snap); lastSent = json }
      await readInbox(cfg, token)
      setStatus({ state: 'ok', at: Date.now(), error: null })
    } catch (e) {
      setStatus({ state: 'error', error: e?.message || String(e) })
    }
  })().finally(() => { running = null })
  return running
}

async function readInbox(cfg, token) {
  const rows = await newInbox(cfg, token)
  const S = store.getState().S
  const next = []
  for (const row of rows) {
    const card = checkInbox(S, row)
    // A row that cannot be applied (no such routine, a weight no one weighs) is answered as
    // dismissed, so it does not come back every time.
    if (!card.ok) { await markInbox(cfg, token, row.id, 'dismissed').catch(() => {}); continue }
    next.push({ id: row.id, created_at: row.created_at, card })
  }
  inbox = next
  emit()
}

async function answer(id, status) {
  const cfg = loadConfig()
  const token = cfg && await accessToken(cfg)
  if (token) await markInbox(cfg, token, id, status)
  inbox = inbox.filter(x => x.id !== id)
  emit()
}

/** Applies an inbox card to the profile and marks it applied. */
export async function applyInboxItem(id) {
  const item = inbox.find(x => x.id === id)
  if (!item || !store) return
  store.getState().update(s => { applyInbox(s, item.card) })
  await answer(id, 'applied')
}
export const dismissInboxItem = id => answer(id, 'dismissed')

/** Starts watching the store; returns a stop function. */
export function startCloudSync({ useStore }) {
  store = useStore
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => syncNow(), DEBOUNCE_MS) }
  const off = useStore.subscribe((s, prev) => { if (s.S !== prev.S && !s.tourSandbox) schedule() })
  const onVisible = () => { if (document.visibilityState === 'visible') syncNow() }
  document.addEventListener('visibilitychange', onVisible)
  syncNow()
  return () => { off(); clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible) }
}

// Test seams.
export function _resetCloudForTest() { store = null; lastSent = null; inbox = []; status = { state: 'off', at: 0, error: null }; clearTimeout(timer) }
export function _setStoreForTest(s) { store = s }
