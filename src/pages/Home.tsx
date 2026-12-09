import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { SyncBadge } from '../components/SyncBadge'
import { LineChart, SERIES, SplitBar } from '../components/charts'
import { Card, Page } from '../components/ui'
import { useFarm } from '../data'
import { useI18n } from '../i18n'
import { useRole } from '../auth/role'
import { computeAlerts } from '../logic/alerts'
import { alertText } from '../logic/alertText'
import { ledger, summarise } from '../logic/finance'
import { todayChecklist, upcoming } from '../logic/upcoming'
import { fmtDate } from '../lib/dates'
import { headcount, herdOverTime, last12Months } from '../logic/stats'
import { today } from '../lib/dates'
import { fmtNum, fmtPKR, speciesIcon } from '../lib/format'
import { SPECIES, isCattle } from '../db/types'
import { balance, cowsInMilk, milkByDay } from '../logic/dairy'
import logo from '../assets/logo.png'

const AGE_COLORS = ['#86b6ef', '#3987e5', '#1c5cab', '#c3c2b7'] // sequential blue (young → adult), grey = unknown


function monthLabel(i: number, months: string[]) {
  const m = months[i]
  if (!m) return ''
  return `${m.slice(5, 7)}/${m.slice(2, 4)}`
}

export function Home() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const alerts = useMemo(() => computeAlerts(data, now), [data, now])
  const hc = useMemo(() => headcount(data.animals, now), [data, now])
  const y = useMemo(() => last12Months(data, now), [data, now])
  const growth = useMemo(() => herdOverTime(data.animals, 24, now), [data, now])
  const months = growth.map((g) => g.month)
  const hasGrowth = growth.some((g) => g.goat || g.sheep || g.cow || g.buffalo)
  // Show goats and sheep always; cows and buffalo once the farm has any.
  const shownSpecies = SPECIES.filter((s) => !isCattle(s) || data.animals.some((a) => a.species === s))
  const hasCattle = shownSpecies.some(isCattle)
  const milkToday = useMemo(() => milkByDay(data.milk).get(now) ?? 0, [data.milk, now])
  const inMilk = useMemo(() => cowsInMilk(data).length, [data])
  const owed = useMemo(() => data.customers.reduce((s, c) => s + Math.max(0, balance(c.id, data)), 0), [data])
  const { isOwner } = useRole()
  const money = useMemo(() => summarise(ledger(data), now.slice(0, 7)), [data, now])
  const checklist = useMemo(() => todayChecklist(data, now), [data, now])
  const soon = useMemo(() => upcoming(data, now), [data, now])

  return (
    <div className="page">
      <header className="topbar home-top">
        <h1 className="brand"><img src={logo} alt="" /> {t('app_name')}</h1>
        <SyncBadge />
        <InboxBell count={alerts.length} urgent={alerts.some((a) => a.level === 'red')} />
      </header>
      <main className="content">
        {checklist.length > 0 && (
          <Card title={`✅ ${t('today')}`}>
            <div className="list">
              {checklist.map((c) => (
                <Link key={c.id} to={c.link} className={`list-row check-row${c.done ? ' done' : ''}`}>
                  <span className="check-box" aria-hidden>{c.done ? '✓' : ''}</span>
                  <span className="grow">{t(c.key, c.params)}</span>
                  {!c.done && <span className="muted">›</span>}
                </Link>
              ))}
            </div>
          </Card>
        )}

        <Card title={`📅 ${t('coming_up')}`}>
          {soon.length ? (
            <div className="list">
              {soon.slice(0, 10).map((u) => (
                <Link key={u.id} to={u.link} className="list-row">
                  <span className="up-date">{fmtDate(u.date).slice(0, 5)}</span>
                  <span className="grow">{u.icon} {t(u.key, u.params)}</span>
                </Link>
              ))}
            </div>
          ) : <p className="muted">{t('nothing_coming')}</p>}
        </Card>

        {isOwner && (
          <Link to="/money" className="card month-card">
            <h2 className="card-title">💰 {t('dash_money', { m: `${now.slice(5, 7)}/${now.slice(0, 4)}` })}</h2>
            <div className="stat-grid three">
              <div className="stat"><span className="stat-label">{t('income')}</span><span className="stat-value small-val">{fmtPKR(money.income)}</span></div>
              <div className="stat"><span className="stat-label">{t('running_costs')}</span><span className="stat-value small-val">{fmtPKR(money.running)}</span></div>
              <div className="stat">
                <span className="stat-label">{money.profit >= 0 ? t('profit') : t('loss')}</span>
                <span className={`stat-value small-val ${money.profit >= 0 ? 'pos' : 'neg'}`}>{money.profit >= 0 ? '▲' : '▼'} {fmtPKR(Math.abs(money.profit))}</span>
              </div>
            </div>
          </Link>
        )}

        <Link to="/summary" className="btn btn-secondary btn-block">📋 {t('farm_summary')}</Link>

        <Card title={t('dash_herd')}>
          <div className="hero">
            <span className="hero-num">{hc.total}</span>
            <span className="muted">{t('dash_total')}</span>
          </div>
          <div className="stat-grid">
            {shownSpecies.map((s) => (
              <Link to={`/animals?species=${s}`} key={s} className="stat">
                <span className="stat-label">{speciesIcon(s)} {t(`${s}_pl`)}</span>
                <span className="stat-value">{hc.bySpecies[s].total}</span>
                <span className="muted small">
                  ♀ {hc.bySpecies[s].F} · ♂ {hc.bySpecies[s].M}
                </span>
              </Link>
            ))}
          </div>
          <h3 className="sub-title">{t('dash_age')}</h3>
          <SplitBar
            parts={(['young', 'grower', 'adult', 'unknown'] as const).map((k, i) => ({ value: hc.byAge[k], color: AGE_COLORS[i], label: t(`age_${k}`) }))}
          />
          <ul className="age-list">
            {(['young', 'grower', 'adult', 'unknown'] as const)
              .filter((k) => k !== 'unknown' || hc.byAge.unknown)
              .map((k) => (
                <li key={k}>
                  <span className="legend-swatch" style={{ background: AGE_COLORS[['young', 'grower', 'adult', 'unknown'].indexOf(k)] }} />
                  <span>{t(`age_${k}`)}</span>
                  <b>{hc.byAge[k]}</b>
                </li>
              ))}
          </ul>
        </Card>

        {hasCattle && (
          <Link to="/dairy" className="card dairy-card">
            <h2 className="card-title">🐄 {t('dairy')}</h2>
            <div className="stat-grid three">
              <div className="stat"><span className="stat-label">{t('milk_today')}</span><span className="stat-value small-val">{fmtNum(milkToday)} L</span></div>
              <div className="stat"><span className="stat-label">{t('in_milk')}</span><span className="stat-value small-val">{inMilk}</span></div>
              <div className="stat"><span className="stat-label">{t('owed_by_customers')}</span><span className="stat-value small-val">{fmtPKR(owed)}</span></div>
            </div>
          </Link>
        )}

        <Card title={t('dash_12m')}>
          <div className="stat-grid three">
            <div className="stat">
              <span className="stat-label">{t('dash_born')}</span>
              <span className="stat-value">{y.bornAlive + y.bornDead}</span>
              <span className="muted small">{t('n_born', { a: y.bornAlive, d: y.bornDead })}</span>
            </div>
            <div className="stat">
              <span className="stat-label">{t('dash_deaths')}</span>
              <span className="stat-value">{y.deaths}</span>
            </div>
            <div className="stat">
              <span className="stat-label">{t('dash_mortality')}</span>
              <span className="stat-value">{y.mortalityPct === null ? '—' : `${y.mortalityPct}%`}</span>
              <span className="muted small">{t('dash_mortality_help')}</span>
            </div>
          </div>
        </Card>

        {hasGrowth && (
          <Card title={t('dash_growth')}>
            <LineChart
              series={[
                ...shownSpecies.map((s, i) => ({ label: t(`${s}_pl`), color: SERIES[i], lines: [{ label: t(`${s}_pl`), points: growth.map((g, j) => ({ x: j, y: g[s] })) }] })),
              ]}
              fmtX={(x) => monthLabel(Math.round(x), months)}
              fmtY={(v) => String(Math.round(v))}
              endLabels
            />
          </Card>
        )}
      </main>
    </div>
  )
}

function InboxBell({ count, urgent }: { count: number; urgent: boolean }) {
  const { t } = useI18n()
  return (
    <Link to="/inbox" className="icon-btn bell" aria-label={`${t('inbox')} (${count})`}>
      🔔
      {count > 0 && <span className={`bell-count${urgent ? ' urgent' : ''}`}>{count > 99 ? '99+' : count}</span>}
    </Link>
  )
}

/** Everything that needs doing: the same list the daily phone reminder sends. */
export function Inbox() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const alerts = useMemo(() => computeAlerts(data, now), [data, now])
  return (
    <Page title={`🔔 ${t('inbox')}${alerts.length ? ` (${alerts.length})` : ''}`}>
      {alerts.length === 0 && <p className="all-good">✓ {t('all_good')}</p>}
      <ul className="alerts">
        {alerts.map((a) => (
          <li key={a.id}>
            <Link to={a.link} className={`alert alert-${a.level}`}>
              <span className="alert-dot" aria-hidden>{a.level === 'red' ? '●' : a.level === 'amber' ? '▲' : '○'}</span>
              <span>
                {alertText(t, a)}
                {a.tags && <span className="sub tag-list">{a.tags.slice(0, 12).join(', ')}{a.tags.length > 12 ? ' …' : ''}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {alerts.length > 0 && <p className="muted small">{t('inbox_help')}</p>}
    </Page>
  )
}
