import type { Animal, ISODate, Sex, Species } from '../db/types'
import { today } from './dates'

/**
 * Tag scheme:
 *   D-01 / B-01      goat or sheep: female / male
 *   K26-01 / L26-01  goat kid / lamb born on farm in 2026
 *   C-01 / BL-01     cow / bull
 *   CF26-01          cow calf born in 2026
 *   BF-01 / BB-01    buffalo / buffalo bull
 *   BC26-01          buffalo calf born in 2026
 */
const ADULT_PREFIX: Record<Species, Record<Sex, string>> = {
  goat: { F: 'D-', M: 'B-' },
  sheep: { F: 'D-', M: 'B-' },
  cow: { F: 'C-', M: 'BL-' },
  buffalo: { F: 'BF-', M: 'BB-' },
}
const NEWBORN_PREFIX: Record<Species, string> = { goat: 'K', sheep: 'L', cow: 'CF', buffalo: 'BC' }

export function tagPrefix(opts: { species: Species; sex: Sex; newborn: boolean; date?: ISODate }): string {
  if (opts.newborn) {
    const yy = (opts.date ?? today()).slice(2, 4)
    return `${NEWBORN_PREFIX[opts.species]}${yy}-`
  }
  return ADULT_PREFIX[opts.species][opts.sex]
}

/** Normalise a typed tag: trim, upper-case, no spaces. */
export function normTag(t: string): string {
  return t.trim().toUpperCase().replace(/\s+/g, '')
}

/**
 * Next free number for a prefix. Looks at every animal ever recorded, including
 * deleted, sold and dead ones, so numbers are never reused.
 */
export function nextTag(prefix: string, allAnimals: Pick<Animal, 'tag'>[], extraTaken: string[] = []): string {
  let max = 0
  const re = new RegExp(`^${prefix.replace(/[-]/g, '\\-')}(\\d+)$`)
  for (const t of [...allAnimals.map((a) => a.tag), ...extraTaken]) {
    const m = normTag(t).match(re)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}${String(max + 1).padStart(2, '0')}`
}

/** Suggest `count` consecutive new tags for a prefix. */
export function nextTags(prefix: string, allAnimals: Pick<Animal, 'tag'>[], count: number): string[] {
  const out: string[] = []
  for (let i = 0; i < count; i++) out.push(nextTag(prefix, allAnimals, out))
  return out
}

export function tagTaken(tag: string, allAnimals: Pick<Animal, 'tag' | 'id'>[], exceptId?: string): boolean {
  const n = normTag(tag)
  return allAnimals.some((a) => a.id !== exceptId && normTag(a.tag) === n)
}

/** Natural sort so D-2 comes before D-10. */
export function compareTags(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true })
}
