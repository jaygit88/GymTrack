// GymTrack in Supabase: the few calls the app makes, over Supabase's own REST API (no SDK).
//   auth     sign in with email and password (your one user, made in the dashboard), refresh
//   rest     gymtrack_sync() (supabase/schema.sql), the inbox: read new rows, mark them handled
//
// The project URL and its publishable (anon) key are this phone's settings (localStorage); the
// session's refresh token is kept in Android's secure storage, never the password. Requests go
// through the native HTTP path on the phone (lib/capacitor-fetch.js), so CORS does not apply.
import { secureGet, secureSet, secureRemove } from './coach-secrets.js'

const CFG_KEY = 'gt_supabase'
const SESSION_KEY = 'gt_supabase_session'

const fail = (message, code = 'failed') => Object.assign(new Error(message), { code })

export function loadConfig() {
  try { const c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); return c && c.url && c.key ? c : null } catch { return null }
}
export function saveConfig(c) {
  try { if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c)); else localStorage.removeItem(CFG_KEY) } catch { /* private mode */ }
}
/** "abcd.supabase.co" or a full URL → "https://abcd.supabase.co". */
export function cleanUrl(u) {
  let s = String(u || '').trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^https?:\/\//.test(s)) s = 'https://' + s
  return s.replace(/\/(rest|auth)\/v1.*$/, '')
}

async function request(cfg, path, { method = 'GET', body, token, headers = {}, fetchFn } = {}) {
  const f = fetchFn || (async (u, i) => (await import('./capacitor-fetch.js')).nativeFetch(u, i))
  const res = await f(cfg.url + path, {
    method,
    headers: { apikey: cfg.key, 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) throw fail(data?.msg || data?.message || data?.error_description || data?.error || ('Supabase answered ' + res.status), res.status === 401 ? 'auth' : 'http')
  return data
}

const sessionOf = d => ({ access: d.access_token, refresh: d.refresh_token, expiresAt: Date.now() + (Number(d.expires_in) || 3600) * 1000, userId: d.user?.id, email: d.user?.email })

/** Signs in and keeps the session. Resolves with { userId, email }. */
export async function signIn(cfg, email, password, opts = {}) {
  const d = await request(cfg, '/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password }, fetchFn: opts.fetchFn })
  const s = sessionOf(d)
  await (opts.save || saveSession)(s)
  return { userId: s.userId, email: s.email }
}

export async function signOut() { await secureRemove(SESSION_KEY).catch(() => {}) }

async function saveSession(s) { await secureSet(SESSION_KEY, JSON.stringify(s)) }
async function readSession() { try { return JSON.parse((await secureGet(SESSION_KEY)) || 'null') } catch { return null } }

/** A live access token, refreshed when it is about to run out; null when not signed in. */
export async function accessToken(cfg, opts = {}) {
  const s = await (opts.read || readSession)()
  if (!s?.refresh) return null
  if (s.access && s.expiresAt - Date.now() > 60000) return s.access
  const d = await request(cfg, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh }, fetchFn: opts.fetchFn })
  const next = { ...sessionOf(d), userId: s.userId, email: s.email }
  await (opts.save || saveSession)(next)
  return next.access
}

export async function signedInAs() { const s = await readSession(); return s?.refresh ? { userId: s.userId, email: s.email } : null }

/** Replaces this user's rows with the snapshot (lib/cloud-rows.js cloudSnapshot). */
export async function pushSnapshot(cfg, token, snapshot, opts = {}) {
  return request(cfg, '/rest/v1/rpc/gymtrack_sync', { method: 'POST', token, body: { snapshot }, fetchFn: opts.fetchFn })
}

/** The inbox rows waiting for an answer, oldest first. */
export async function newInbox(cfg, token, opts = {}) {
  const rows = await request(cfg, '/rest/v1/inbox?status=eq.new&order=created_at.asc&select=id,kind,payload,created_at', { token, fetchFn: opts.fetchFn })
  return Array.isArray(rows) ? rows : []
}

/** Marks an inbox row applied or dismissed. */
export async function markInbox(cfg, token, id, status, opts = {}) {
  return request(cfg, '/rest/v1/inbox?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH', token, body: { status, handled_at: new Date().toISOString() }, headers: { Prefer: 'return=minimal' }, fetchFn: opts.fetchFn,
  })
}
