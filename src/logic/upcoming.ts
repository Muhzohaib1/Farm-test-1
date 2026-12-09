import { isCattle, type ISODate } from '../db/types'
import type { Key } from '../i18n/en'
import { addDays, daysBetween, maxDate } from '../lib/dates'
import { openPregnancies } from './breeding'
import { cowsInMilk, dayTotal, HEAT_CYCLE_DAYS, lastCalving, PREG_CHECK_DAYS, periodOf } from './dairy'
import { isPresent, type FarmData } from './data'
import { allFeedStock } from './feed'
import { EID_UL_ADHA } from './readiness'
import { nextPayday } from './staff'
import { withdrawals } from './withdrawal'

export interface Upcoming {
  id: string
  date: ISODate
  icon: string
  key: Key
  params: Record<string, string | number>
  link: string
}

/** Things that will happen in the next `days` days (tomorrow onwards), soonest first. */
export function upcoming(data: FarmData, now: ISODate, days = 7): Upcoming[] {
  const out: Upcoming[] = []
  const end = addDays(now, days)
  const within = (d: ISODate) => d > now && d <= end

  for (const p of openPregnancies(data.matings, data.births, data.animalsById, now)) {
    if (within(p.mating.dueDate)) out.push({ id: `b${p.mating.id}`, date: p.mating.dueDate, icon: '🍼', key: 'up_birth', params: { tag: p.female.tag }, link: `/animal/${p.female.id}` })
    const check = addDays(p.mating.date, PREG_CHECK_DAYS)
    if (isCattle(p.female.species) && !p.mating.pregResult && within(check)) {
      out.push({ id: `p${p.mating.id}`, date: check, icon: '🩺', key: 'up_preg_check', params: { tag: p.female.tag }, link: `/breeding/mating?id=${p.mating.id}` })
    }
  }

  // Next expected heat for cattle that are not confirmed pregnant
  const pregnant = new Set(openPregnancies(data.matings, data.births, data.animalsById, now).filter((p) => p.mating.pregResult === 'pregnant').map((p) => p.female.id))
  for (const a of data.animals) {
    if (!isPresent(a) || !isCattle(a.species) || a.sex !== 'F' || pregnant.has(a.id)) continue
    const from = maxDate([...data.heats.filter((h) => h.animalId === a.id).map((h) => h.date), ...data.matings.filter((m) => m.femaleId === a.id && !m.failed).map((m) => m.date)])
    if (!from) continue
    const calved = lastCalving(a, data)
    if (calved && from < calved) continue
    for (let k = 1; k <= 4; k++) {
      const d = addDays(from, k * HEAT_CYCLE_DAYS)
      if (d > end) break
      if (within(d) && daysBetween(now, d) > 2) out.push({ id: `h${a.id}`, date: d, icon: '🔥', key: 'up_heat', params: { tag: a.tag }, link: `/health/heat?animal=${a.id}` })
    }
  }

  for (const f of allFeedStock(data, now)) {
    if (f.daysLeft === undefined || f.daysLeft < 1 || !(data.feedIn.some((x) => x.itemId === f.item.id) || f.lastCount)) continue
    const d = addDays(now, f.daysLeft)
    if (within(d)) out.push({ id: `f${f.item.id}`, date: d, icon: '🌾', key: 'up_feed_out', params: { name: f.item.name }, link: `/feed/item/${f.item.id}` })
  }

  for (const w of withdrawals(data, now)) {
    if (w.milkFrom && within(w.milkFrom)) out.push({ id: `wm${w.animal.id}`, date: w.milkFrom, icon: '🥛', key: 'up_milk_ok', params: { tag: w.animal.tag }, link: `/animal/${w.animal.id}` })
    if (w.meatFrom && within(w.meatFrom)) out.push({ id: `wt${w.animal.id}`, date: w.meatFrom, icon: '✅', key: 'up_meat_ok', params: { tag: w.animal.tag }, link: `/animal/${w.animal.id}` })
  }

  const payday = nextPayday(now)
  if (within(payday) && data.workers.some((w) => w.active)) out.push({ id: 'pay', date: payday, icon: '👷', key: 'up_wages', params: {}, link: '/staff' })

  for (const cycle of ['weekly', 'monthly'] as const) {
    if (!data.customers.some((c) => c.active && c.billing === cycle)) continue
    const next = addDays(periodOf(cycle, now).end, 1)
    if (within(next)) out.push({ id: `bill-${cycle}`, date: next, icon: '🧾', key: cycle === 'weekly' ? 'up_bills_weekly' : 'up_bills_monthly', params: {}, link: '/customers' })
  }

  const eid = EID_UL_ADHA.find(within)
  if (eid) out.push({ id: 'eid', date: eid, icon: '🐐', key: 'up_eid', params: {}, link: '/animals?filter=sell' })

  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** Today's routine jobs and whether they are done. */
export function todayChecklist(data: FarmData, now: ISODate) {
  const items: Array<{ id: string; done: boolean; key: Key; params: Record<string, string | number>; link: string }> = []
  const cows = cowsInMilk(data)
  if (cows.length) {
    const milked = cows.filter((a) => data.milk.some((r) => r.animalId === a.id && r.date === now && dayTotal(r) > 0)).length
    items.push({ id: 'milk', done: milked === cows.length, key: 'today_milk', params: { n: milked, m: cows.length }, link: '/milk' })
  }
  const regular = data.customers.filter((c) => c.active && c.usualLitres)
  if (regular.length) {
    const given = regular.filter((c) => data.deliveries.some((d) => d.customerId === c.id && d.date === now)).length
    items.push({ id: 'deliveries', done: given === regular.length, key: 'today_deliveries', params: { n: given, m: regular.length }, link: '/delivery' })
  }
  const inQ = data.quarantine.filter((q) => !q.releasedDate && data.animalsById.get(q.animalId)?.status === 'quarantine')
  if (inQ.length) {
    const checked = inQ.filter((q) => q.dailyChecks.includes(now)).length
    items.push({ id: 'quarantine', done: checked === inQ.length, key: 'today_quarantine', params: { n: checked, m: inQ.length }, link: '/quarantine' })
  }
  return items
}
