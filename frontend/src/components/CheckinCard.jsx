import { useNavigate } from 'react-router-dom'
import CardHead from './CardHead.jsx'
import { Button } from './ui.jsx'
import { checkinDue } from '../lib/checkin.js'
import { t } from '../lib/i18n.js'

// GymTrack: the weekly check-in is ready (lib/checkin.js checkinDue): a week since the last one,
// with a weigh-in today or none for over nine days. One tap to it (views/WeeklyCheckIn.jsx).
export default function CheckinCard({ S }) {
  const nav = useNavigate()
  if (!checkinDue(S) || !(S.bodyweight || []).length) return null
  return <div className="card">
    <CardHead icon="scale" tint="var(--teal)" title={t('Your weekly check-in is ready')}
      sub={t('Your weight trend and food this week, and what to change.')} />
    <div className="ai-actions"><Button size="sm" variant="primary" icon="chartLine" onClick={() => nav('/weekly-checkin')}>{t('Open check-in')}</Button></div>
  </div>
}
