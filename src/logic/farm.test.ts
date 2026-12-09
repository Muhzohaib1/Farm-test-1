import { describe, expect, it } from 'vitest'
import type { Animal, Base, FeedItem, Worker } from '../db/types'
import { computeAlerts } from './alerts'
import { cowProfit, milkId } from './dairy'
import { buildData, type RawData } from './data'
import { feedLow, feedStock } from './feed'
import { ledger, summariseRange } from './finance'
import { wageBalance, wageMonths, wagesDue } from './staff'
import { todayChecklist, upcoming } from './upcoming'
import { withdrawals } from './withdrawal'
import { farmSummary } from './summary'

const NOW = '2026-12-09'
let n = 0
const base = (): Base => ({ id: `f${++n}`, createdAt: n, updatedAt: n })
const empty = (): RawData => ({
  animals: [], tagEvents: [], matings: [], births: [], dewormings: [], famacha: [], vaccineTypes: [],
  vaccinations: [], treatments: [], deaths: [], quarantine: [], weights: [], shearings: [], sales: [], expenses: [],
  heats: [], mastitis: [], tickSprays: [], milk: [], customers: [], deliveries: [], payments: [],
  feedItems: [], feedIn: [], feedCounts: [], workers: [], wagePayments: [],
})
const farm = (p: Partial<RawData>) => {
  const raw = { ...empty(), ...p }
  return buildData(raw, raw.animals)
}
const cow = (p: Partial<Animal> = {}): Animal => ({ ...base(), tag: `C-${n}`, species: 'cow', sex: 'F', breed: 'sahiwal', source: 'bought', status: 'on_farm', dob: '2021-01-01', lastCalved: '2026-10-01', ...p })
const silage = (p: Partial<FeedItem> = {}): FeedItem => ({ ...base(), name: 'Silage', unit: 'bag', category: 'silage', perDay: 5, section: 'dairy', active: true, ...p })
const worker = (p: Partial<Worker> = {}): Worker => ({ ...base(), name: 'Akbar', wage: 30000, start: '2026-10-16', section: 'shared', active: true, ...p })

describe('feed stock', () => {
  it('estimates stock from purchases and daily use, and resets on a count', () => {
    const item = silage()
    const bought = [{ ...base(), itemId: item.id, date: '2026-12-01', qty: 100, cost: 50000 }]
    // 100 bought on the 1st, 5 a day for 8 days
    expect(feedStock(item, farm({ feedItems: [item], feedIn: bought }), NOW)).toMatchObject({ stock: 60, daysLeft: 12 })
    // counted 20 on the 7th → 20 − 2 days × 5 = 10, and actual use measured between counts
    const counts = [
      { ...base(), itemId: item.id, date: '2026-12-03', qty: 95 },
      { ...base(), itemId: item.id, date: '2026-12-07', qty: 20 },
    ]
    const f = feedStock(item, farm({ feedItems: [item], feedIn: bought, feedCounts: counts }), NOW)
    expect(f).toMatchObject({ stock: 10, daysLeft: 2, measuredPerDay: 18.8 })
    const data = farm({ feedItems: [item], feedIn: bought, feedCounts: counts })
    expect(feedLow(data, NOW).map((x) => x.item.name)).toEqual(['Silage'])
    expect(computeAlerts(data, NOW).find((a) => a.kind === 'feed_low')).toMatchObject({ level: 'red', params: { days: 2 } })
  })

  it('counts feed bought and wages as running costs in the right business', () => {
    const item = silage()
    const w = worker()
    const data = farm({
      feedItems: [item],
      feedIn: [{ ...base(), itemId: item.id, date: '2026-12-01', qty: 10, cost: 5000 }],
      workers: [w],
      wagePayments: [{ ...base(), workerId: w.id, date: '2026-12-02', amount: 30000, kind: 'wage' }],
    })
    const s = summariseRange(ledger(data), '2026-12-01', '2026-12-31')
    expect(s).toMatchObject({ running: 35000, byCategory: { silage: 5000, labour: 30000 } })
    expect(ledger(data).find((e) => e.category === 'silage')?.section).toBe('dairy')
  })
})

describe('wages', () => {
  it('earns part of the first month by days, owes finished months, and keeps advances', () => {
    const w = worker() // started 16 Oct
    const pays = [
      { ...base(), workerId: w.id, date: '2026-11-01', amount: 15000, kind: 'wage' as const },
      { ...base(), workerId: w.id, date: '2026-12-03', amount: 5000, kind: 'advance' as const },
    ]
    const data = farm({ workers: [w], wagePayments: pays })
    const months = wageMonths(w, data, NOW)
    expect(months.map((m) => [m.month, m.earned, m.paid])).toEqual([
      ['2026-10', 15484, 0], // 16 of 31 days
      ['2026-11', 30000, 15000],
      ['2026-12', 0, 5000], // not finished yet
    ])
    const b = wageBalance(w, data, NOW)
    expect(b.owed).toBe(15484 + 30000 - 20000)
    expect(b.paidThisMonth).toBe(5000)
    expect(b.thisMonthSoFar).toBe(Math.round((30000 * 9) / 31))
    expect(wagesDue(data, NOW).map((x) => x.name)).toEqual([]) // only in the first 5 days
    expect(wagesDue(data, '2026-12-02').map((x) => x.name)).toEqual(['Akbar'])
  })

  it('stops earning when the worker leaves', () => {
    const w = worker({ start: '2026-11-01', end: '2026-11-15', active: false })
    expect(wageBalance(w, farm({ workers: [w] }), NOW).owed).toBe(15000)
  })
})

describe('medicine withdrawal', () => {
  it('warns until the milk and meat withdrawal days have passed', () => {
    const c = cow()
    const data = farm({
      animals: [c],
      treatments: [{ ...base(), animalId: c.id, date: '2026-12-06', symptoms: 'mastitis', medicine: 'Penicillin', vetVisit: false, milkDays: 4, meatDays: 14 }],
    })
    expect(withdrawals(data, NOW)).toEqual([expect.objectContaining({ milkFrom: '2026-12-10', meatFrom: '2026-12-20', medicine: 'Penicillin' })])
    const alerts = computeAlerts(data, NOW)
    expect(alerts.find((a) => a.kind === 'withdrawal_milk')).toMatchObject({ level: 'red', params: { d: '10/12/2026' } })
    expect(withdrawals(data, '2026-12-20')).toEqual([])
    expect(upcoming(data, NOW).map((u) => u.key)).toContain('up_milk_ok')
  })

  it('covers every animal in a deworming', () => {
    const a = cow()
    const b = cow()
    const data = farm({ animals: [a, b], dewormings: [{ ...base(), date: NOW, product: 'Albendazole', group: 'benzimidazole', wholeHerd: true, animalIds: [a.id, b.id], meatDays: 10 }] })
    expect(withdrawals(data, NOW)).toHaveLength(2)
  })
})

describe('home page lists', () => {
  it('shows today\'s jobs and what is coming up this week', () => {
    const c = cow()
    const ali = { ...base(), name: 'Ali', rate: 200, billing: 'weekly' as const, active: true, usualLitres: 5 }
    const data = farm({
      animals: [c],
      milk: [{ ...base(), id: milkId(c.id, NOW), animalId: c.id, date: NOW, morning: 5 }],
      customers: [ali],
      matings: [{ ...base(), femaleId: c.id, method: 'ai', date: '2026-03-04', dueDate: '2026-12-12' }],
    })
    expect(todayChecklist(data, NOW).map((x) => [x.id, x.done])).toEqual([['milk', true], ['deliveries', false]])
    const soon = upcoming(data, NOW)
    expect(soon[0]).toMatchObject({ key: 'up_birth', date: '2026-12-12' })
    expect(soon.map((u) => u.key)).toContain('up_bills_weekly') // next Monday
  })
})

describe('profit per cow and summary', () => {
  it('values milk at the average price and shares dairy feed across the cattle', () => {
    const a = cow()
    const b = cow()
    const dry = cow({ lastCalved: undefined })
    const item = silage()
    const ali = { ...base(), name: 'Ali', rate: 200, billing: 'weekly' as const, active: true }
    const data = farm({
      animals: [a, b, dry],
      milk: [
        { ...base(), id: milkId(a.id, NOW), animalId: a.id, date: NOW, morning: 10 },
        { ...base(), id: milkId(b.id, NOW), animalId: b.id, date: NOW, morning: 2 },
      ],
      customers: [ali],
      deliveries: [{ ...base(), customerId: ali.id, date: NOW, litres: 10, rate: 200 }],
      feedItems: [item],
      feedIn: [{ ...base(), itemId: item.id, date: NOW, qty: 10, cost: 3000 }],
      treatments: [{ ...base(), animalId: b.id, date: NOW, symptoms: 'x', vetVisit: true, cost: 500 }],
    })
    const p = cowProfit(data, ledger(data), NOW, NOW)
    expect(p).toMatchObject({ price: 200, feedShare: 1000 })
    expect(p.rows).toEqual([
      { id: a.id, litres: 10, value: 2000, feed: 1000, own: 0, profit: 1000 },
      { id: b.id, litres: 2, value: 400, feed: 1000, own: 500, profit: -1100 },
    ])
    const s = farmSummary(data, '2026-12-07', '2026-12-13', NOW)
    expect(s).toMatchObject({ herd: 3, hasDairy: true, money: { income: 2000, running: 3500 } })
  })
})
