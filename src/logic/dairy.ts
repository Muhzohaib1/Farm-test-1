import { isCattle, type Animal, type BillingCycle, type Customer, type Delivery, type ISODate, type MilkRecord, type Payment } from '../db/types'
import { addDays, daysBetween, maxDate, parse, toISO } from '../lib/dates'
import { openPregnancies } from './breeding'
import { isPresent, type FarmData } from './data'
import type { Entry } from './finance'

/** Cows and buffalo come on heat about every 21 days. */
export const HEAT_CYCLE_DAYS = 21
/** Vet pregnancy check about 60 days after AI. */
export const PREG_CHECK_DAYS = 60
/** Stop milking about 60 days before calving. */
export const DRY_OFF_BEFORE_DAYS = 60
/** A cow that milked less than this share of her usual amount gets a warning. */
export const LOW_YIELD_RATIO = 0.7
export const MASTITIS_TEST_DAYS = 30
export const TICK_SPRAY_DAYS = 21

export const milkId = (animalId: string, date: ISODate) => `milk:${animalId}:${date}`
export const deliveryId = (customerId: string, date: ISODate) => `del:${customerId}:${date}`
export const dayTotal = (r: Pick<MilkRecord, 'morning' | 'evening'>) => (r.morning ?? 0) + (r.evening ?? 0)

/** Most recent calving: a recorded birth, or the date entered for a cow that came already in milk. */
export function lastCalving(a: Animal, data: Pick<FarmData, 'births'>): ISODate | undefined {
  return maxDate([a.lastCalved, ...data.births.filter((b) => b.motherId === a.id).map((b) => b.date)])
}

/** A cow or buffalo on the farm that has calved and has not been dried off since. */
export function isInMilk(a: Animal, data: Pick<FarmData, 'births'>): boolean {
  if (!isPresent(a) || !isCattle(a.species) || a.sex !== 'F') return false
  const calved = lastCalving(a, data)
  return !!calved && (!a.dryDate || a.dryDate < calved)
}

export function cowsInMilk(data: FarmData): Animal[] {
  return data.animals.filter((a) => isInMilk(a, data))
}

/** Total litres per day for the whole farm. */
export function milkByDay(milk: MilkRecord[]): Map<ISODate, number> {
  const m = new Map<ISODate, number>()
  for (const r of milk) m.set(r.date, (m.get(r.date) ?? 0) + dayTotal(r))
  return m
}

/** One animal's daily records, oldest first. */
export function milkOf(milk: MilkRecord[], animalId: string): MilkRecord[] {
  return milk.filter((r) => r.animalId === animalId).sort((a, b) => (a.date < b.date ? -1 : 1))
}

/**
 * Cows whose latest milking (today or yesterday) is well below their own
 * average of the 7 recorded days before it: often the first sign of mastitis
 * or illness.
 */
export function lowYield(data: FarmData, now: ISODate) {
  const out: Array<{ animal: Animal; latest: number; usual: number; dropPct: number }> = []
  for (const a of cowsInMilk(data)) {
    const recs = milkOf(data.milk, a.id)
    const last = recs[recs.length - 1]
    if (!last || daysBetween(last.date, now) > 1) continue
    const before = recs.slice(-8, -1).map(dayTotal).filter((v) => v > 0)
    if (before.length < 3) continue
    const usual = before.reduce((s, v) => s + v, 0) / before.length
    const latest = dayTotal(last)
    if (usual >= 2 && latest < usual * LOW_YIELD_RATIO) out.push({ animal: a, latest, usual, dropPct: Math.round((1 - latest / usual) * 100) })
  }
  return out
}

/** Average days between calvings, when there are at least two. */
export function calvingInterval(a: Animal, data: Pick<FarmData, 'births'>): number | undefined {
  const dates = data.births.filter((b) => b.motherId === a.id).map((b) => b.date).sort()
  if (dates.length < 2) return undefined
  return Math.round(daysBetween(dates[0], dates[dates.length - 1]) / (dates.length - 1))
}

/** AIs at least 60 days old with no pregnancy check result yet and no calving since. */
export function pregChecksDue(data: FarmData, now: ISODate) {
  return openPregnancies(data.matings, data.births, data.animalsById, now)
    .filter((p) => isCattle(p.female.species) && !p.mating.pregResult && daysBetween(p.mating.date, now) >= PREG_CHECK_DAYS)
}

/**
 * Cattle females that may come on heat in the next couple of days: 21, 42 or
 * 63 days after their last heat, or after an AI not yet confirmed.
 */
export function heatWatch(data: FarmData, now: ISODate) {
  const pregnant = new Set(
    openPregnancies(data.matings, data.births, data.animalsById, now)
      .filter((p) => p.mating.pregResult === 'pregnant')
      .map((p) => p.female.id),
  )
  const out: Array<{ animal: Animal; expected: ISODate }> = []
  for (const a of data.animals) {
    if (!isPresent(a) || !isCattle(a.species) || a.sex !== 'F' || pregnant.has(a.id)) continue
    const lastHeat = maxDate(data.heats.filter((h) => h.animalId === a.id).map((h) => h.date))
    const lastAI = maxDate(data.matings.filter((m) => m.femaleId === a.id && !m.failed).map((m) => m.date))
    const from = maxDate([lastHeat, lastAI])
    if (!from) continue
    const calved = lastCalving(a, data)
    if (calved && from < calved) continue // the cycle starts again after calving
    for (let k = 1; k <= 3; k++) {
      const expected = addDays(from, k * HEAT_CYCLE_DAYS)
      const d = daysBetween(now, expected)
      if (d >= -1 && d <= 2) {
        out.push({ animal: a, expected })
        break
      }
    }
  }
  return out
}

/** Pregnant cows still in milk that are within 60 days of calving. */
export function dryOffDue(data: FarmData, now: ISODate) {
  return openPregnancies(data.matings, data.births, data.animalsById, now).filter(
    (p) => isCattle(p.female.species) && isInMilk(p.female, data) && p.daysToDue <= DRY_OFF_BEFORE_DAYS,
  )
}

/** Cows in milk without a mastitis test in the last 30 days. */
export function mastitisDue(data: FarmData, now: ISODate) {
  return cowsInMilk(data).filter((a) => {
    const last = maxDate(data.mastitis.filter((m) => m.animalId === a.id).map((m) => m.date))
    return !last || daysBetween(last, now) >= MASTITIS_TEST_DAYS
  })
}

/** Days since the last tick spray, when cattle are on the farm and it is due (undefined = not due). */
export function tickSprayDue(data: FarmData, now: ISODate): { days?: number } | undefined {
  if (!data.animals.some((a) => isPresent(a) && isCattle(a.species))) return undefined
  const last = maxDate(data.tickSprays.map((t) => t.date))
  if (last && daysBetween(last, now) < TICK_SPRAY_DAYS) return undefined
  return { days: last ? daysBetween(last, now) : undefined }
}

/* ---------- customers and bills ---------- */

/** First and last day of the weekly (Monday–Sunday) or monthly period that contains `date`. */
export function periodOf(cycle: BillingCycle, date: ISODate): { start: ISODate; end: ISODate } {
  if (cycle === 'monthly') {
    const [y, m] = date.split('-').map(Number)
    return { start: `${date.slice(0, 7)}-01`, end: toISO(Date.UTC(y, m, 0)) }
  }
  const dow = (new Date(parse(date)).getUTCDay() + 6) % 7 // Monday = 0
  const start = addDays(date, -dow)
  return { start, end: addDays(start, 6) }
}

export function previousPeriod(cycle: BillingCycle, now: ISODate) {
  return periodOf(cycle, addDays(periodOf(cycle, now).start, -1))
}

const amountOf = (d: Pick<Delivery, 'litres' | 'rate'>) => Math.round(d.litres * d.rate)

export interface Bill {
  customer: Customer
  start: ISODate
  end: ISODate
  deliveries: Delivery[]
  litres: number
  amount: number
  opening: number // owed before the period
  paid: number // paid during the period
  closing: number // owed at the end of the period
}

export function billFor(customer: Customer, data: Pick<FarmData, 'deliveries' | 'payments'>, start: ISODate, end: ISODate): Bill {
  const dels = data.deliveries.filter((d) => d.customerId === customer.id)
  const pays = data.payments.filter((p) => p.customerId === customer.id)
  const before = (xs: Array<{ date: ISODate }>) => xs.filter((x) => x.date < start)
  const within = <T extends { date: ISODate }>(xs: T[]) => xs.filter((x) => x.date >= start && x.date <= end)
  const opening =
    (before(dels) as Delivery[]).reduce((s, d) => s + amountOf(d), 0) - (before(pays) as Payment[]).reduce((s, p) => s + p.amount, 0)
  const period = within(dels).sort((a, b) => (a.date < b.date ? -1 : 1))
  const amount = period.reduce((s, d) => s + amountOf(d), 0)
  const paid = within(pays).reduce((s, p) => s + p.amount, 0)
  return {
    customer, start, end, deliveries: period,
    litres: Math.round(period.reduce((s, d) => s + d.litres, 0) * 10) / 10,
    amount, opening, paid, closing: opening + amount - paid,
  }
}

/** What the customer owes now (negative = paid in advance). */
export function balance(customerId: string, data: Pick<FarmData, 'deliveries' | 'payments'>): number {
  const owed = data.deliveries.filter((d) => d.customerId === customerId).reduce((s, d) => s + amountOf(d), 0)
  const paid = data.payments.filter((p) => p.customerId === customerId).reduce((s, p) => s + p.amount, 0)
  return owed - paid
}

/** In the first 3 days of a new period: customers whose last period had milk and still owe money. */
export function billsDue(data: FarmData, now: ISODate): Customer[] {
  return data.customers.filter((c) => {
    if (!c.active) return false
    const cur = periodOf(c.billing, now)
    if (daysBetween(cur.start, now) > 2) return false
    const prev = previousPeriod(c.billing, now)
    const b = billFor(c, data, prev.start, prev.end)
    return b.deliveries.length > 0 && b.closing > 0
  })
}

/** Phone number in international form for a WhatsApp link (Pakistani 03xx numbers become 923xx). */
export function waNumber(phone?: string): string | undefined {
  if (!phone) return undefined
  let d = phone.replace(/[^\d+]/g, '')
  if (d.startsWith('+')) d = d.slice(1)
  else if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith('0')) d = `92${d.slice(1)}`
  return d.length >= 10 ? d : undefined
}

/* ---------- date ranges and the milk report ---------- */

export type RangePreset = 'this_week' | 'last_week' | 'this_month' | 'last_month'

export function presetRange(p: RangePreset, now: ISODate): { start: ISODate; end: ISODate } {
  const cycle: BillingCycle = p.endsWith('week') ? 'weekly' : 'monthly'
  return p.startsWith('this') ? periodOf(cycle, now) : previousPeriod(cycle, now)
}

const inRange = (d: ISODate, start: ISODate, end: ISODate) => d >= start && d <= end
const round1 = (n: number) => Math.round(n * 10) / 10

export interface MilkDay {
  date: ISODate
  morning: number
  evening: number
  milked: number
  sold: number
  amount: number
  deliveries: Delivery[]
}

/** Everything about milk between two dates: per day, per customer and per cow. */
export function milkReport(data: Pick<FarmData, 'milk' | 'deliveries' | 'payments' | 'customers'>, start: ISODate, end: ISODate) {
  const days = new Map<ISODate, MilkDay>()
  const day = (date: ISODate) => {
    let d = days.get(date)
    if (!d) days.set(date, (d = { date, morning: 0, evening: 0, milked: 0, sold: 0, amount: 0, deliveries: [] }))
    return d
  }
  const cows = new Map<string, { litres: number; days: number }>()
  for (const r of data.milk) {
    if (!inRange(r.date, start, end)) continue
    const d = day(r.date)
    d.morning += r.morning ?? 0
    d.evening += r.evening ?? 0
    d.milked += dayTotal(r)
    const c = cows.get(r.animalId) ?? { litres: 0, days: 0 }
    c.litres += dayTotal(r)
    if (dayTotal(r) > 0) c.days++
    cows.set(r.animalId, c)
  }
  const customers = new Map<string, { litres: number; amount: number; paid: number }>()
  const cust = (id: string) => {
    let c = customers.get(id)
    if (!c) customers.set(id, (c = { litres: 0, amount: 0, paid: 0 }))
    return c
  }
  for (const x of data.deliveries) {
    if (!inRange(x.date, start, end)) continue
    const d = day(x.date)
    d.sold += x.litres
    d.amount += amountOf(x)
    d.deliveries.push(x)
    const c = cust(x.customerId)
    c.litres += x.litres
    c.amount += amountOf(x)
  }
  let paid = 0
  for (const p of data.payments) {
    if (!inRange(p.date, start, end)) continue
    cust(p.customerId).paid += p.amount
    paid += p.amount
  }
  const list = [...days.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
  for (const d of list) {
    d.milked = round1(d.milked)
    d.morning = round1(d.morning)
    d.evening = round1(d.evening)
    d.sold = round1(d.sold)
    d.deliveries.sort((a, b) => b.litres - a.litres)
  }
  const sum = (k: 'morning' | 'evening' | 'milked' | 'sold' | 'amount') => round1(list.reduce((s, d) => s + d[k], 0))
  const milkedDays = list.filter((d) => d.milked > 0).length
  return {
    days: list,
    morning: sum('morning'),
    evening: sum('evening'),
    milked: sum('milked'),
    sold: sum('sold'),
    amount: sum('amount'),
    paid,
    /** Average litres per day over the days that have milk recorded. */
    perDay: milkedDays ? round1(sum('milked') / milkedDays) : 0,
    byCustomer: [...customers.entries()].map(([id, v]) => ({ id, ...v, litres: round1(v.litres) })).sort((a, b) => b.litres - a.litres),
    byCow: [...cows.entries()].map(([id, v]) => ({ id, litres: round1(v.litres), days: v.days })).sort((a, b) => b.litres - a.litres),
  }
}

/* ---------- profit per cow (estimate) ---------- */

const FEED_CATS = new Set(['feed', 'silage', 'concentrate', 'straw'])

/**
 * For each cow or buffalo that gave milk between two dates:
 *   milk value  = her litres × the average price the farm got per litre
 *   feed share  = dairy feed costs ÷ number of cows and buffalo on the farm
 *                 (dry cows and heifers eat too, so they share the cost)
 *   own costs   = her treatments and AI fees
 * An estimate to see which animals pay for themselves.
 */
export function cowProfit(data: FarmData, entries: Entry[], start: ISODate, end: ISODate) {
  const r = milkReport(data, start, end)
  const rates = data.customers.filter((c) => c.active).map((c) => c.rate)
  const price = r.sold > 0 ? r.amount / r.sold : rates.length ? rates.reduce((s, x) => s + x, 0) / rates.length : 0
  const herd = data.animals.filter((a) => isCattle(a.species) && isPresent(a)).length || 1
  const feed = entries
    .filter((e) => e.section === 'dairy' && e.group === 'running' && FEED_CATS.has(e.category) && e.date >= start && e.date <= end)
    .reduce((s, e) => s + e.amount, 0)
  const feedShare = Math.round(feed / herd)
  const own = (id: string) =>
    data.treatments.filter((t) => t.animalId === id && t.date >= start && t.date <= end).reduce((s, t) => s + (t.cost ?? 0), 0) +
    data.matings.filter((m) => m.femaleId === id && m.date >= start && m.date <= end).reduce((s, m) => s + (m.cost ?? 0), 0)
  return {
    price: Math.round(price),
    feedShare,
    rows: r.byCow
      .map((c) => {
        const value = Math.round(c.litres * price)
        const costs = own(c.id)
        return { id: c.id, litres: c.litres, value, feed: feedShare, own: costs, profit: value - feedShare - costs }
      })
      .sort((a, b) => b.profit - a.profit),
  }
}
