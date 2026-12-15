import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useRole } from '../auth/role'
import { ColumnChart, LOSS, SERIES } from '../components/charts'
import { Card, Empty, Page } from '../components/ui'
import { useFarm } from '../data'
import { useI18n, type Key } from '../i18n'
import { forSection, investmentRecovery, ledger, monthly, summarise, type MoneyGroup } from '../logic/finance'
import { balance } from '../logic/dairy'
import { isCattle, type Section } from '../db/types'
import { CAPITAL_CATEGORIES, countsInProfit, expenseKind } from '../db/types'
import { fmtDate, today } from '../lib/dates'
import { useSpreadNow } from './Spread'
import { fmtPKR } from '../lib/format'

function compact(n: number) {
  const a = Math.abs(n)
  const s = a >= 100000 ? `${Math.round(a / 1000) / 100}L` : a >= 1000 ? `${Math.round(a / 100) / 10}k` : String(Math.round(a))
  return (n < 0 ? '−' : '') + s
}

/** How categories are grouped on screen. 'big' = buildings, machinery and tools: costs, but listed on their own. */
type ShownGroup = MoneyGroup | 'big'
const GROUPS: ShownGroup[] = ['income', 'running', 'big', 'livestock', 'capital']
const BIG = new Set<string>(CAPITAL_CATEGORIES.filter(countsInProfit))
function groupOf(c: string): ShownGroup {
  if (c === 'sales' || c === 'wool' || c === 'milk') return 'income'
  if (c === 'animals') return 'livestock'
  if (c === 'land') return 'capital'
  return BIG.has(c) ? 'big' : 'running'
}

export function Money() {
  const { t } = useI18n()
  const data = useFarm()
  const { isOwner } = useRole()
  const all = useMemo(() => ledger(data), [data])
  const hasDairy = data.animals.some((a) => isCattle(a.species)) || data.customers.length > 0
  const [section, setSection] = useState<Section | 'all'>('all')
  const entries = useMemo(() => forSection(all, section), [all, section])
  const owed = data.customers.reduce((s, c) => s + Math.max(0, balance(c.id, data)), 0)
  const thisYear = today().slice(0, 4)
  // spread costs reach into future years; only years up to this one are offered
  const years = Array.from(new Set([thisYear, ...entries.map((e) => e.date.slice(0, 4))])).filter((y) => y <= thisYear).sort().reverse()
  const [year, setYear] = useState(thisYear)
  const [month, setMonth] = useState<string | null>(null)
  const months = useMemo(() => monthly(entries, year), [entries, year])
  const period = month ?? year
  const sum = summarise(entries, period)
  const spreadNow = useSpreadNow()
  const recovery = useMemo(() => investmentRecovery(entries, today()), [entries])

  const recent = [
    ...data.sales.map((s) => ({ id: s.id, date: s.date, text: `💰 ${data.animalsById.get(s.animalId)?.tag ?? '?'} · ${t(`reason_${s.reason}`)}`, amount: s.price, income: true, link: `/sale?id=${s.id}` })),
    ...data.expenses.map((x) => ({ id: x.id, date: x.date, text: `${expenseKind(x.category) === 'capital' ? '🏗️' : '🧾'} ${t(`cat_${x.category}`)}${x.note ? ` · ${x.note}` : ''}${x.hasPhoto ? ' 📎' : ''}`, amount: x.amount, income: false, link: `/expense?id=${x.id}` })),
  ]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 30)

  return (
    <Page title={t('money')}>
      <div className="row-actions">
        <Link to="/sale" className="btn btn-secondary">💰 {t('rec_sale')}</Link>
        <Link to="/expense" className="btn btn-primary">🧾 {t('rec_expense')}</Link>
      </div>
      <Link to="/expense?kind=capital" className="btn btn-secondary btn-block">🏗️ {t('kind_capital')}</Link>

      {isOwner ? (
        <>
          {hasDairy && (
            <div className="chips scroll">
              {(['all', 'dairy', 'small'] as const).map((x) => (
                <button key={x} className={`chip${section === x ? ' on' : ''}`} onClick={() => setSection(x)}>{t(`sec_${x}`)}</button>
              ))}
            </div>
          )}
          {section !== 'all' && <p className="muted small">{t('section_note')}</p>}
          <div className="chips scroll">
            {years.map((y) => (
              <button key={y} className={`chip${y === year ? ' on' : ''}`} onClick={() => { setYear(y); setMonth(null) }}>{y}</button>
            ))}
          </div>
          <Card title={`${t('profit_loss')} · ${month ? `${month.slice(5)}/${month.slice(0, 4)}` : year}`}>
            <div className="stat-grid three">
              <div className="stat"><span className="stat-label">{t('income')}</span><span className="stat-value small-val">{fmtPKR(sum.income)}</span></div>
              <div className="stat"><span className="stat-label">{t('running_costs')}</span><span className="stat-value small-val">{fmtPKR(sum.running)}</span></div>
              <div className="stat">
                <span className="stat-label">{sum.profit >= 0 ? t('profit') : t('loss')}</span>
                <span className={`stat-value small-val ${sum.profit >= 0 ? 'pos' : 'neg'}`}>{sum.profit >= 0 ? '▲' : '▼'} {fmtPKR(Math.abs(sum.profit))}</span>
              </div>
            </div>
            <p className="muted small">{t('profit_note')}</p>
            {section !== 'small' && owed > 0 && <div className="kv"><span className="muted">{t('owed_by_customers')}</span><b>{fmtPKR(owed)}</b></div>}
          </Card>
          {(sum.livestock > 0 || sum.capital > 0) && (
            <Card title={`${t('investments')} · ${month ? `${month.slice(5)}/${month.slice(0, 4)}` : year}`}>
              <div className="stat-grid">
                <div className="stat"><span className="stat-label">🐑 {t('invest_animals')}</span><span className="stat-value small-val">{fmtPKR(sum.livestock)}</span></div>
                <div className="stat"><span className="stat-label">🌾 {t('invest_farm')}</span><span className="stat-value small-val">{fmtPKR(sum.capital)}</span></div>
              </div>
            </Card>
          )}
          <Card title={`📆 ${t('spread_costs')}`}>
            {spreadNow.list.length ? (
              <>
                <div className="kv"><span className="muted">{t('spread_this_month')}</span><b>{fmtPKR(spreadNow.thisMonth)}</b></div>
                <div className="kv"><span className="muted">{t('spread_still_to_come')}</span><b>{fmtPKR(spreadNow.left)}</b></div>
                {spreadNow.list.map((g) => (
                  <div key={`${g.category}${g.label}`} className="kv small">
                    <span>{t(`cat_${g.category}` as Key)}{g.label ? ` · ${g.label}` : ''}{g.n ? <span className="muted"> ({g.n}/{g.of})</span> : null}</span>
                    <span>{fmtPKR(g.thisMonth)} / {t('month').toLowerCase()}</span>
                  </div>
                ))}
              </>
            ) : <p className="muted small">{t('spread_none_yet')}</p>}
            <Link to="/money/spread" className="btn btn-secondary btn-block">⚙️ {t('spread_settings')}</Link>
          </Card>
          {recovery.invested > 0 && (
            <Card title={t('invest_recovered')}>
              <div className="kv"><span className="muted">{t('invest_total')}</span><b>{fmtPKR(recovery.invested)}</b></div>
              <div className="kv"><span className="muted">{t('earned_back')}</span><b className="pos">{fmtPKR(recovery.earned)}</b></div>
              <div className="invest-meter" role="img" aria-label={t('recovered_pct', { p: recovery.pct ?? 0 })}>
                <span style={{ width: `${recovery.pct ?? 0}%` }} />
              </div>
              <b>{t('recovered_pct', { p: recovery.pct ?? 0 })}</b>
            </Card>
          )}
          <Card title={t('monthly_profit')}>
            <ColumnChart
              data={months.map((m) => ({ label: m.month.slice(5), value: m.profit, tip: `${m.month.slice(5)}/${year}: ${t('income')} ${fmtPKR(m.income)} · ${t('running_costs')} ${fmtPKR(m.running)} · ${m.profit >= 0 ? t('profit') : t('loss')} ${fmtPKR(Math.abs(m.profit))}` }))}
              fmtY={compact}
              colorFor={(v) => (v >= 0 ? SERIES[0] : LOSS)}
            />
            <table className="table">
              <thead><tr><th>{t('month')}</th><th className="num">{t('income')}</th><th className="num">{t('running_costs')}</th><th className="num">{t('profit')}</th><th className="num">{t('investments')}</th></tr></thead>
              <tbody>
                {months.filter((m) => m.income || m.running || m.livestock || m.capital).map((m) => (
                  <tr key={m.month} className={month === m.month ? 'on' : ''} onClick={() => setMonth(month === m.month ? null : m.month)}>
                    <td>{m.month.slice(5)}/{m.month.slice(2, 4)}</td>
                    <td className="num">{compact(m.income)}</td>
                    <td className="num">{compact(m.running)}</td>
                    <td className={`num ${m.profit >= 0 ? 'pos' : 'neg'}`}>{compact(m.profit)}</td>
                    <td className="num">{m.livestock + m.capital ? compact(m.livestock + m.capital) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title={`${t('by_category')} · ${month ? `${month.slice(5)}/${month.slice(0, 4)}` : t('whole_year', { y: year })}`}>
            <p className="muted small">{month ? t('by_category_month_help') : t('by_category_year_help')}</p>
            {Object.keys(sum.byCategory).length ? (
              GROUPS.map((g) => {
                const rows = Object.entries(sum.byCategory).filter(([c]) => groupOf(c) === g).sort((a, b) => b[1] - a[1])
                if (!rows.length) return null
                const max = Math.max(...rows.map((r) => r[1]))
                return (
                  <div key={g}>
                    <p className="cat-group">{t(`grp_${g}`)}</p>
                    {rows.map(([c, v]) => (
                      <div key={c} className="cat-row">
                        <span>{t(`cat_${c}` as Key)}</span>
                        <span className="cat-bar"><span style={{ width: `${(v / max) * 100}%`, background: g === 'income' ? SERIES[0] : g === 'running' || g === 'big' ? '#c3c2b7' : '#86b6ef' }} /></span>
                        <b className="num">{fmtPKR(v)}</b>
                      </div>
                    ))}
                  </div>
                )
              })
            ) : <Empty />}
          </Card>
        </>
      ) : (
        <p className="muted">🔒 {t('owner_only')}</p>
      )}

      <Card title={t('recent_entries')}>
        {recent.length ? (
          <div className="list">
            {recent.map((r) => (
              <Link key={r.id} to={r.link} className="list-row">
                <span className="grow">
                  <span className="muted small">{fmtDate(r.date)}</span>
                  <span className="sub">{r.text}</span>
                </span>
                <b className={r.income ? 'pos' : ''}>{r.income ? '+' : '−'}{fmtPKR(r.amount)}</b>
              </Link>
            ))}
          </div>
        ) : <Empty />}
      </Card>
    </Page>
  )
}
