import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, Empty, Page } from '../components/ui'
import { useFarm } from '../data'
import { db } from '../db/db'
import { TABLE_NAMES, type Base, type TableName } from '../db/types'
import { useI18n, type Key, type T } from '../i18n'
import type { FarmData } from '../logic/data'
import { fmtDate } from '../lib/dates'

type Row = Base & Record<string, unknown>

/** Where to open a record, and a short description of it. */
function describe(t: T, data: FarmData, table: TableName, r: Row): { text: string; link?: string } {
  const tag = (id: unknown) => data.animalsById.get(String(id))?.tag ?? data.allAnimals.find((a) => a.id === id)?.tag ?? '?'
  const cust = (id: unknown) => data.customers.find((c) => c.id === id)?.name ?? '?'
  const q = `?id=${encodeURIComponent(r.id)}`
  const d = r.date ? ` · ${fmtDate(String(r.date))}` : ''
  switch (table) {
    case 'animals': return { text: `🐐 ${r.tag}`, link: `/animal/${r.id}` }
    case 'sales': return { text: `💰 ${tag(r.animalId)}${d}`, link: `/sale${q}` }
    case 'deaths': return { text: `✝️ ${tag(r.animalId)}${d}`, link: `/death${q}` }
    case 'expenses': return { text: `🧾 ${t(`cat_${r.category}` as Key)} · Rs ${r.amount}${d}`, link: `/expense${q}` }
    case 'weights': return { text: `⚖️ ${tag(r.animalId)} ${r.kg} kg${d}`, link: `/weight${q}` }
    case 'treatments': return { text: `💊 ${tag(r.animalId)}${d}`, link: `/health/treatment${q}` }
    case 'dewormings': return { text: `🪱 ${r.product}${d}`, link: `/health/deworm${q}` }
    case 'vaccinations': return { text: `💉 ${data.vaccineTypes.find((v) => v.id === r.vaccineTypeId)?.name ?? ''}${d}`, link: `/health/vaccinate${q}` }
    case 'matings': return { text: `🐣 ${tag(r.femaleId)}${d}`, link: `/breeding/mating${q}` }
    case 'births': return { text: `🍼 ${tag(r.motherId)}${d}`, link: `/breeding/birth${q}` }
    case 'milk': return { text: `🥛 ${tag(r.animalId)} ${(Number(r.morning ?? 0) + Number(r.evening ?? 0))} L${d}`, link: '/milk' }
    case 'deliveries': return { text: `🚚 ${cust(r.customerId)} ${r.litres} L${d}`, link: `/delivery${q}` }
    case 'payments': return { text: `💵 ${cust(r.customerId)} Rs ${r.amount}${d}`, link: `/payment${q}` }
    case 'customers': return { text: `👥 ${r.name}`, link: `/customer/${r.id}` }
    case 'feedItems': return { text: `⚙️ ${r.name}`, link: String(r.id).startsWith('feed:') ? `/feed/${String(r.id).slice(5)}` : undefined }
    case 'feedIn': return { text: `🛒 ${data.feedItems.find((i) => i.id === r.itemId)?.name ?? ''} +${r.qty}${d}` }
    case 'feedCounts': return { text: `🔢 ${String(r.itemId).startsWith('feed:') ? t(`cat_${String(r.itemId).slice(5)}` as Key) : ''} ${r.qty} kg${d}`, link: `/feed/count${q}` }
    case 'workers': return { text: `👷 ${r.name}`, link: `/worker/${r.id}` }
    case 'wagePayments': return { text: `💵 ${data.workers.find((w) => w.id === r.workerId)?.name ?? ''} Rs ${r.amount}${d}`, link: `/wage${q}` }
    case 'heats': return { text: `🔥 ${tag(r.animalId)}${d}`, link: `/health/heat${q}` }
    case 'mastitis': return { text: `🧪 ${tag(r.animalId)}${d}`, link: `/health/mastitis${q}` }
    case 'tickSprays': return { text: `🕷️ ${r.product}${d}`, link: `/health/ticks${q}` }
    case 'shearings': return { text: `✂️${d}`, link: `/shearing${q}` }
    case 'famacha': return { text: `👁️ ${tag(r.animalId)} ${r.score}${d}` }
    case 'quarantine': return { text: `🚧 ${tag(r.animalId)}`, link: '/quarantine' }
    default: return { text: `${t(`tbl_${table}` as Key)}${d}` }
  }
}

/** The latest changes from everyone, newest first, including deletions. */
export function Activity() {
  const { t } = useI18n()
  const data = useFarm()
  const [who, setWho] = useState<string | null>(null)
  const rows = useLiveQuery(async () => {
    const names = TABLE_NAMES.filter((n) => n !== 'photos')
    const lists = await Promise.all(names.map((n) => db.table(n).orderBy('updatedAt').reverse().limit(150).toArray()))
    return names
      .flatMap((n, i) => (lists[i] as Row[]).filter((r) => r.updatedAt > 0).map((r) => ({ table: n, r })))
      .sort((a, b) => b.r.updatedAt - a.r.updatedAt)
      .slice(0, 300)
  }, [])
  if (!rows) return <Page title={t('activity')}><p>…</p></Page>
  const people = Array.from(new Set(rows.map((x) => x.r.updatedBy).filter((x): x is string => !!x)))
  const shown = who ? rows.filter((x) => x.r.updatedBy === who) : rows
  const days = new Map<string, typeof shown>()
  for (const x of shown) {
    const day = new Date(x.r.updatedAt).toLocaleDateString('en-GB')
    days.set(day, [...(days.get(day) ?? []), x])
  }
  return (
    <Page title={`🕘 ${t('activity')}`}>
      <p className="muted small">{t('activity_help')}</p>
      {people.length > 1 && (
        <div className="chips scroll">
          <button className={`chip${who === null ? ' on' : ''}`} onClick={() => setWho(null)}>{t('everyone')}</button>
          {people.map((p) => <button key={p} className={`chip${who === p ? ' on' : ''}`} onClick={() => setWho(p)}>{p}</button>)}
        </div>
      )}
      {!shown.length && <Empty />}
      {[...days].map(([day, list]) => (
        <Card key={day} title={day}>
          <div className="list">
            {list.map(({ table, r }) => {
              const { text, link } = describe(t, data, table, r)
              const what = r.deleted ? t('act_deleted') : r.createdAt === r.updatedAt || Math.abs(r.updatedAt - r.createdAt) < 2000 ? t('act_added') : t('act_changed')
              const body = (
                <>
                  <span className="grow">
                    <span className={r.deleted ? 'struck' : ''}>{text}</span>
                    <span className="sub">{what} · {r.updatedBy ?? '?'} · {new Date(r.updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
                  </span>
                </>
              )
              return link && !r.deleted ? (
                <Link key={`${table}:${r.id}`} to={link} className="list-row">{body}</Link>
              ) : (
                <div key={`${table}:${r.id}`} className="list-row">{body}</div>
              )
            })}
          </div>
        </Card>
      ))}
    </Page>
  )
}
