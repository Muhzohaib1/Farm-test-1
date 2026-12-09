import type { Animal, ISODate } from '../db/types'
import { addDays } from '../lib/dates'
import { isPresent, type FarmData } from './data'

export interface Withdrawal {
  animal: Animal
  /** Milk may be sold again from this date (undefined = no milk withdrawal now). */
  milkFrom?: ISODate
  /** May be sold for meat/slaughter again from this date. */
  meatFrom?: ISODate
  medicine: string
}

/**
 * Animals given a medicine whose withdrawal time has not passed yet.
 * A withdrawal of N days after a dose on day D means it is safe again from D + N.
 */
export function withdrawals(data: Pick<FarmData, 'treatments' | 'dewormings' | 'animalsById'>, now: ISODate): Withdrawal[] {
  const by = new Map<string, Withdrawal>()
  const note = (animalId: string, date: ISODate, medicine: string, milkDays?: number, meatDays?: number) => {
    const a = data.animalsById.get(animalId)
    if (!a || !isPresent(a)) return
    const milk = milkDays ? addDays(date, milkDays) : undefined
    const meat = meatDays ? addDays(date, meatDays) : undefined
    const live = (d?: ISODate) => (d && d > now ? d : undefined)
    if (!live(milk) && !live(meat)) return
    const cur = by.get(animalId) ?? { animal: a, medicine }
    if (live(milk) && (!cur.milkFrom || milk! > cur.milkFrom)) {
      cur.milkFrom = milk
      cur.medicine = medicine
    }
    if (live(meat) && (!cur.meatFrom || meat! > cur.meatFrom)) cur.meatFrom = meat
    by.set(animalId, cur)
  }
  for (const t of data.treatments) note(t.animalId, t.date, t.medicine ?? '', t.milkDays, t.meatDays)
  for (const d of data.dewormings) for (const id of d.animalIds) note(id, d.date, d.product, d.milkDays, d.meatDays)
  return [...by.values()]
}

export function withdrawalOf(animalId: string, list: Withdrawal[]): Withdrawal | undefined {
  return list.find((w) => w.animal.id === animalId)
}
