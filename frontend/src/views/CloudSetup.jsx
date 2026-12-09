import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { Button, Section, Row, TextField } from '../components/ui.jsx'
import { useUI } from '../store/useUI.js'
import { loadConfig, saveConfig, cleanUrl, signIn, signOut, signedInAs } from '../lib/supabase.js'
import { cloudState, onCloudChange, syncNow } from '../lib/cloud-sync.js'
import { fmtDate, isoOf } from '../lib/format.js'
import { t } from '../lib/i18n.js'

// Settings → Data & backup → Claude & Supabase: your own Supabase project, so Claude can read your
// training, food, runs and weight, and leave changes in the inbox (lib/cloud-sync.js,
// supabase/schema.sql). The steps are in the repository's docs/SUPABASE.md.

const GUIDE = 'https://github.com/jaygit88/GymTrack/blob/main/docs/SUPABASE.md'

export default function CloudSetup() {
  const nav = useNavigate()
  const toast = useUI(s => s.toast)
  const cfg0 = loadConfig()
  const [url, setUrl] = useState(cfg0?.url || '')
  const [key, setKey] = useState(cfg0?.key || '')
  const [email, setEmail] = useState(cfg0?.email || '')
  const [password, setPassword] = useState('')
  const [who, setWho] = useState(null)
  const [busy, setBusy] = useState(false)
  const [st, setSt] = useState(cloudState())
  useEffect(() => { signedInAs().then(setWho); return onCloudChange(setSt) }, [])

  const connect = async () => {
    const cfg = { url: cleanUrl(url), key: key.trim(), email: email.trim() }
    if (!cfg.url || !cfg.key || !cfg.email || !password) { toast(t('Fill in all four, then connect.')); return }
    setBusy(true)
    try {
      const me = await signIn(cfg, cfg.email, password)
      saveConfig(cfg); setPassword(''); setWho(me)
      await syncNow({ force: true })
      const s = cloudState().status
      toast(s.state === 'ok' ? t('Connected. Your data is in Supabase.') : t('Signed in, but the first sync failed: {0}', s.error || ''))
    } catch (e) { toast(e?.message || t('Could not sign in')) }
    setBusy(false)
  }
  const disconnect = async () => { await signOut(); saveConfig(null); setWho(null); toast(t('Disconnected. Your data stays in Supabase until you delete it there.')) }

  const s = st.status
  const statusLine = s.state === 'syncing' ? t('Syncing…')
    : s.state === 'error' ? t('Last sync failed: {0}', s.error || '')
      : s.at ? t('Synced {0} at {1}', fmtDate(isoOf(new Date(s.at)), true), new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))
        : t('Not synced yet')

  return <div className="narrow">
    <div className="row" style={{ gap: 12, alignItems: 'center', margin: '8px 0 12px' }}>
      <button className="iconbtn" data-back="/settings/data" onClick={() => nav('/settings/data')} aria-label={t('Back')}><Icon name="chevronLeft" /></button>
      <h1 style={{ margin: 0, fontSize: 'var(--fs-title2, 24px)' }}>{t('Claude & Supabase')}</h1>
    </div>
    <p className="small muted">{t('Copies your training, food, runs and weight to your own Supabase database, so Claude can read them from any chat. What Claude wants to change arrives on Home as a card you apply or dismiss.')}</p>

    {who ? <>
      <Section title={t('Connected')}>
        <Row icon="checkCircle" iconTint="var(--green)" title={who.email || t('Signed in')} subtitle={statusLine} />
        <Row icon="reset" iconTint="var(--blue)" title={t('Sync now')} accessory="chevron" onClick={() => syncNow({ force: true })} />
        <Row icon="xmark" iconTint="var(--red)" title={t('Disconnect')} accessory="chevron" onClick={disconnect} />
      </Section>
    </> : <>
      <Section title={t('Your Supabase project')} footer={t('Project URL and publishable key: Supabase, Project Settings, API. The email and password are the user you added under Authentication.')}>
        <Row title={t('Project URL')}><TextField value={url} onChange={e => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" autoCapitalize="none" autoCorrect="off" /></Row>
        <Row title={t('Publishable key')}><TextField value={key} onChange={e => setKey(e.target.value)} placeholder="sb_publishable_…" autoCapitalize="none" autoCorrect="off" /></Row>
        <Row title={t('Email')}><TextField value={email} onChange={e => setEmail(e.target.value)} type="email" autoCapitalize="none" /></Row>
        <Row title={t('Password')}><TextField value={password} onChange={e => setPassword(e.target.value)} type="password" /></Row>
      </Section>
      <Button variant="primary" disabled={busy} onClick={connect}>{busy ? t('Connecting…') : t('Connect')}</Button>
      <div style={{ height: 10 }} />
    </>}
    <Button variant="ghost" icon="info" onClick={() => window.open(GUIDE, '_blank')}>{t('Setup steps')}</Button>
  </div>
}
