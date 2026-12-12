import type { ISODate } from '../db/types'
import { computeAlerts } from './alerts'
import { milkReport } from './dairy'
import { isPresent, type FarmData } from './data'
import { feedLow, feedName } from './feed'
import { ledger, summariseRange } from './finance'

/** One week (or any dates) of the farm in numbers, for the family summary. */
export function farmSummary(data: FarmData, start: ISODate, end: ISODate, now: ISODate) {
  const inRange = (d?: ISODate) => !!d && d >= start && d <= end
  const births = data.births.filter((b) => inRange(b.date))
  const kids = births.flatMap((b) => b.kids)
  const sales = data.sales.filter((s) => inRange(s.date))
  const bought = data.animals.filter((a) => a.source === 'bought' && inRange(a.purchaseDate))
  return {
    start,
    end,
    herd: data.animals.filter(isPresent).length,
    money: summariseRange(ledger(data), start, end),
    milk: milkReport(data, start, end),
    hasDairy: data.milk.length > 0 || data.deliveries.length > 0,
    births: births.length,
    bornAlive: kids.filter((k) => k.alive).length,
    bornDead: kids.filter((k) => !k.alive).length,
    deaths: data.deaths.filter((d) => inRange(d.date)).length,
    sold: sales.length,
    soldFor: sales.reduce((s, x) => s + x.price, 0),
    bought: bought.length,
    wagesPaid: data.wagePayments.filter((w) => inRange(w.date)).reduce((s, w) => s + w.amount, 0),
    feedLow: feedLow(data, now).map((f) => feedName(f.category)),
    alerts: computeAlerts(data, now),
  }
}
export type FarmSummary = ReturnType<typeof farmSummary>
