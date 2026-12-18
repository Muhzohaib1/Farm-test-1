import { FEED_CATEGORIES, KG_PER_MAUND, type Animal, type FeedCategory, type FeedItem, type ISODate, type QtyUnit } from '../db/types'
import { addDays, daysBetween } from '../lib/dates'
import { translate } from '../i18n/translate'
import { presentOn, type FarmData } from './data'

/** Warn when a feed will run out within this many days. */
export const FEED_LOW_DAYS = 7
export const DEFAULT_BAG_KG = 50

/** The feed's name as shown in the app (e.g. "Bhoosa (wheat straw)"). */
export const feedName = (c: FeedCategory) => translate('en', `cat_${c}`)

export const feedSettingsId = (c: FeedCategory) => `feed:${c}`
export const isFeedCategory = (c: string): c is FeedCategory => (FEED_CATEGORIES as readonly string[]).includes(c)

export function feedSettings(data: Pick<FarmData, 'feedItems'>, c: FeedCategory): FeedItem | undefined {
  return data.feedItems.find((i) => i.id === feedSettingsId(c))
}

export function toKg(qty: number, unit: QtyUnit | undefined, bagKg = DEFAULT_BAG_KG): number {
  return unit === 'maund' ? qty * KG_PER_MAUND : unit === 'bag' ? qty * bagKg : qty
}

/** Cows and buffalo younger than this count as calves for feed. */
export const CALF_DAYS = 365

/** Animals on the farm that day, counted the way feed rates are given. */
export interface Herd { cattle: number; calves: number; goats: number; sheep: number }

export function herdOn(animals: Animal[], date: ISODate): Herd {
  const h = { cattle: 0, calves: 0, goats: 0, sheep: 0 }
  for (const a of animals) {
    if (!presentOn(a, date)) continue
    if (a.species === 'goat') h.goats++
    else if (a.species === 'sheep') h.sheep++
    else if (a.dob && daysBetween(a.dob, date) < CALF_DAYS) h.calves++
    else h.cattle++ // grown cows and buffalo, and any without a date of birth
  }
  return h
}

export function dailyUse(s: FeedItem | undefined, h: Herd): number {
  if (!s) return 0
  return (s.perCow ?? 0) * h.cattle + (s.perCalf ?? 0) * h.calves + (s.perGoat ?? 0) * h.goats + (s.perSheep ?? 0) * h.sheep
}

export interface FeedStock {
  category: FeedCategory
  settings?: FeedItem
  /** kg in stock today, never below 0 */
  stock: number
  /** kg used per day with today's herd */
  perDay: number
  /** days until it runs out (undefined when no daily use is set) */
  daysLeft?: number
  bought: number // kg bought, all time
  lastCount?: { date: ISODate; qty: number }
  /** the day the stock reached 0, if it is empty now */
  emptySince?: ISODate
  started: boolean // anything bought or counted yet
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** Every feed purchase (with a quantity) as kg per day. */
function purchases(data: Pick<FarmData, 'expenses' | 'feedItems'>, c: FeedCategory): Map<ISODate, number> {
  const bagKg = feedSettings(data, c)?.bagKg ?? DEFAULT_BAG_KG
  const m = new Map<ISODate, number>()
  for (const x of data.expenses) {
    if (x.category !== c || !x.qty) continue
    m.set(x.date, (m.get(x.date) ?? 0) + toKg(x.qty, x.qtyUnit, bagKg))
  }
  return m
}

/** Stock counted by hand, latest entry per day. */
function counts(data: Pick<FarmData, 'feedCounts'>, c: FeedCategory): Map<ISODate, { qty: number; at: number }> {
  const m = new Map<ISODate, { qty: number; at: number }>()
  for (const x of data.feedCounts) {
    if (x.itemId !== feedSettingsId(c)) continue
    const cur = m.get(x.date)
    if (!cur || x.createdAt > cur.at) m.set(x.date, { qty: x.qty, at: x.createdAt })
  }
  return m
}

/**
 * Day by day from the first purchase or count:
 *   each day after the first, that day's use (per-animal rates × animals on the farm) is taken off,
 *   never going below 0; then feed bought that day is added; a count that day replaces the total.
 * Feed bought today is not reduced until tomorrow.
 */
export function feedStock(data: FarmData, c: FeedCategory, now: ISODate, herdCache?: Map<ISODate, Herd>): FeedStock {
  const settings = feedSettings(data, c)
  const buy = purchases(data, c)
  const cnt = counts(data, c)
  const dates = [...buy.keys(), ...cnt.keys()].filter((d) => d <= now).sort()
  const herd = (d: ISODate) => {
    let h = herdCache?.get(d)
    if (!h) {
      h = herdOn(data.animals, d)
      herdCache?.set(d, h)
    }
    return h
  }
  const perDay = round1(dailyUse(settings, herd(now)))
  let stock = 0
  let emptySince: ISODate | undefined
  if (dates.length) {
    for (let d = dates[0]; d <= now; d = addDays(d, 1)) {
      if (d > dates[0]) {
        const use = dailyUse(settings, herd(d))
        if (use > 0 && stock > 0 && stock - use <= 0) emptySince = d
        stock = Math.max(0, stock - use)
      }
      const b = buy.get(d)
      if (b) stock += b
      const k = cnt.get(d)
      if (k) stock = k.qty
      if (stock > 0) emptySince = undefined
    }
  }
  const lastCountDate = [...cnt.keys()].filter((d) => d <= now).sort().pop()
  stock = round1(stock)
  return {
    category: c,
    settings,
    stock,
    perDay,
    daysLeft: perDay > 0 ? Math.floor(stock / perDay) : undefined,
    bought: round1([...buy.values()].reduce((s, v) => s + v, 0)),
    lastCount: lastCountDate ? { date: lastCountDate, qty: cnt.get(lastCountDate)!.qty } : undefined,
    emptySince: stock === 0 ? emptySince : undefined,
    started: dates.length > 0,
  }
}

/** All feeds that have been bought, counted or set up. */
export function allFeedStock(data: FarmData, now: ISODate): FeedStock[] {
  const cache = new Map<ISODate, Herd>()
  return FEED_CATEGORIES.map((c) => feedStock(data, c, now, cache))
    .filter((f) => f.started || (f.settings && f.settings.active !== false && f.perDay > 0))
    .sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999))
}

/** Feeds in use that will run out within a week (or already have). */
export function feedLow(data: FarmData, now: ISODate): FeedStock[] {
  return allFeedStock(data, now).filter((f) => f.started && f.daysLeft !== undefined && f.daysLeft <= FEED_LOW_DAYS && f.settings?.active !== false)
}
