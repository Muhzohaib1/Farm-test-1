import type { ISODate, Worker } from '../db/types'
import { addDays, daysBetween, endOfMonth, parse } from '../lib/dates'
import type { FarmData } from './data'

const daysInMonth = (month: string) => Number(endOfMonth(month).slice(8, 10))

export interface WageMonth {
  month: string // YYYY-MM
  earned: number // wage for the days worked in that month
  paid: number // wages and advances paid in that month
}

/**
 * Month by month: wage earned (part months counted by days worked) and money
 * paid. Wages are earned at the end of each month; the current month is
 * shown, but its wage only counts once the month is over.
 */
export function wageMonths(w: Worker, data: Pick<FarmData, 'wagePayments'>, now: ISODate): WageMonth[] {
  const pays = data.wagePayments.filter((p) => p.workerId === w.id)
  const stop = w.end && w.end < now ? w.end : now
  const out: WageMonth[] = []
  let m = w.start.slice(0, 7)
  const lastMonth = [stop.slice(0, 7), ...pays.map((p) => p.date.slice(0, 7))].sort().pop()!
  while (m <= lastMonth) {
    const first = `${m}-01`
    const last = endOfMonth(m)
    const from = w.start > first ? w.start : first
    const to = w.end && w.end < last ? w.end : last
    const worked = to >= from && from <= stop ? daysBetween(from, to) + 1 : 0
    const finished = last < now || (!!w.end && w.end <= now && to === w.end)
    const earned = finished ? Math.round((w.wage * worked) / daysInMonth(m)) : 0
    const paid = pays.filter((p) => p.date.startsWith(m)).reduce((s, p) => s + p.amount, 0)
    out.push({ month: m, earned, paid })
    const d = new Date(parse(first))
    d.setUTCMonth(d.getUTCMonth() + 1)
    m = d.toISOString().slice(0, 7)
  }
  return out
}

export interface WageBalance {
  /** Owed to the worker now for finished months (negative = advance taken beyond wages earned). */
  owed: number
  /** Paid during the current month (usually advances). */
  paidThisMonth: number
  /** Wage for the current month so far, by days worked (not yet due). */
  thisMonthSoFar: number
}

export function wageBalance(w: Worker, data: Pick<FarmData, 'wagePayments'>, now: ISODate): WageBalance {
  const months = wageMonths(w, data, now)
  const earned = months.reduce((s, m) => s + m.earned, 0)
  const paid = months.reduce((s, m) => s + m.paid, 0)
  const cur = now.slice(0, 7)
  const curStart = w.start > `${cur}-01` ? w.start : `${cur}-01`
  const working = !w.end || w.end >= now
  return {
    owed: earned - paid,
    paidThisMonth: months.find((m) => m.month === cur)?.paid ?? 0,
    thisMonthSoFar: working && curStart <= now ? Math.round((w.wage * (daysBetween(curStart, now) + 1)) / daysInMonth(cur)) : 0,
  }
}

/** In the first 5 days of a month: workers still owed last month's wage. */
export function wagesDue(data: FarmData, now: ISODate): Worker[] {
  if (Number(now.slice(8, 10)) > 5) return []
  return data.workers.filter((w) => w.start < `${now.slice(0, 7)}-01` && wageBalance(w, data, now).owed > 0)
}

/** First day of next month. */
export const nextPayday = (now: ISODate) => addDays(endOfMonth(now.slice(0, 7)), 1)
