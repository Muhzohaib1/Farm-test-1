import { describe, expect, it } from 'vitest'
import type { Animal, Base, FeedItem, Worker } from '../db/types'
import { computeAlerts } from './alerts'
import { cowProfit, milkId } from './dairy'
import { buildData, type RawData } from './data'
import { feedLow, feedStock, herdOn } from './feed'
import { investmentRecovery, ledger, spread, summariseRange } from './finance'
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
  feedItems: [], feedIn: [], feedCounts: [], workers: [], wagePayments: [], settings: [],
})
const farm = (p: Partial<RawData>) => {
  const raw = { ...empty(), ...p }
  return buildData(raw, raw.animals)
}
const cow = (p: Partial<Animal> = {}): Animal => ({ ...base(), tag: `C-${n}`, species: 'cow', sex: 'F', breed: 'sahiwal', source: 'bought', status: 'on_farm', dob: '2021-01-01', lastCalved: '2026-10-01', ...p })
const worker = (p: Partial<Worker> = {}): Worker => ({ ...base(), name: 'Akbar', wage: 30000, start: '2026-10-16', section: 'shared', active: true, ...p })

describe('feed stock', () => {
  const goat = (p: Partial<Animal> = {}): Animal => ({ ...base(), tag: `D-${n}`, species: 'goat', sex: 'F', breed: 'beetal', source: 'bought', status: 'on_farm', dob: '2023-01-01', ...p })
  const bhoosa = (p: Partial<FeedItem> = {}): FeedItem => ({ ...base(), id: 'feed:bhoosa', name: 'Bhoosa', unit: 'kg', category: 'bhoosa', perDay: 0, section: 'shared', active: true, perCow: 8, perGoat: 1.5, ...p })
  const buy = (date: string, qty: number, unit?: 'kg' | 'maund' | 'bag') => ({ ...base(), date, category: 'bhoosa' as const, amount: 1000, qty, qtyUnit: unit })

  it('adds feed bought as an expense and takes off daily use from the next day', () => {
    // 2 cows × 8 + 4 goats × 1.5 = 22 kg a day
    const animals = [cow(), cow(), goat(), goat(), goat(), goat()]
    const data = farm({ animals, feedItems: [bhoosa()], expenses: [buy('2026-12-01', 10, 'maund')] }) // 400 kg
    expect(feedStock(data, 'bhoosa', '2026-12-01')).toMatchObject({ stock: 400, perDay: 22, daysLeft: 18 })
    // 8 days later: 400 − 8 × 22
    expect(feedStock(data, 'bhoosa', NOW)).toMatchObject({ stock: 224, daysLeft: 10 })
  })

  it('never goes below 0, and a new purchase starts again from what was bought', () => {
    const data = farm({ animals: [cow()], feedItems: [bhoosa()], expenses: [buy('2026-12-01', 20), buy('2026-12-08', 2, 'bag')] }) // 20 kg, then 100 kg
    // 8 kg a day: 12 left on the 2nd, 4 on the 3rd, empty on the 4th; bought 100 kg on the 8th; 8 kg used on the 9th
    expect(feedStock(data, 'bhoosa', '2026-12-07')).toMatchObject({ stock: 0, emptySince: '2026-12-04' })
    expect(feedStock(data, 'bhoosa', NOW)).toMatchObject({ stock: 92 })
    expect(computeAlerts(farm({ animals: [cow()], feedItems: [bhoosa()], expenses: [buy('2026-12-01', 20)] }), NOW).find((a) => a.id === 'feed-bhoosa')).toMatchObject({ kind: 'feed_out', level: 'red' })
  })

  it('counts only animals on the farm each day, and a stock count resets the figure', () => {
    const sold = cow({ status: 'sold', exitDate: '2026-12-05' })
    const data = farm({
      animals: [cow(), sold],
      feedItems: [bhoosa()],
      expenses: [buy('2026-12-01', 400)],
      feedCounts: [{ ...base(), itemId: 'feed:bhoosa', date: '2026-12-07', qty: 300 }],
    })
    // 2nd–4th: 2 cows (16/day), 5th onwards 1 cow; count 300 on the 7th, then 2 days × 8
    expect(feedStock(data, 'bhoosa', '2026-12-06')).toMatchObject({ stock: 400 - 3 * 16 - 2 * 8 })
    expect(feedStock(data, 'bhoosa', NOW)).toMatchObject({ stock: 284, lastCount: { date: '2026-12-07', qty: 300 } })
    expect(feedLow(data, NOW)).toEqual([])
  })

  it('still counts the cost of feed bought in the money pages, and wages as labour', () => {
    const w = worker()
    const data = farm({
      expenses: [{ ...buy('2026-12-01', 10, 'maund'), amount: 5000, section: 'dairy' }],
      workers: [w],
      wagePayments: [{ ...base(), workerId: w.id, date: '2026-12-02', amount: 30000, kind: 'wage' }],
    })
    const s = summariseRange(ledger(data), '2026-12-01', '2026-12-31')
    expect(s).toMatchObject({ running: 35000, byCategory: { bhoosa: 5000, labour: 30000 } })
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
    const ali = { ...base(), name: 'Ali', rate: 200, billing: 'weekly' as const, active: true }
    const data = farm({
      animals: [a, b, dry],
      milk: [
        { ...base(), id: milkId(a.id, NOW), animalId: a.id, date: NOW, morning: 10 },
        { ...base(), id: milkId(b.id, NOW), animalId: b.id, date: NOW, morning: 2 },
      ],
      customers: [ali],
      deliveries: [{ ...base(), customerId: ali.id, date: NOW, litres: 10, rate: 200 }],
      expenses: [{ ...base(), date: NOW, category: 'silage', amount: 3000, section: 'dairy', qty: 10, qtyUnit: 'bag' }],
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

describe('spreading big costs', () => {
  it('shares a cost equally over the months, the last share taking the rounding', () => {
    const parts = spread(100000, '2026-11-20', 3)
    expect(parts).toEqual([
      { date: '2026-11-20', amount: 33333, n: 1 },
      { date: '2026-12-01', amount: 33333, n: 2 },
      { date: '2027-01-01', amount: 33334, n: 3 },
    ])
  })

  it('spreads a building over 10 years in profit & loss', () => {
    const data = farm({ expenses: [{ ...base(), date: '2026-01-15', category: 'building', amount: 1200000, spreadMonths: 120 }] })
    const e = ledger(data)
    expect(summariseRange(e, '2026-03-01', '2026-03-31').running).toBe(10000)
    expect(summariseRange(e, '2026-01-01', '2026-12-31').running).toBe(120000)
    expect(summariseRange(e, '2035-12-01', '2035-12-31').running).toBe(10000) // last month
    expect(summariseRange(e, '2036-01-01', '2036-12-31').running).toBe(0)
  })

  it('spreads animals bought when the farm chooses to, charging the rest when one is sold', () => {
    const kept = cow({ purchasePrice: 240000, purchaseDate: '2026-01-10' })
    const sold = cow({ purchasePrice: 120000, purchaseDate: '2026-01-10', status: 'sold', exitDate: '2026-06-05' })
    const raw = { animals: [kept, sold] }
    // not spread: an investment, not a cost
    expect(summariseRange(ledger(farm(raw)), '2026-01-01', '2026-01-31')).toMatchObject({ running: 0, livestock: 360000 })
    const data = farm({ ...raw, settings: [{ ...base(), id: 'finance', animalSpreadMonths: 24 }] })
    const e = ledger(data)
    expect(summariseRange(e, '2026-01-01', '2026-01-31')).toMatchObject({ running: 10000 + 5000, livestock: 0 })
    // sold in June: the 5 shares paid so far (25,000), the remaining 95,000 counted in June
    expect(summariseRange(e, '2026-06-01', '2026-06-30').running).toBe(10000 + 95000)
    expect(summariseRange(e, '2026-07-01', '2026-07-31').running).toBe(10000)
    expect(investmentRecovery(e, '2026-12-31').invested).toBe(0)
  })
})

describe('calves and feed', () => {
  it('counts cows and buffalo under a year as calves with their own amount', () => {
    const big = cow()
    const calf = cow({ dob: '2026-06-01', lastCalved: undefined })
    const noDob = cow({ dob: undefined })
    const s: FeedItem = { ...base(), id: 'feed:bhoosa', name: 'Bhoosa', unit: 'kg', category: 'bhoosa', perDay: 0, section: 'shared', active: true, perCow: 8, perCalf: 2 }
    const starter: FeedItem = { ...s, id: 'feed:calf_starter', category: 'calf_starter', perCow: undefined, perCalf: 1 }
    const data = farm({ animals: [big, calf, noDob], feedItems: [s, starter] })
    expect(herdOn(data.animals, NOW)).toMatchObject({ cattle: 2, calves: 1 })
    expect(feedStock(data, 'bhoosa', NOW).perDay).toBe(18)
    expect(feedStock(data, 'calf_starter', NOW).perDay).toBe(1)
    // a year after birth the calf eats like a cow
    expect(herdOn(data.animals, '2027-06-01')).toMatchObject({ cattle: 3, calves: 0 })
  })
})
