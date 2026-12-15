import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useRole } from '../auth/role'
import { Card, Choice, Empty, Page, toast } from '../components/ui'
import { useFarm } from '../data'
import { add, update } from '../db/db'
import { CAPITAL_CATEGORIES, countsInProfit, type Expense } from '../db/types'
import { useI18n, type T } from '../i18n'
import { FINANCE_SETTINGS, ledger, type Entry } from '../logic/finance'
import { fmtDate, today } from '../lib/dates'
import { fmtPKR } from '../lib/format'

/** Spread choices in months (0 = don't spread). */
export const SPREAD_OPTIONS = [0, 12, 24, 36, 60, 120, 240]

export function spreadLabel(t: T, months: number): string {
  if (!months) return t('spread_none')
  if (months % 12 === 0) return months === 12 ? t('one_year') : t('n_years', { n: months / 12 })
  return t('n_months', { n: months })
}

/** Usual life of each kind of big purchase, offered as the first choice. */
export const SUGGESTED_SPREAD: Partial<Record<string, number>> = {
  building: 120, machinery: 60, water: 120, fencing: 60, vehicle: 60, capital_other: 36,
}

/** The spread choice for one expense or for animals bought. */
export function SpreadChoice({ value, onChange, amount }: { value: number; onChange: (m: number) => void; amount?: number }) {
  const { t } = useI18n()
  return (
    <>
      <Choice value={value} onChange={onChange} cols={4} options={SPREAD_OPTIONS.map((m) => ({ value: m, label: spreadLabel(t, m) }))} />
      {amount && value > 1 ? <p className="muted small">= {fmtPKR(Math.floor(amount / value))} {t('per_month_for', { n: value })}</p> : null}
    </>
  )
}

/** Where to set spreading for animals bought and for every big purchase already entered. */
export function SpreadPage() {
  const { t } = useI18n()
  const data = useFarm()
  const { isOwner } = useRole()
  const settings = data.settings.find((s) => s.id === FINANCE_SETTINGS)
  const animalMonths = settings?.animalSpreadMonths ?? 0
  const bought = data.animals.filter((a) => a.source === 'bought' && a.purchasePrice && a.purchaseDate)
  const boughtTotal = bought.reduce((s, a) => s + (a.purchasePrice ?? 0), 0)
  const big = data.expenses
    .filter((x) => (CAPITAL_CATEGORIES as readonly string[]).includes(x.category) && countsInProfit(x.category))
    .sort((a, b) => (a.date < b.date ? 1 : -1))

  const setAnimals = async (m: number) => {
    if (settings) await update('settings', FINANCE_SETTINGS, { animalSpreadMonths: m })
    else await add('settings', { id: FINANCE_SETTINGS, animalSpreadMonths: m })
    toast(t('saved'))
  }
  const setExpense = async (x: Expense, m: number) => {
    await update('expenses', x.id, { spreadMonths: m || undefined })
    toast(t('saved'))
  }

  if (!isOwner) return <Page title={t('spread_costs')}><p className="muted">🔒 {t('owner_only')}</p></Page>
  return (
    <Page title={`📆 ${t('spread_costs')}`}>
      <p className="muted small">{t('spread_help')}</p>
      <Card title={`🐐 ${t('grp_livestock')}`}>
        <p className="muted small">{bought.length ? t('animals_bought_total', { n: bought.length, rs: fmtPKR(boughtTotal) }) : t('no_animals_bought')}</p>
        <SpreadChoice value={animalMonths} onChange={(m) => void setAnimals(m)} />
        <p className="muted small">{animalMonths > 1 ? t('spread_animals_on', { y: spreadLabel(t, animalMonths) }) : t('spread_animals_off')}</p>
      </Card>
      <Card title={`🏗️ ${t('grp_big')}`}>
        {big.length ? (
          big.map((x) => (
            <div key={x.id} className="spread-item">
              <div className="kv">
                <Link to={`/expense?id=${x.id}`}>
                  <b>{t(`cat_${x.category}`)}</b>{x.note ? ` · ${x.note}` : ''}
                  <span className="sub">{fmtDate(x.date)}</span>
                </Link>
                <b>{fmtPKR(x.amount)}</b>
              </div>
              <SpreadChoice value={x.spreadMonths ?? 0} onChange={(m) => void setExpense(x, m)} amount={x.amount} />
            </div>
          ))
        ) : <Empty>{t('no_big_purchases')}</Empty>}
      </Card>
      <p className="muted small">🌾 {t('land_not_spread')}</p>
    </Page>
  )
}

/** Costs being spread right now: this month's share and what is still to come. */
export function useSpreadNow() {
  const data = useFarm()
  return useMemo(() => {
    const now = today()
    const month = now.slice(0, 7)
    const shares = ledger(data).filter((e): e is Entry & { share: NonNullable<Entry['share']> } => !!e.share)
    const groups = new Map<string, { label: string; category: string; total: number; thisMonth: number; left: number; of: number; n: number }>()
    for (const e of shares) {
      // all animals bought together on one line; each big purchase on its own
      const key = e.category === 'animals' ? 'animals' : `${e.category}|${e.label}|${e.share.of}`
      const g = groups.get(key) ?? { label: e.category === 'animals' ? '' : e.label, category: e.category, total: 0, thisMonth: 0, left: 0, of: e.share.of, n: 0 }
      g.total += e.amount
      if (e.date.startsWith(month)) {
        g.thisMonth += e.amount
        g.n = Math.max(g.n, e.share.n)
      }
      if (e.date.slice(0, 7) > month) g.left += e.amount
      groups.set(key, g)
    }
    const list = [...groups.values()].filter((g) => g.thisMonth > 0 || g.left > 0)
    return { list, thisMonth: list.reduce((s, g) => s + g.thisMonth, 0), left: list.reduce((s, g) => s + g.left, 0) }
  }, [data])
}
