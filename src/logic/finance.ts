import { countsInProfit, sectionOf, type ExpenseCategory, type ISODate, type Section } from '../db/types'
import type { FarmData } from './data'

/** id of the farm's money settings record */
export const FINANCE_SETTINGS = 'finance'

export type CostCategory = ExpenseCategory | 'animals'
export type IncomeCategory = 'sales' | 'wool' | 'milk'

/**
 * income: animal sales and wool.
 * running: day-to-day costs (feed, medicine, wages, ...), taken off profit.
 * livestock: animals bought, an investment that earns through sales and births
 *   (unless the farm spreads their cost over months: then they are 'running' shares).
 * capital: land, an investment kept out of monthly profit.
 *   (Buildings, machinery and tools are 'running': a cost in the month they are paid.)
 */
export type MoneyGroup = 'income' | 'running' | 'livestock' | 'capital'

export interface Entry {
  date: ISODate
  amount: number
  group: MoneyGroup
  category: CostCategory | IncomeCategory
  section: Section
  label: string
  /** Part of a cost spread over months: which share, e.g. 3 of 60 */
  share?: { n: number; of: number }
}

/** First day of the month `k` months after `date`'s month (k = 0 keeps the date itself). */
function monthAfter(date: ISODate, k: number): ISODate {
  if (k === 0) return date
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7)) - 1 + k
  return `${y + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`
}

/**
 * A cost shared equally over `months` months, starting the month it was paid.
 * If `stopOn` is given (an animal sold or died), whatever is left is charged that month.
 * The last share takes the rounding difference so the shares add up exactly.
 */
export function spread(amount: number, date: ISODate, months: number, stopOn?: ISODate): Array<{ date: ISODate; amount: number; n: number }> {
  const per = Math.floor(amount / months)
  const out: Array<{ date: ISODate; amount: number; n: number }> = []
  let left = amount
  for (let k = 0; k < months && left > 0; k++) {
    const d = monthAfter(date, k)
    if (stopOn && stopOn.slice(0, 7) <= d.slice(0, 7) && k > 0) {
      out.push({ date: stopOn, amount: left, n: k + 1 })
      return out
    }
    const a = k === months - 1 ? left : per
    out.push({ date: d, amount: a, n: k + 1 })
    left -= a
  }
  return out
}

/**
 * Every money movement. Treatment, vaccine and dewormer costs and animal purchase
 * prices are included automatically so they don't need to be entered twice.
 */
export function ledger(data: FarmData): Entry[] {
  const e: Entry[] = []
  const animal = (id: string) => data.animalsById.get(id)
  const tag = (id: string) => animal(id)?.tag ?? '?'
  const sec = (id: string): Section => {
    const a = animal(id)
    return a ? sectionOf(a.species) : 'small'
  }
  /** A record covering several animals: dairy or goats & sheep if they are all one kind, else shared. */
  const secOfMany = (ids: string[]): Section => {
    const kinds = new Set(ids.map(sec))
    return kinds.size === 1 ? [...kinds][0] : 'shared'
  }
  for (const s of data.sales) e.push({ date: s.date, amount: s.price, group: 'income', category: 'sales', section: sec(s.animalId), label: tag(s.animalId) })
  for (const s of data.shearings) if (s.woolIncome) e.push({ date: s.date, amount: s.woolIncome, group: 'income', category: 'wool', section: 'small', label: '' })
  for (const d of data.deliveries) {
    const amount = Math.round(d.litres * d.rate)
    if (amount) e.push({ date: d.date, amount, group: 'income', category: 'milk', section: 'dairy', label: data.customers.find((c) => c.id === d.customerId)?.name ?? '' })
  }
  for (const x of data.expenses) {
    const base = { group: countsInProfit(x.category) ? ('running' as const) : ('capital' as const), category: x.category, section: x.section ?? 'small', label: x.note ?? '' }
    if (x.spreadMonths && x.spreadMonths > 1 && countsInProfit(x.category)) {
      for (const p of spread(x.amount, x.date, x.spreadMonths)) e.push({ ...base, date: p.date, amount: p.amount, share: { n: p.n, of: x.spreadMonths } })
    } else e.push({ ...base, date: x.date, amount: x.amount })
  }
  for (const t of data.treatments) {
    if (t.cost) e.push({ date: t.date, amount: t.cost, group: 'running', category: t.vetVisit ? 'vet' : 'medicine', section: sec(t.animalId), label: `${tag(t.animalId)} ${t.symptoms}` })
  }
  for (const d of data.dewormings) if (d.cost) e.push({ date: d.date, amount: d.cost, group: 'running', category: 'medicine', section: secOfMany(d.animalIds), label: d.product })
  for (const v of data.vaccinations) {
    if (v.cost) {
      e.push({ date: v.date, amount: v.cost, group: 'running', category: 'medicine', section: secOfMany(v.animalIds), label: data.vaccineTypes.find((t) => t.id === v.vaccineTypeId)?.name ?? '' })
    }
  }
  for (const t of data.tickSprays) if (t.cost) e.push({ date: t.date, amount: t.cost, group: 'running', category: 'medicine', section: secOfMany(t.animalIds), label: t.product })
  for (const f of data.feedIn) {
    const item = data.feedItems.find((i) => i.id === f.itemId)
    if (f.cost) e.push({ date: f.date, amount: f.cost, group: 'running', category: item?.category ?? 'feed', section: item?.section ?? 'small', label: item?.name ?? '' })
  }
  for (const w of data.wagePayments) {
    const worker = data.workers.find((x) => x.id === w.workerId)
    if (w.amount) e.push({ date: w.date, amount: w.amount, group: 'running', category: 'labour', section: worker?.section ?? 'shared', label: worker?.name ?? '' })
  }
  for (const m of data.matings) if (m.cost) e.push({ date: m.date, amount: m.cost, group: 'running', category: 'ai', section: sec(m.femaleId), label: tag(m.femaleId) })
  // Animals bought: an investment, or (when the farm spreads them) a cost shared over months
  const animalMonths = data.settings.find((x) => x.id === FINANCE_SETTINGS)?.animalSpreadMonths ?? 0
  for (const a of data.animals) {
    if (a.source === 'bought' && a.purchasePrice && a.purchaseDate) {
      const base = { category: 'animals' as const, section: sectionOf(a.species), label: a.tag }
      if (animalMonths > 1) {
        const left = a.status === 'sold' || a.status === 'died' ? a.exitDate : undefined
        for (const p of spread(a.purchasePrice, a.purchaseDate, animalMonths, left)) {
          e.push({ ...base, group: 'running', date: p.date, amount: p.amount, share: { n: p.n, of: animalMonths } })
        }
      } else e.push({ ...base, group: 'livestock', date: a.purchaseDate, amount: a.purchasePrice })
    }
  }
  return e.sort((a, b) => (a.date < b.date ? 1 : -1))
}

/** Entries for one part of the business; 'all' keeps everything, including shared costs. */
export function forSection(entries: Entry[], section: Section | 'all'): Entry[] {
  return section === 'all' ? entries : entries.filter((x) => x.section === section)
}

export interface Summary {
  income: number
  running: number
  livestock: number
  capital: number
  /** Profit from running the farm: income minus running costs. Investments are shown separately. */
  profit: number
  byCategory: Record<string, number>
}

export function summarise(entries: Entry[], prefix: string): Summary {
  return summariseWhere(entries, (d) => d.startsWith(prefix))
}

/** Totals between two dates (both included). */
export function summariseRange(entries: Entry[], start: ISODate, end: ISODate): Summary {
  return summariseWhere(entries, (d) => d >= start && d <= end)
}

function summariseWhere(entries: Entry[], keep: (date: ISODate) => boolean): Summary {
  const s: Summary = { income: 0, running: 0, livestock: 0, capital: 0, profit: 0, byCategory: {} }
  for (const x of entries) {
    if (!keep(x.date)) continue
    s[x.group] += x.amount
    s.byCategory[x.category] = (s.byCategory[x.category] ?? 0) + x.amount
  }
  s.profit = s.income - s.running
  return s
}

export function monthly(entries: Entry[], year: string) {
  return Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`
    return { month: m, ...summarise(entries, m) }
  })
}

/** All time: how much has been invested, and how much of it the farm's profit has earned back. */
export function investmentRecovery(entries: Entry[], now: ISODate) {
  // shares of spread costs for months still to come are not counted yet
  const all = summariseWhere(entries, (d) => d <= now)
  const invested = all.livestock + all.capital
  const earned = Math.max(0, all.profit)
  return { invested, earned, livestock: all.livestock, capital: all.capital, pct: invested ? Math.min(100, Math.round((earned / invested) * 100)) : null }
}
