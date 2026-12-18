// Dates are stored as ISO "YYYY-MM-DD" strings and shown as DD/MM/YYYY.
export type ISODate = string

export interface Base {
  id: string
  createdAt: number
  updatedAt: number
  updatedBy?: string // name of the person who last changed it
  createdBy?: string // name of the person who first entered it (records made before this was added don't have it)
  deleted?: boolean
}

export const SPECIES = ['goat', 'sheep', 'cow', 'buffalo'] as const
export type Species = (typeof SPECIES)[number]
/** Cows and buffalo: milked, bred by AI, longer pregnancies. */
export const isCattle = (s: Species) => s === 'cow' || s === 'buffalo'
export type Section = 'dairy' | 'small' | 'shared'
/** Which part of the business an animal belongs to. */
export const sectionOf = (s: Species): Section => (isCattle(s) ? 'dairy' : 'small')

export type Sex = 'F' | 'M'
export const BREEDS_BY_SPECIES = {
  goat: ['beetal', 'pahari', 'waziri', 'cross', 'other'],
  sheep: ['dumba', 'pahari', 'waziri', 'cross', 'other'],
  cow: ['sahiwal', 'cholistani', 'red_sindhi', 'tharparkar', 'dhanni', 'friesian_cross', 'jersey_cross', 'cross', 'other'],
  buffalo: ['nili_ravi', 'kundi', 'azi_kheli', 'cross', 'other'],
} as const
export const BREEDS = [
  'beetal', 'pahari', 'dumba', 'waziri', 'sahiwal', 'cholistani', 'red_sindhi', 'tharparkar', 'dhanni',
  'friesian_cross', 'jersey_cross', 'nili_ravi', 'kundi', 'azi_kheli', 'cross', 'other',
] as const
export type Breed = (typeof BREEDS)[number]
export type Source = 'born' | 'bought'
export type AnimalStatus = 'quarantine' | 'on_farm' | 'sold' | 'died'

export interface Animal extends Base {
  tag: string
  species: Species
  sex: Sex
  breed: Breed
  dob?: ISODate
  dobApprox?: boolean
  motherTag?: string
  fatherTag?: string
  source: Source
  purchaseDate?: ISODate
  purchasePrice?: number
  status: AnimalStatus
  exitDate?: ISODate // date sold or died
  breedingMale?: boolean
  breedingStart?: ISODate
  separatedDate?: ISODate // young male separated from females
  lastCalved?: ISODate // cattle entered while already in milk: when she last gave birth
  dryDate?: ISODate // cattle: milking stopped (dried off) on this date
  hasPhoto?: boolean
  notes?: string
}

/** Photos live in their own table so animal rows stay small when syncing. id = animal id. */
export interface Photo extends Base {
  data: string // compressed JPEG data URL
}

/** Ear tag replaced; the number stays the same. */
export interface TagEvent extends Base {
  animalId: string
  date: ISODate
  reason?: string
}

export type MatingMethod = 'natural' | 'ai'
export type PregResult = 'pregnant' | 'open'

export interface Mating extends Base {
  femaleId: string
  maleId?: string // natural mating: the male from the herd
  method?: MatingMethod // missing = natural (records made before AI existed)
  semen?: string // AI: semen bull's name or code
  technician?: string
  cost?: number // AI fee
  date: ISODate
  dueDate: ISODate
  pregCheckDate?: ISODate
  pregResult?: PregResult
  failed?: boolean // female did not get pregnant
  override?: boolean
  overrideReason?: string
}

export interface Kid {
  sex: Sex
  alive: boolean
  animalId?: string
}

export interface Birth extends Base {
  motherId: string
  fatherId?: string
  matingId?: string
  sireName?: string // AI semen bull, when the father is not in the herd
  date: ISODate
  kids: Kid[]
  notes?: string
}

export const DRUG_GROUPS = ['benzimidazole', 'levamisole', 'macrocyclic', 'closantel', 'other'] as const
export type DrugGroup = (typeof DRUG_GROUPS)[number]

export interface Deworming extends Base {
  date: ISODate
  product: string
  group: DrugGroup
  dose?: string
  wholeHerd: boolean
  animalIds: string[]
  cost?: number
  milkDays?: number // milk must not be sold for this many days after
  meatDays?: number // animals must not be sold for meat for this many days after
}

export interface Famacha extends Base {
  animalId: string
  date: ISODate
  score: 1 | 2 | 3 | 4 | 5
}

/** 'both' = goats and sheep (from the first version), 'cattle' = cows and buffalo. */
export type VaccineSpecies = Species | 'both' | 'cattle'

export interface VaccineType extends Base {
  name: string
  species: VaccineSpecies
  intervalDays: number // 0 = given once in a lifetime
  minAgeDays: number
  maxAgeDays?: number // only given up to this age
  sex?: Sex // only for this sex
  note?: string
  builtin?: boolean
}

export interface Vaccination extends Base {
  vaccineTypeId: string
  date: ISODate
  wholeHerd: boolean
  animalIds: string[]
  cost?: number
}

export interface Treatment extends Base {
  animalId: string
  date: ISODate
  symptoms: string
  medicine?: string
  vetVisit: boolean
  cost?: number
  notes?: string
  milkDays?: number // milk withdrawal: don't sell her milk for this many days
  meatDays?: number // meat withdrawal: don't sell the animal for slaughter for this many days
}

export const DEATH_CAUSES = [
  'disease', 'worms', 'pneumonia', 'diarrhoea', 'bloat', 'birth', 'weak_newborn',
  'predator', 'injury', 'poisoning', 'heat', 'unknown', 'other',
] as const
export type DeathCause = (typeof DEATH_CAUSES)[number]

export interface Death extends Base {
  animalId: string
  date: ISODate
  cause: DeathCause
  notes?: string
}

export interface Quarantine extends Base {
  animalId: string
  startDate: ISODate
  dewormed?: boolean
  vaccinated?: boolean
  liceChecked?: boolean
  dailyChecks: ISODate[]
  releasedDate?: ISODate
}

export interface Weight extends Base {
  animalId: string
  date: ISODate
  kg: number
}

export interface Shearing extends Base {
  date: ISODate
  animalIds: string[]
  woolKg?: number
  woolIncome?: number
}

export const SALE_REASONS = ['eid', 'meat', 'breeding', 'other'] as const
export type SaleReason = (typeof SALE_REASONS)[number]

export interface Sale extends Base {
  animalId: string
  date: ISODate
  buyer?: string
  price: number
  reason: SaleReason
}

/** Day-to-day costs of running the farm: taken off monthly profit. */
export const RUNNING_CATEGORIES = [
  'feed', 'silage', 'concentrate', 'straw', 'bhoosa', 'khal', 'choker', 'calf_starter', 'medicine', 'vet', 'ai', 'labour', 'rent', 'electricity', 'equipment', 'transport', 'other',
] as const
/** Big one-time purchases for the farm. Only land is kept out of monthly profit; the rest count as a cost in the month they are paid. */
export const CAPITAL_CATEGORIES = ['land', 'building', 'machinery', 'water', 'fencing', 'vehicle', 'capital_other'] as const
export const EXPENSE_CATEGORIES = [...RUNNING_CATEGORIES, ...CAPITAL_CATEGORIES] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]
export type ExpenseKind = 'running' | 'capital'

export function expenseKind(c: ExpenseCategory): ExpenseKind {
  return (CAPITAL_CATEGORIES as readonly string[]).includes(c) ? 'capital' : 'running'
}

/** Land is an investment that keeps its value; everything else is a cost in the month it is paid. */
export function countsInProfit(c: ExpenseCategory): boolean {
  return c !== 'land'
}

export interface Expense extends Base {
  date: ISODate
  category: ExpenseCategory
  amount: number
  note?: string
  hasPhoto?: boolean // invoice photo stored in `photos` under the same id
  section?: Section // missing = goats & sheep (records made before the dairy)
  qty?: number // feed: how much was bought (adds to feed stock)
  qtyUnit?: QtyUnit
  spreadMonths?: number // big purchase: cost shared equally over this many months, starting the month paid
}

/** Units feed is bought in. Stock is kept in kg: 1 maund = 40 kg, a bag = the feed's bag weight. */
export const QTY_UNITS = ['kg', 'maund', 'bag'] as const
export type QtyUnit = (typeof QTY_UNITS)[number]
export const KG_PER_MAUND = 40

/** Cattle: seen on heat. The next heat is expected about 21 days later. */
export interface Heat extends Base {
  animalId: string
  date: ISODate
  notes?: string
}

export type MastitisResult = 'negative' | 'trace' | 'positive'
export interface MastitisTest extends Base {
  animalId: string
  date: ISODate
  result: MastitisResult
  notes?: string
}

export interface TickSpray extends Base {
  date: ISODate
  product: string
  wholeHerd: boolean
  animalIds: string[]
  cost?: number
}

/** One cow's milk on one day. id = `milk:<animalId>:<date>` so two phones never make two rows. */
export interface MilkRecord extends Base {
  animalId: string
  date: ISODate
  morning?: number // litres
  evening?: number
}

export type BillingCycle = 'weekly' | 'monthly'
export interface Customer extends Base {
  name: string
  phone?: string
  rate: number // Rs per litre
  billing: BillingCycle
  usualLitres?: number // usual daily quantity, pre-filled on the deliveries sheet
  active: boolean
  notes?: string
}

/** Milk given to a customer on one day. id = `del:<customerId>:<date>`. */
export interface Delivery extends Base {
  customerId: string
  date: ISODate
  litres: number
  rate: number // Rs per litre on that day
}

export interface Payment extends Base {
  customerId: string
  date: ISODate
  amount: number
  note?: string
}

/* ---------- feed stock ---------- */

export const FEED_UNITS = ['kg', 'maund', 'bag', 'bale', 'trolley'] as const
export type FeedUnit = (typeof FEED_UNITS)[number]
/** Expense categories that are feed: buying them with a quantity adds to that feed's stock. */
export const FEED_CATEGORIES = ['bhoosa', 'silage', 'concentrate', 'khal', 'choker', 'calf_starter', 'feed', 'straw'] as const
export type FeedCategory = (typeof FEED_CATEGORIES)[number]

/**
 * Settings for one feed. Current records have id `feed:<category>` (one per feed
 * category) and say how much each animal eats per day, in kg. Records made by the
 * first version (random ids, `perDay` in `unit`) are no longer used for stock.
 */
export interface FeedItem extends Base {
  name: string
  unit: FeedUnit
  category: FeedCategory
  perDay: number
  section: Section
  active: boolean
  perCow?: number // kg per cow or buffalo per day (calves under a year not included)
  perCalf?: number // kg per calf (cow or buffalo under a year) per day
  perGoat?: number // kg per goat per day
  perSheep?: number // kg per sheep per day
  bagKg?: number // weight of one bag, for purchases entered in bags (default 50)
}

/** Feed bought (adds to stock; its cost goes to the money pages). */
export interface FeedIn extends Base {
  itemId: string
  date: ISODate
  qty: number
  cost?: number
  note?: string
}

/** Stock actually counted on a day. Resets the estimate. */
export interface FeedCount extends Base {
  itemId: string
  date: ISODate
  qty: number
}

/* ---------- staff ---------- */

export interface Worker extends Base {
  name: string
  phone?: string
  wage: number // Rs per month
  start: ISODate
  end?: ISODate // left the farm
  section: Section
  active: boolean
  notes?: string
}

export type WageKind = 'wage' | 'advance'
export interface WagePayment extends Base {
  workerId: string
  date: ISODate
  amount: number
  kind: WageKind
  note?: string
}

/** Farm-wide settings, one record per id (e.g. 'finance'). */
export interface FarmSettings extends Base {
  /** Animals bought: purchase price shared over this many months (missing/0 = kept as an investment, not a cost). */
  animalSpreadMonths?: number
}

export interface Tables {
  animals: Animal
  photos: Photo
  tagEvents: TagEvent
  matings: Mating
  births: Birth
  dewormings: Deworming
  famacha: Famacha
  vaccineTypes: VaccineType
  vaccinations: Vaccination
  treatments: Treatment
  deaths: Death
  quarantine: Quarantine
  weights: Weight
  shearings: Shearing
  sales: Sale
  expenses: Expense
  heats: Heat
  mastitis: MastitisTest
  tickSprays: TickSpray
  milk: MilkRecord
  customers: Customer
  deliveries: Delivery
  payments: Payment
  feedItems: FeedItem
  feedIn: FeedIn
  feedCounts: FeedCount
  workers: Worker
  wagePayments: WagePayment
  settings: FarmSettings
}
export type TableName = keyof Tables

export const TABLE_NAMES: TableName[] = [
  'animals', 'photos', 'tagEvents', 'matings', 'births', 'dewormings', 'famacha', 'vaccineTypes',
  'vaccinations', 'treatments', 'deaths', 'quarantine', 'weights', 'shearings', 'sales', 'expenses',
  'heats', 'mastitis', 'tickSprays', 'milk', 'customers', 'deliveries', 'payments',
  'feedItems', 'feedIn', 'feedCounts', 'workers', 'wagePayments', 'settings',
]

/** Fields supplied by the caller when creating a record. */
export type Draft<T extends Base> = Omit<T, keyof Base> & Partial<Pick<Base, 'id'>>
