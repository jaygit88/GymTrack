import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import Icon from '../components/Icon.jsx'
import CardHead from '../components/CardHead.jsx'
import { Button, Segmented } from '../components/ui.jsx'
import { weeklyCheckin, applySuggestion, finishCheckin, goalRateOf, RATES } from '../lib/checkin.js'
import { aiChatSheet } from '../components/AiChatSheet.jsx'
import { fmtNum, fmtDate } from '../lib/format.js'
import { t, tn } from '../lib/i18n.js'

// GymTrack's weekly check-in (lib/checkin.js): opened after a weigh-in a week from the last one,
// or from its Home card. What the two weeks say (weight trend, food, maintenance), the rate you
// aim for, then suggestions you apply or ignore one by one. Done records the week.

const LB_PER_KG = 2.2046226218

export default function WeeklyCheckIn() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [state, setState] = useState({})          // suggestion id → 'applied' | 'ignored'
  const ci = useMemo(() => weeklyCheckin(S), [S])
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  const w = v => (unit === 'lb' ? Math.round(v * LB_PER_KG * 10) / 10 : v)
  const goal = goalRateOf(S)
  const rateWord = r => (r === 0 ? t('Maintain') : r === 0.25 ? t('Lean gain') : t('Faster gain'))

  const apply = sug => { update(s => { applySuggestion(s, sug) }); setState(x => ({ ...x, [sug.id]: 'applied' })) }
  const ignore = sug => setState(x => ({ ...x, [sug.id]: 'ignored' }))
  const done = () => {
    update(s => finishCheckin(s, ci, Object.keys(state).filter(k => state[k] === 'applied')))
    nav('/')
  }

  const perWeek = ci.weight?.perWeek
  const trendLine = perWeek == null ? t('Weigh in a few more times over the next days for a trend.')
    : Math.abs(perWeek) < 0.05 ? t('Steady over the last two weeks.')
      : t('{0} a week over the last two weeks', (perWeek > 0 ? '+' : '') + fmtNum(w(perWeek)) + ' ' + unit)

  const text = sug => {
    if (sug.kind === 'kcal') return {
      title: t('Calorie target {0} → {1} kcal', fmtNum(sug.from), fmtNum(sug.to)),
      why: sug.goal ? t('You are maintaining at about {0} kcal. Gaining {1} a week takes about {2} a day, plus what exercise adds.',
        fmtNum(sug.maintenance), fmtNum(w(sug.goal)) + ' ' + unit, fmtNum(sug.to))
        : t('You are maintaining at about {0} kcal. Holding your weight takes about {1} a day, plus what exercise adds.', fmtNum(sug.maintenance), fmtNum(sug.to)),
    }
    if (sug.kind === 'protein') return {
      title: sug.from ? t('Protein target {0} → {1} g', sug.from, sug.to) : t('Protein target {0} g', sug.to),
      why: t('1.8 g per kg of your trend weight ({0}) supports muscle growth.', fmtNum(w(sug.kg)) + ' ' + unit),
    }
    if (sug.kind === 'progression') return {
      title: tn('Double progression for {0} lift', 'Double progression for {0} lifts', sug.count),
      why: t('These open at the weight saved in the routine. With double progression the weight goes up once you reach the top of the rep range in every set.'),
    }
    return {
      title: tn('{0} lift has stalled', '{0} lifts have stalled', sug.lifts.length),
      why: sug.lifts.slice(0, 4).map(l => t('{0}: {1} sessions without progress', l.name, l.sessions)).join('. ') + '.',
    }
  }

  return <div className="narrow">
    <div className="hdr">
      <div><h1>{t('Weekly check-in')}</h1><div className="sub">{fmtDate(ci.today, true)}</div></div>
      <button className="iconbtn" onClick={() => nav('/')} aria-label={t('Close')}><Icon name="xmark" /></button>
    </div>

    <div className="card">
      <CardHead icon="scale" tint="var(--teal)" title={t('Weight')}
        sub={ci.weight ? t('Trend {0}, last weigh-in {1}', fmtNum(w(ci.weight.trend)) + ' ' + unit, fmtNum(w(ci.weight.latest)) + ' ' + unit) : t('No weigh-ins yet')} />
      <div className="small">{trendLine}</div>
      <div className="small muted" style={{ marginTop: 4 }}>{t('The trend smooths out day-to-day swings from water and food.')}</div>
    </div>

    <div className="card">
      <CardHead icon="food" tint="var(--orange)" title={t('Food')}
        sub={ci.energy.avgKcal ? t('{0} kcal a day on {1} logged days', fmtNum(ci.energy.avgKcal), ci.energy.foodDays) : t('No food logged in the last two weeks')} />
      {ci.energy.maintenance
        ? <div className="small">{t('That puts your maintenance at about {0} kcal a day.', fmtNum(ci.energy.maintenance))}</div>
        : <div className="small muted">{t('Log food on at least 6 of the 14 days, and weigh in a few times, to work out your maintenance.')}</div>}
    </div>

    <div className="card">
      <CardHead icon="target" tint="var(--acc)" title={t('Your aim')} />
      <Segmented value={goal} onChange={v => update(s => { s.weightGoalRate = v })}
        options={RATES.map(r => ({ value: r, label: rateWord(r) }))} />
      <div className="small muted" style={{ marginTop: 6 }}>{goal === 0 ? t('Hold your weight while you train.') : t('About {0} a week: muscle without much fat.', fmtNum(w(goal)) + ' ' + unit)}</div>
    </div>

    <h4 className="sec">{t('Suggestions')}</h4>
    {!ci.suggestions.length && <div className="card"><div className="small">{t('Nothing to change this week. Keep going.')}</div></div>}
    {ci.suggestions.map(sug => {
      const x = text(sug), st = state[sug.id]
      return <div key={sug.id} className={'card ci-sug' + (st ? ' ' + st : '')}>
        <div className="ci-sug-t">{x.title}</div>
        <div className="small muted">{x.why}</div>
        <div className="ai-actions">
          {st === 'applied' ? <span className="small accent"><Icon name="checkCircle" /> {t('Applied')}</span>
            : st === 'ignored' ? <span className="small muted">{t('Ignored')}</span>
              : sug.kind === 'stalled'
                ? <>
                  <Button size="sm" variant="tinted" icon="sparkles" onClick={() => aiChatSheet({ screen: 'general' })}>{t('Ask GymTrackAI')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => ignore(sug)}>{t('Ignore')}</Button>
                </>
                : <>
                  <Button size="sm" variant="primary" icon="check" onClick={() => apply(sug)}>{t('Apply')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => ignore(sug)}>{t('Ignore')}</Button>
                </>}
        </div>
      </div>
    })}

    <div style={{ height: 8 }} />
    <Button variant="primary" onClick={done}>{t('Done')}</Button>
    <div style={{ height: 24 }} />
  </div>
}
