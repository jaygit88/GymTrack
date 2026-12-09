import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import { cloudState, onCloudChange, applyInboxItem, dismissInboxItem } from '../lib/cloud-sync.js'
import { exerciseLine } from '../lib/ai-plan.js'
import { MEAL_LABEL } from './FoodSheets.jsx'
import { fmtDate, fmtNum, todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import '../coach.css'

// GymTrack: what Claude left in your Supabase inbox (lib/cloud-inbox.js), one card each on Home:
// a food to log, a routine to save or put on a day, a weigh-in, or a note. Apply makes the change;
// Dismiss leaves everything as it is. Either way the row is answered and does not come back.

const DAY_NAME = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' }

function Body({ card, unit }) {
  const today = todayISO()
  const when = d => (d === today ? t('Today') : fmtDate(d, true))
  if (card.kind === 'food') return <>
    <div className="ai-prop-t">{t('Log {0}', card.name)}</div>
    <div className="small muted">{when(card.d)} · {t(MEAL_LABEL[card.meal])} · {t('{0} kcal', fmtNum(card.kcal))} · {t('{0} g protein', fmtNum(card.protein))}</div>
  </>
  if (card.kind === 'weigh_in') return <>
    <div className="ai-prop-t">{t('Weigh-in of {0}', fmtNum(card.weight) + ' ' + unit)}</div>
    <div className="small muted">{when(card.d)}</div>
  </>
  if (card.kind === 'note') return <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{card.text}</div>
  const p = card.proposal
  const on = !p.on ? null : p.on.date ? (p.on.date === today ? t('Just for today. Your usual plan stays as it is.') : t('On {0} only. Your usual plan stays as it is.', fmtDate(p.on.date, true)))
    : t('Every {0}', p.on.weekdays.map(w => t(DAY_NAME[w])).join(', '))
  return <>
    <div className="ai-prop-t">{p.kind === 'newRoutine' ? t('New routine: {0}', p.name) : p.kind === 'editRoutine' ? t('Change “{0}”', p.name) : t('Put a routine on your plan')}</div>
    {p.exercises && <ul className="ai-prop-ex">{p.exercises.map(e => <li key={e.id}>{exerciseLine(e, unit)}</li>)}</ul>}
    {on && <div className="small muted"><Icon name="calendar" /> {on}</div>}
  </>
}

export default function CloudInbox({ S }) {
  const [items, setItems] = useState(cloudState().inbox)
  const [busy, setBusy] = useState(null)
  useEffect(() => onCloudChange(st => setItems(st.inbox)), [])
  if (!items.length) return null
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  const act = async (id, fn) => { setBusy(id); try { await fn(id) } catch { /* answered on the next sync */ } setBusy(null) }
  return <>{items.map(x => <div key={x.id} className="card ai-prop">
    <div className="pcard-eyebrow"><Icon name="sparkles" /> {t('From Claude')}</div>
    <Body card={x.card} unit={unit} />
    <div className="ai-actions">
      {x.card.kind === 'note'
        ? <Button size="sm" variant="ghost" disabled={busy === x.id} onClick={() => act(x.id, dismissInboxItem)}>{t('Done')}</Button>
        : <>
          <Button size="sm" variant="primary" icon="check" disabled={busy === x.id} onClick={() => act(x.id, applyInboxItem)}>{t('Apply')}</Button>
          <Button size="sm" variant="ghost" disabled={busy === x.id} onClick={() => act(x.id, dismissInboxItem)}>{t('Dismiss')}</Button>
        </>}
    </div>
  </div>)}</>
}
