import type { FeedItem, ISODate } from '../db/types'
import { daysBetween } from '../lib/dates'
import type { FarmData } from './data'

/** Warn when a feed will run out within this many days. */
export const FEED_LOW_DAYS = 7

export interface FeedStock {
  item: FeedItem
  /** Estimated amount in stock today (never below 0). */
  stock: number
  /** Days until it runs out at the usual daily use (undefined when no daily use is set). */
  daysLeft?: number
  /** Last time it was counted, if ever. */
  lastCount?: { date: ISODate; qty: number }
  /** Daily use worked out from the last two counts, when there are two. */
  measuredPerDay?: number
}

const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * Stock = last count (or 0 before the first purchase)
 *       + feed bought since
 *       − usual daily use × days since.
 */
export function feedStock(item: FeedItem, data: Pick<FarmData, 'feedIn' | 'feedCounts'>, now: ISODate): FeedStock {
  const ins = data.feedIn.filter((x) => x.itemId === item.id && x.date <= now)
  const counts = data.feedCounts.filter((x) => x.itemId === item.id && x.date <= now).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt))
  const last = counts[counts.length - 1]
  let stock: number
  if (last) {
    // feed bought on the count day is assumed to be already included in the count
    stock = last.qty + ins.filter((x) => x.date > last.date).reduce((s, x) => s + x.qty, 0) - item.perDay * daysBetween(last.date, now)
  } else if (ins.length) {
    const first = ins.reduce((m, x) => (x.date < m ? x.date : m), ins[0].date)
    stock = ins.reduce((s, x) => s + x.qty, 0) - item.perDay * daysBetween(first, now)
  } else stock = 0
  stock = Math.max(0, round1(stock))

  let measuredPerDay: number | undefined
  if (counts.length >= 2) {
    const a = counts[counts.length - 2]
    const days = daysBetween(a.date, last.date)
    if (days > 0) {
      const bought = ins.filter((x) => x.date > a.date && x.date <= last.date).reduce((s, x) => s + x.qty, 0)
      const used = a.qty + bought - last.qty
      if (used >= 0) measuredPerDay = round1(used / days)
    }
  }
  return {
    item,
    stock,
    daysLeft: item.perDay > 0 ? Math.floor(stock / item.perDay) : undefined,
    lastCount: last ? { date: last.date, qty: last.qty } : undefined,
    measuredPerDay,
  }
}

export function allFeedStock(data: FarmData, now: ISODate): FeedStock[] {
  return data.feedItems
    .filter((i) => i.active)
    .map((i) => feedStock(i, data, now))
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || a.item.name.localeCompare(b.item.name))
}

/** Feeds that will run out within a week (only those that have been bought or counted). */
export function feedLow(data: FarmData, now: ISODate): FeedStock[] {
  return allFeedStock(data, now).filter(
    (f) => f.daysLeft !== undefined && f.daysLeft <= FEED_LOW_DAYS && (data.feedIn.some((x) => x.itemId === f.item.id) || !!f.lastCount),
  )
}
