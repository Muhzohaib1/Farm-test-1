import { describe, expect, it } from 'vitest'
import type { Animal, Base, Customer, MilkRecord, VaccineType } from '../db/types'
import { DEFAULT_VACCINES } from '../db/defaults'
import { addDays } from '../lib/dates'
import { nextTag, tagPrefix } from '../lib/tags'
import { computeAlerts } from './alerts'
import { checkSemen, dueDate } from './breeding'
import { billFor, balance, billsDue, calvingInterval, dryOffDue, heatWatch, isInMilk, lowYield, milkId, milkReport, periodOf, pregChecksDue, presetRange, waNumber } from './dairy'
import { buildData, type RawData } from './data'
import { forSection, ledger, summarise } from './finance'
import { appliesTo, famachaDue, vaccinesDue } from './health'
import { readyForBreeding, readyToSell } from './readiness'

const NOW = '2026-12-05'
let n = 0
const base = (): Base => ({ id: `d${++n}`, createdAt: n, updatedAt: n })
const cow = (p: Partial<Animal>): Animal => ({ ...base(), tag: `C-${n}`, species: 'cow', sex: 'F', breed: 'sahiwal', source: 'born', status: 'on_farm', dob: '2021-01-01', ...p })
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
const milk = (animalId: string, daysAgo: number, litres: number): MilkRecord => ({ ...base(), id: milkId(animalId, addDays(NOW, -daysAgo)), animalId, date: addDays(NOW, -daysAgo), morning: litres / 2, evening: litres / 2 })

describe('cattle basics', () => {
  it('uses cattle due dates', () => {
    expect(dueDate('cow', '2026-01-01')).toBe(addDays('2026-01-01', 283))
    expect(dueDate('buffalo', '2026-01-01')).toBe(addDays('2026-01-01', 310))
  })
  it('suggests cattle and buffalo tags', () => {
    expect(tagPrefix({ species: 'cow', sex: 'F', newborn: false })).toBe('C-')
    expect(tagPrefix({ species: 'cow', sex: 'M', newborn: false })).toBe('BL-')
    expect(tagPrefix({ species: 'cow', sex: 'F', newborn: true, date: '2026-05-01' })).toBe('CF26-')
    expect(tagPrefix({ species: 'buffalo', sex: 'F', newborn: false })).toBe('BF-')
    expect(tagPrefix({ species: 'buffalo', sex: 'M', newborn: false })).toBe('BB-')
    expect(tagPrefix({ species: 'buffalo', sex: 'M', newborn: true, date: '2026-05-01' })).toBe('BC26-')
    // a bull's BL- numbers don't clash with a buffalo bull's BB-
    expect(nextTag('BL-', [{ tag: 'BB-03' }, { tag: 'BL-01' }])).toBe('BL-02')
  })
  it('warns when AI semen is the heifer’s own father', () => {
    expect(checkSemen({ fatherTag: 'HOLSTEIN-77' }, ' holstein-77 ').blocked).toBe(true)
    expect(checkSemen({ fatherTag: 'HOLSTEIN-77' }, 'SAHIWAL-12').blocked).toBe(false)
  })
  it('matches vaccines to the right animals', () => {
    const vt = (p: Partial<VaccineType>) => ({ ...base(), name: 'x', species: 'both', intervalDays: 365, minAgeDays: 0, ...p }) as VaccineType
    expect(appliesTo(vt({ species: 'both' }), { species: 'goat', sex: 'F' })).toBe(true)
    expect(appliesTo(vt({ species: 'both' }), { species: 'cow', sex: 'F' })).toBe(false) // 'both' = goats & sheep
    expect(appliesTo(vt({ species: 'cattle' }), { species: 'buffalo', sex: 'M' })).toBe(true)
    expect(appliesTo(vt({ species: 'cattle', sex: 'F' }), { species: 'cow', sex: 'M' })).toBe(false)
  })
  it('gives brucellosis once, to heifer calves of the right age', () => {
    const types = DEFAULT_VACCINES.filter((v) => v.id === 'vt-brucella').map((v) => ({ ...v, createdAt: 0, updatedAt: 0 }))
    const calf = cow({ dob: addDays(NOW, -150) })
    const old = cow({ dob: '2020-01-01' })
    const bullCalf = cow({ sex: 'M', dob: addDays(NOW, -150) })
    expect(vaccinesDue(types, [], [calf, old, bullCalf], NOW)[0].due.map((d) => d.animal.id)).toEqual([calf.id])
    const given = { ...base(), vaccineTypeId: 'vt-brucella', date: addDays(NOW, -10), wholeHerd: false, animalIds: [calf.id] }
    expect(vaccinesDue(types, [given], [calf], addDays(NOW, 400))).toHaveLength(0)
  })
  it('leaves cattle out of eyelid checks', () => {
    expect(famachaDue([cow({})], [], NOW)).toHaveLength(0)
  })
})

describe('milking', () => {
  it('knows which cows are in milk', () => {
    const fresh = cow({})
    const dry = cow({ lastCalved: '2026-01-01', dryDate: '2026-10-01' })
    const enteredMilking = cow({ lastCalved: '2026-09-01' })
    const heifer = cow({ dob: '2025-06-01' })
    const data = farm({ animals: [fresh, dry, enteredMilking, heifer], births: [{ ...base(), motherId: fresh.id, date: '2026-11-01', kids: [] }] })
    expect([fresh, dry, enteredMilking, heifer].map((a) => isInMilk(a, data))).toEqual([true, false, true, false])
  })
  it('warns when a cow suddenly gives much less milk', () => {
    const a = cow({ lastCalved: '2026-08-01' })
    const b = cow({ lastCalved: '2026-08-01' })
    const recs = [1, 2, 3, 4, 5, 6, 7].flatMap((d) => [milk(a.id, d, 12), milk(b.id, d, 12)])
    const data = farm({ animals: [a, b], milk: [...recs, milk(a.id, 0, 6), milk(b.id, 0, 11)] })
    const low = lowYield(data, NOW)
    expect(low.map((l) => [l.animal.id, l.dropPct])).toEqual([[a.id, 50]])
  })
  it('works out the calving interval', () => {
    const a = cow({})
    const data = farm({ animals: [a], births: ['2024-01-01', '2024-12-26', '2025-12-21'].map((date) => ({ ...base(), motherId: a.id, date, kids: [] })) })
    expect(calvingInterval(a, data)).toBe(360) // 720 days over two intervals (2024 is a leap year)
  })
})

describe('AI, heat and dry-off', () => {
  const ai = (femaleId: string, daysAgo: number, extra = {}) => ({
    ...base(), femaleId, method: 'ai' as const, semen: 'SAHIWAL-12', date: addDays(NOW, -daysAgo), dueDate: dueDate('cow', addDays(NOW, -daysAgo)), ...extra,
  })
  it('asks for a pregnancy check 60 days after AI', () => {
    const a = cow({})
    expect(pregChecksDue(farm({ animals: [a], matings: [ai(a.id, 61)] }), NOW)).toHaveLength(1)
    expect(pregChecksDue(farm({ animals: [a], matings: [ai(a.id, 30)] }), NOW)).toHaveLength(0)
    expect(pregChecksDue(farm({ animals: [a], matings: [ai(a.id, 61, { pregResult: 'pregnant' })] }), NOW)).toHaveLength(0)
  })
  it('watches for heat 21 days after a heat or an unconfirmed AI', () => {
    const a = cow({})
    const b = cow({})
    const c = cow({})
    const data = farm({
      animals: [a, b, c],
      heats: [{ ...base(), animalId: a.id, date: addDays(NOW, -21) }],
      matings: [ai(b.id, 20), ai(c.id, 21, { pregResult: 'pregnant' })],
    })
    expect(heatWatch(data, NOW).map((h) => h.animal.id).sort()).toEqual([a.id, b.id].sort())
  })
  it('reminds to dry off a pregnant cow 60 days before calving', () => {
    const a = cow({ lastCalved: '2026-01-10' })
    const m = { ...ai(a.id, 240), pregResult: 'pregnant' as const }
    expect(dryOffDue(farm({ animals: [a], matings: [m] }), NOW)).toHaveLength(1) // due in 43 days
  })
  it('heifers and cows ready for AI', () => {
    const heifer = cow({ dob: addDays(NOW, -470) })
    const young = cow({ dob: addDays(NOW, -300) })
    const justCalved = cow({ lastCalved: addDays(NOW, -30) })
    const rested = cow({ lastCalved: addDays(NOW, -70) })
    const buffaloHeifer = cow({ species: 'buffalo', breed: 'nili_ravi', dob: addDays(NOW, -500) })
    const data = farm({ animals: [heifer, young, justCalved, rested, buffaloHeifer] })
    expect(readyForBreeding(data, NOW).map((a) => a.id).sort()).toEqual([heifer.id, rested.id].sort())
  })
  it('bull calves ready to sell at 18 months', () => {
    const bull = cow({ sex: 'M', dob: addDays(NOW, -560) })
    const young = cow({ sex: 'M', dob: addDays(NOW, -400) })
    expect(readyToSell(farm({ animals: [bull, young] }), NOW).map((a) => a.id)).toEqual([bull.id])
  })
})

describe('customers and bills', () => {
  const cust = (p: Partial<Customer> = {}): Customer => ({ ...base(), name: 'Hotel Al-Noor', rate: 220, billing: 'monthly', active: true, ...p })
  it('finds weekly and monthly periods', () => {
    expect(periodOf('monthly', '2026-11-17')).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(periodOf('weekly', '2026-12-05')).toEqual({ start: '2026-11-30', end: '2026-12-06' }) // Mon–Sun
    expect(periodOf('weekly', '2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-12-06' })
  })
  it('makes a bill with opening balance, payments and closing balance', () => {
    const c = cust()
    const data = farm({
      customers: [c],
      deliveries: [
        { ...base(), customerId: c.id, date: '2026-10-31', litres: 10, rate: 200 }, // October: 2,000
        { ...base(), customerId: c.id, date: '2026-11-01', litres: 5, rate: 220 },
        { ...base(), customerId: c.id, date: '2026-11-02', litres: 5.5, rate: 220 },
      ],
      payments: [{ ...base(), customerId: c.id, date: '2026-11-10', amount: 3000 }],
    })
    const b = billFor(c, data, '2026-11-01', '2026-11-30')
    expect(b).toMatchObject({ litres: 10.5, amount: 2310, opening: 2000, paid: 3000, closing: 1310 })
    expect(balance(c.id, data)).toBe(1310)
  })
  it('flags bills due in the first days of a new period', () => {
    const c = cust({ billing: 'weekly' })
    const data = farm({ customers: [c], deliveries: [{ ...base(), customerId: c.id, date: '2026-11-25', litres: 4, rate: 220 }] })
    expect(billsDue(data, '2026-11-30')).toHaveLength(1) // Monday after the week
    expect(billsDue(data, '2026-12-04')).toHaveLength(0)
  })
  it('turns Pakistani numbers into WhatsApp numbers', () => {
    expect(waNumber('0300 1234567')).toBe('923001234567')
    expect(waNumber('+44 7700 900123')).toBe('447700900123')
    expect(waNumber('12')).toBeUndefined()
  })
})

describe('dairy money', () => {
  it('counts milk sales as dairy income and keeps the businesses apart', () => {
    const c: Customer = { ...base(), name: 'X', rate: 200, billing: 'monthly', active: true }
    const goat: Animal = { ...cow({}), species: 'goat', breed: 'beetal', tag: 'D-01' }
    const data = farm({
      animals: [goat],
      customers: [c],
      deliveries: [{ ...base(), customerId: c.id, date: '2026-11-03', litres: 100, rate: 200 }],
      expenses: [
        { ...base(), date: '2026-11-01', category: 'concentrate', amount: 5000, section: 'dairy' },
        { ...base(), date: '2026-11-01', category: 'labour', amount: 3000, section: 'shared' },
        { ...base(), date: '2026-11-01', category: 'feed', amount: 1000 }, // older record: goats & sheep
      ],
      sales: [{ ...base(), animalId: goat.id, date: '2026-11-05', price: 40000, reason: 'eid' }],
    })
    const all = ledger(data)
    expect(summarise(forSection(all, 'dairy'), '2026-11')).toMatchObject({ income: 20000, running: 5000, profit: 15000 })
    expect(summarise(forSection(all, 'small'), '2026-11')).toMatchObject({ income: 40000, running: 1000 })
    expect(summarise(forSection(all, 'all'), '2026-11')).toMatchObject({ income: 60000, running: 9000 })
  })
  it('shows dairy reminders on Home', () => {
    const a = cow({ lastCalved: '2026-08-01' })
    const kinds = computeAlerts(farm({ animals: [a] }), NOW).map((x) => x.kind)
    expect(kinds).toContain('mastitis_due')
    expect(kinds).toContain('tick_due')
    expect(kinds).not.toContain('famacha_due')
  })
})

describe('milk report', () => {
  it('totals milk, sales and payments in a date range, by day, customer and cow', () => {
    const a = cow({})
    const b = cow({})
    const ali: Customer = { ...base(), name: 'Ali', rate: 200, billing: 'weekly', active: true }
    const data = farm({
      animals: [a, b],
      milk: [milk(a.id, 0, 10), milk(b.id, 0, 6), milk(a.id, 1, 8), milk(a.id, 40, 99)],
      customers: [ali],
      deliveries: [
        { ...base(), customerId: ali.id, date: NOW, litres: 5, rate: 200 },
        { ...base(), customerId: ali.id, date: addDays(NOW, -1), litres: 4, rate: 180 },
      ],
      payments: [{ ...base(), customerId: ali.id, date: NOW, amount: 1000 }],
    })
    const r = milkReport(data, addDays(NOW, -6), NOW)
    expect(r).toMatchObject({ milked: 24, sold: 9, amount: 1720, paid: 1000, perDay: 12 })
    expect(r.days.map((d) => [d.date, d.milked, d.sold])).toEqual([[NOW, 16, 5], [addDays(NOW, -1), 8, 4]])
    expect(r.byCustomer).toEqual([{ id: ali.id, litres: 9, amount: 1720, paid: 1000 }])
    expect(r.byCow[0]).toEqual({ id: a.id, litres: 18, days: 2 })
  })

  it('works out this/last week and month', () => {
    expect(presetRange('this_week', '2026-12-05')).toEqual({ start: '2026-11-30', end: '2026-12-06' })
    expect(presetRange('last_month', '2026-12-05')).toEqual({ start: '2026-11-01', end: '2026-11-30' })
  })
})
