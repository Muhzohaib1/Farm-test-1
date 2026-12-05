import { isCattle, type Animal, type BillingCycle, type Customer, type Delivery, type ISODate, type MilkRecord, type Payment } from '../db/types'
import { addDays, daysBetween, maxDate, parse, toISO } from '../lib/dates'
import { openPregnancies } from './breeding'
import { isPresent, type FarmData } from './data'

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
