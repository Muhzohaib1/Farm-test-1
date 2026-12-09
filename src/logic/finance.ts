import { countsInProfit, sectionOf, type ExpenseCategory, type ISODate, type Section } from '../db/types'
import type { FarmData } from './data'

export type CostCategory = ExpenseCategory | 'animals'
export type IncomeCategory = 'sales' | 'wool' | 'milk'

/**
 * income: animal sales and wool.
 * running: day-to-day costs (feed, medicine, wages, ...), taken off profit.
 * livestock: animals bought, an investment that earns through sales and births.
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
    e.push({ date: x.date, amount: x.amount, group: countsInProfit(x.category) ? 'running' : 'capital', category: x.category, section: x.section ?? 'small', label: x.note ?? '' })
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
  for (const a of data.animals) {
    if (a.source === 'bought' && a.purchasePrice && a.purchaseDate) {
      e.push({ date: a.purchaseDate, amount: a.purchasePrice, group: 'livestock', category: 'animals', section: sectionOf(a.species), label: a.tag })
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
export function investmentRecovery(entries: Entry[]) {
  const all = summarise(entries, '')
  const invested = all.livestock + all.capital
  const earned = Math.max(0, all.profit)
  return { invested, earned, livestock: all.livestock, capital: all.capital, pct: invested ? Math.min(100, Math.round((earned / invested) * 100)) : null }
}
