import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { LineChart, SERIES } from '../components/charts'
import { AnimalBadge, Btn, Card, Choice, DateField, Empty, Field, NumIn, Page, Req, TextArea, TextIn, Toggle, toast, toNum } from '../components/ui'
import { useFarm } from '../data'
import { add, batch, remove, tbl, update } from '../db/db'
import type { BillingCycle, ISODate, TableName, Tables } from '../db/types'
import { useI18n, type T } from '../i18n'
import { openPregnancies } from '../logic/breeding'
import {
  balance, billFor, cowsInMilk, dayTotal, deliveryId, dryOffDue, heatWatch, isInMilk, lastCalving, milkByDay, milkId, milkOf,
  milkReport, periodOf, pregChecksDue, presetRange, previousPeriod, waNumber, type Bill, type RangePreset,
} from '../logic/dairy'
import { addDays, daysBetween, fmtDate, today } from '../lib/dates'
import { fmtNum, fmtPKR } from '../lib/format'
import { compareTags } from '../lib/tags'
import { FormActions, useEditing, useParam, useSaved } from './common'
import { withdrawalOf, withdrawals } from '../logic/withdrawal'
import { cowProfit } from '../logic/dairy'
import { ledger } from '../logic/finance'
import { useRole } from '../auth/role'
import { isCattle } from '../db/types'

/** Create the record with this id, or update it if it already exists (e.g. synced from another phone). */
async function upsert<K extends TableName>(table: K, id: string, fields: Partial<Tables[K]>) {
  if (await tbl(table).get(id)) await update(table, id, { ...fields, deleted: false })
  else await add(table, { id, ...fields } as never)
}

const litres = (n: number) => `${fmtNum(n)} L`

/* ---------- Dairy overview ---------- */

export function Dairy() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const milking = useMemo(() => cowsInMilk(data).sort((a, b) => compareTags(a.tag, b.tag)), [data])
  const byDay = useMemo(() => milkByDay(data.milk), [data.milk])
  const todays = data.milk.filter((r) => r.date === now)
  const morning = todays.reduce((s, r) => s + (r.morning ?? 0), 0)
  const evening = todays.reduce((s, r) => s + (r.evening ?? 0), 0)
  const days = Array.from({ length: 14 }, (_, i) => addDays(now, i - 13))
  const females = data.animals.filter((a) => isCattle(a.species) && a.sex === 'F' && a.status !== 'sold' && a.status !== 'died')
  const pregnancies = openPregnancies(data.matings, data.births, data.animalsById, now).filter((p) => isCattle(p.female.species))
  const dry = females.filter((a) => lastCalving(a, data) && !isInMilk(a, data)).length
  const owed = data.customers.reduce((s, c) => s + Math.max(0, balance(c.id, data)), 0)
  const delivered = data.deliveries.filter((d) => d.date === now).reduce((s, d) => s + d.litres, 0)
  const week = useMemo(() => { const r = presetRange('this_week', now); return milkReport(data, r.start, r.end) }, [data, now])
  const month = useMemo(() => { const r = presetRange('this_month', now); return milkReport(data, r.start, r.end) }, [data, now])
  const noSell = withdrawals(data, now).filter((w) => w.milkFrom && isCattle(w.animal.species))
  const tasks = [
    ...noSell.map((w) => ({ key: `w${w.animal.id}`, text: `⛔ ${t('al_withdrawal_milk', { tag: w.animal.tag, d: fmtDate(w.milkFrom) })}`, link: `/animal/${w.animal.id}` })),
    ...heatWatch(data, now).map((h) => ({ key: `h${h.animal.id}`, text: `🔥 ${t('al_heat_one', { tag: h.animal.tag, d: fmtDate(h.expected) })}`, link: `/health/heat?animal=${h.animal.id}` })),
    ...pregChecksDue(data, now).map((p) => ({ key: `p${p.mating.id}`, text: `🩺 ${t('al_preg_check', { tag: p.female.tag })}`, link: `/breeding/mating?id=${p.mating.id}` })),
    ...dryOffDue(data, now).map((p) => ({ key: `d${p.female.id}`, text: `🛑 ${t('al_dry_off', { tag: p.female.tag, days: p.daysToDue })}`, link: `/dryoff?animal=${p.female.id}` })),
  ]

  return (
    <Page title={`🐄 ${t('dairy')}`}>
      <div className="row-actions">
        <Link to="/milk" className="btn btn-primary">🥛 {t('rec_milk')}</Link>
        <Link to="/delivery" className="btn btn-secondary">🚚 {t('add_delivery')}</Link>
      </div>
      <Card title={`${t('milk_today')} · ${fmtDate(now)}`}>
        <div className="hero">
          <span className="hero-num">{fmtNum(morning + evening)}</span>
          <span className="muted">{t('litres')}</span>
        </div>
        <div className="stat-grid three">
          <div className="stat"><span className="stat-label">{t('morning')}</span><span className="stat-value small-val">{litres(morning)}</span></div>
          <div className="stat"><span className="stat-label">{t('evening')}</span><span className="stat-value small-val">{litres(evening)}</span></div>
          <div className="stat"><span className="stat-label">{t('cows_milked')}</span><span className="stat-value small-val">{todays.filter((r) => dayTotal(r) > 0).length} / {milking.length}</span></div>
        </div>
        <div className="stat-grid">
          <div className="stat"><span className="stat-label">{t('this_week')}</span><span className="stat-value small-val">{litres(week.milked)}</span><span className="muted small">{t('sold')}: {litres(week.sold)}</span></div>
          <div className="stat"><span className="stat-label">{t('this_month')}</span><span className="stat-value small-val">{litres(month.milked)}</span><span className="muted small">{t('sold')}: {litres(month.sold)}</span></div>
        </div>
        {byDay.size > 0 && (
          <LineChart
            series={[{ label: t('litres'), color: SERIES[0], lines: [{ label: '', points: days.map((d, i) => ({ x: i, y: byDay.get(d) ?? 0 })) }] }]}
            fmtX={(x) => fmtDate(days[Math.round(x)] ?? '').slice(0, 5)}
            fmtY={(y) => String(Math.round(y))}
            height={160}
            endLabels
          />
        )}
        <Link to="/milk/report" className="btn btn-secondary btn-block">📊 {t('milk_report')}</Link>
      </Card>

      {tasks.length > 0 && (
        <Card title={t('needs_attention')}>
          <div className="list">
            {tasks.map((x) => <Link key={x.key} to={x.link} className="list-row">{x.text}</Link>)}
          </div>
        </Card>
      )}

      <Card title={t('dairy_herd')}>
        <div className="stat-grid three">
          <div className="stat"><span className="stat-label">{t('in_milk')}</span><span className="stat-value">{milking.length}</span></div>
          <div className="stat"><span className="stat-label">{t('dry')}</span><span className="stat-value">{dry}</span></div>
          <div className="stat"><span className="stat-label">{t('pregnant')}</span><span className="stat-value">{pregnancies.length}</span></div>
        </div>
        <div className="row-actions">
          <Link to="/health/heat" className="btn btn-secondary">🔥 {t('rec_heat')}</Link>
          <Link to="/breeding/mating" className="btn btn-secondary">💉 {t('rec_ai')}</Link>
        </div>
      </Card>

      <Card title={`${t('in_milk')} (${milking.length})`}>
        {milking.length ? (
          <div className="list">
            {milking.map((a) => {
              const recs = milkOf(data.milk, a.id).slice(-7)
              const avg = recs.length ? recs.reduce((s, r) => s + dayTotal(r), 0) / recs.length : undefined
              const calved = lastCalving(a, data)
              return (
                <Link key={a.id} to={`/animal/${a.id}`} className="list-row">
                  <AnimalBadge a={a} sub={`${calved ? t('days_in_milk', { n: daysBetween(calved, now) }) : ''}${avg !== undefined ? ` · ${t('avg_7_days')}: ${litres(avg)}` : ''}`} />
                </Link>
              )
            })}
          </div>
        ) : <Empty>{t('no_cows_in_milk')}</Empty>}
      </Card>

      <Card title={t('customers')}>
        <div className="kv"><span className="muted">{t('delivered_today')}</span><b>{litres(delivered)}</b></div>
        <div className="kv"><span className="muted">{t('owed_by_customers')}</span><b>{fmtPKR(owed)}</b></div>
        <div className="row-actions">
          <Link to="/customers" className="btn btn-secondary">👥 {t('customers')}</Link>
          <Link to="/deliveries" className="btn btn-secondary">🚚 {t('deliveries')}</Link>
        </div>
      </Card>
    </Page>
  )
}

/* ---------- Daily milk, one row per cow ---------- */

export function MilkRound() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const [date, setDate] = useState(today())
  const cows = useMemo(() => cowsInMilk(data).sort((a, b) => compareTags(a.tag, b.tag)), [data])
  const [edits, setEdits] = useState<Record<string, { morning?: string; evening?: string }>>({})
  const existing = (id: string) => data.milk.find((r) => r.animalId === id && r.date === date)
  const value = (id: string, k: 'morning' | 'evening') => edits[`${id}|${date}`]?.[k] ?? existing(id)?.[k]?.toString() ?? ''
  const set = (id: string, k: 'morning' | 'evening', v: string) => setEdits((e) => ({ ...e, [`${id}|${date}`]: { ...e[`${id}|${date}`], [k]: v } }))
  const total = cows.reduce((s, a) => s + (toNum(value(a.id, 'morning')) ?? 0) + (toNum(value(a.id, 'evening')) ?? 0), 0)
  const wds = useMemo(() => withdrawals(data, date), [data, date])
  const usual = (id: string) => {
    const recs = milkOf(data.milk, id).filter((r) => r.date < date).slice(-7)
    return recs.length ? recs.reduce((s, r) => s + dayTotal(r), 0) / recs.length : undefined
  }

  const save = async () => {
    await batch(async () => {
      for (const a of cows) {
        const m = toNum(value(a.id, 'morning'))
        const e = toNum(value(a.id, 'evening'))
        const id = milkId(a.id, date)
        const had = existing(a.id)
        if (m === undefined && e === undefined) {
          if (had) await remove('milk', id)
          continue
        }
        if (had && had.morning === m && had.evening === e) continue
        await upsert('milk', id, { animalId: a.id, date, morning: m, evening: e })
      }
    })
    toast(t('milk_saved', { l: fmtNum(total) }))
    nav(-1)
  }

  return (
    <Page title={`🥛 ${t('rec_milk')}`}>
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      {!cows.length && <Empty>{t('no_cows_in_milk')}</Empty>}
      <div className="milk-head" aria-hidden>
        <span />
        <span>{t('morning')}</span>
        <span>{t('evening')}</span>
      </div>
      {cows.map((a) => {
        const u = usual(a.id)
        return (
          <div key={a.id} className="milk-row">
            <div className="milk-cow">
              <b className="tag-text">{a.tag}</b>
              {u !== undefined && <span className="muted small">{t('usual')} {litres(u)}</span>}
              {withdrawalOf(a.id, wds)?.milkFrom && <span className="no-sell">⛔ {t('dont_sell_until', { d: fmtDate(withdrawalOf(a.id, wds)!.milkFrom) })}</span>}
            </div>
            <NumIn decimal value={value(a.id, 'morning')} onChange={(v) => set(a.id, 'morning', v)} placeholder="L" />
            <NumIn decimal value={value(a.id, 'evening')} onChange={(v) => set(a.id, 'evening', v)} placeholder="L" />
          </div>
        )
      })}
      <div className="info-box">🥛 {t('total')}: <b>{litres(total)}</b></div>
      <Btn onClick={() => void save()} disabled={!cows.length}>✓ {t('save')}</Btn>
    </Page>
  )
}

/* ---------- Drying off ---------- */

export function DryOffForm() {
  const { t } = useI18n()
  const data = useFarm()
  const saved = useSaved()
  const animalParam = useParam('animal')
  const milking = cowsInMilk(data)
  const [animalId, setAnimalId] = useState(animalParam)
  const [date, setDate] = useState(today())
  const a = animalId ? data.animalsById.get(animalId) : undefined
  return (
    <Page title={t('dry_off')}>
      <p className="muted small">{t('dry_off_help')}</p>
      <Field label={<Req>{t('select_animal')}</Req>}>
        <Choice value={animalId} onChange={setAnimalId} cols={3} options={milking.map((x) => ({ value: x.id, label: x.tag }))} />
      </Field>
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      <FormActions
        onSave={() => saved(() => update('animals', a!.id, { dryDate: date }), t('dried_off_done', { tag: a?.tag ?? '' }))}
        missing={[!a && t('select_animal')].filter((x): x is string => !!x)}
      />
    </Page>
  )
}

/* ---------- Customers ---------- */

export function Customers() {
  const { t } = useI18n()
  const data = useFarm()
  const list = [...data.customers].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
  return (
    <Page title={`👥 ${t('customers')}`} action={<Link to="/customer/new" className="icon-btn add" aria-label={t('add_customer')}>＋</Link>}>
      <div className="row-actions">
        <Link to="/delivery" className="btn btn-primary">🚚 {t('add_delivery')}</Link>
        <Link to="/payment" className="btn btn-secondary">💵 {t('rec_payment')}</Link>
      </div>
      <div className="row-actions">
        <Link to="/deliveries" className="btn btn-secondary">📋 {t('deliveries')}</Link>
        <Link to="/milk/report" className="btn btn-secondary">📊 {t('milk_report')}</Link>
      </div>
      {list.length ? (
        <div className="list">
          {list.map((c) => {
            const bal = balance(c.id, data)
            return (
              <Link key={c.id} to={`/customer/${c.id}`} className={`list-row${c.active ? '' : ' muted'}`}>
                <span className="grow">
                  <b>{c.name}</b>
                  <span className="sub">{fmtPKR(c.rate)}/L · {t(`billing_${c.billing}`)}{c.usualLitres ? ` · ${litres(c.usualLitres)}/${t('day')}` : ''}</span>
                </span>
                <b className={bal > 0 ? 'neg' : 'pos'}>{bal > 0 ? fmtPKR(bal) : bal < 0 ? `+${fmtPKR(-bal)}` : '✓'}</b>
              </Link>
            )
          })}
        </div>
      ) : (
        <Empty>{t('no_customers')}</Empty>
      )}
      <Link to="/customer/new" className="btn btn-secondary btn-block">＋ {t('add_customer')}</Link>
    </Page>
  )
}

export function CustomerForm() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const { id } = useParams()
  const editing = id ? data.customers.find((c) => c.id === id) : undefined
  const [name, setName] = useState(editing?.name ?? '')
  const [phone, setPhone] = useState(editing?.phone ?? '')
  const [rate, setRate] = useState(editing?.rate?.toString() ?? '')
  const [billing, setBilling] = useState<BillingCycle | undefined>(editing?.billing)
  const [usual, setUsual] = useState(editing?.usualLitres?.toString() ?? '')
  const [active, setActive] = useState(editing?.active ?? true)
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const missing = [!name.trim() && t('customer_name'), !toNum(rate) && t('rate_per_litre'), !billing && t('billing')].filter((x): x is string => !!x)
  const save = async () => {
    const rec = { name: name.trim(), phone: phone.trim() || undefined, rate: toNum(rate)!, billing: billing!, usualLitres: toNum(usual), active, notes: notes || undefined }
    if (editing) await update('customers', editing.id, rec)
    else await add('customers', rec)
    toast(t('saved'))
    nav(-1)
  }
  return (
    <Page title={editing ? editing.name : t('add_customer')}>
      <Field label={<Req>{t('customer_name')}</Req>}><TextIn value={name} onChange={setName} /></Field>
      <Field label={`${t('phone')} (${t('optional')})`}><TextIn type="tel" value={phone} onChange={setPhone} placeholder="03xx xxxxxxx" /></Field>
      <Field label={<Req>{t('rate_per_litre')}</Req>}><NumIn value={rate} onChange={setRate} /></Field>
      <Field label={<Req>{t('billing')}</Req>}>
        <Choice value={billing} onChange={setBilling} options={[{ value: 'weekly', label: t('billing_weekly') }, { value: 'monthly', label: t('billing_monthly') }]} />
      </Field>
      <Field label={`${t('usual_litres')} (${t('optional')})`} hint={t('usual_litres_help')}><NumIn decimal value={usual} onChange={setUsual} /></Field>
      {editing && <Toggle checked={active} onChange={setActive} label={t('customer_active')} />}
      {editing && rate && toNum(rate) !== editing.rate && <p className="muted small">{t('rate_change_note')}</p>}
      <Field label={t('notes')}><TextArea value={notes} onChange={setNotes} /></Field>
      <FormActions onSave={() => void save()} missing={missing} />
    </Page>
  )
}

/** The bill as text for WhatsApp, in the viewer's language. */
export function billText(t: T, b: Bill): string {
  const lines = [
    `🐄 ${t('app_name')} — ${t('milk_bill')}`,
    b.customer.name,
    `${fmtDate(b.start)} – ${fmtDate(b.end)}`,
    '',
    `${t('milk')}: ${fmtNum(b.litres)} L = ${fmtPKR(b.amount)}`,
  ]
  if (b.opening) lines.push(`${t('previous_balance')}: ${fmtPKR(b.opening)}`)
  if (b.paid) lines.push(`${t('paid')}: ${fmtPKR(b.paid)}`)
  lines.push(`*${t('balance_due')}: ${fmtPKR(b.closing)}*`)
  return lines.join('\n')
}

/* ---------- Pick a date range ---------- */

type Range = { start: ISODate; end: ISODate }
const PRESETS: RangePreset[] = ['this_week', 'last_week', 'this_month', 'last_month']

export function RangePicker({ value, onChange, extra }: { value: Range; onChange: (r: Range) => void; extra?: Array<{ label: string; range: Range }> }) {
  const { t } = useI18n()
  const now = today()
  const options = [...(extra ?? []), ...PRESETS.map((p) => ({ label: t(p), range: presetRange(p, now) }))]
  const seen = new Set<string>()
  const unique = options.filter((o) => {
    const k = `${o.range.start}|${o.range.end}`
    return seen.has(k) ? false : (seen.add(k), true)
  })
  const isOn = (r: Range) => r.start === value.start && r.end === value.end
  const [custom, setCustom] = useState(!unique.some((o) => isOn(o.range)))
  return (
    <div className="range-picker">
      <div className="chips scroll">
        {unique.map((o) => (
          <button key={o.label} className={`chip${!custom && isOn(o.range) ? ' on' : ''}`} onClick={() => { setCustom(false); onChange(o.range) }}>{o.label}</button>
        ))}
        <button className={`chip${custom ? ' on' : ''}`} onClick={() => setCustom(true)}>📅 {t('custom_range')}</button>
      </div>
      {custom && (
        <div className="range-dates">
          <DateField label={t('from_date')} value={value.start} onChange={(d) => onChange({ start: d, end: d > value.end ? d : value.end })} />
          <DateField label={t('to_date')} value={value.end} onChange={(d) => onChange({ start: d < value.start ? d : value.start, end: d })} />
        </div>
      )}
    </div>
  )
}

const deliveryLink = (id: string) => `/delivery?id=${encodeURIComponent(id)}`

/* ---------- Customer: dashboard for any dates, with a statement ---------- */

export function CustomerDetail() {
  const { t } = useI18n()
  const data = useFarm()
  const { id } = useParams()
  const c = data.customers.find((x) => x.id === id)
  const now = today()
  const [range, setRange] = useState<Range | undefined>()
  if (!c) return <Page title="?"><Empty /></Page>
  const current = periodOf(c.billing, now)
  const previous = previousPeriod(c.billing, now)
  const r = range ?? current
  const bill = billFor(c, data, r.start, r.end)
  const text = billText(t, bill)
  const wa = waNumber(c.phone)
  const bal = balance(c.id, data)
  const pays = data.payments.filter((p) => p.customerId === c.id && p.date >= r.start && p.date <= r.end)
  const lines = [
    ...bill.deliveries.map((d) => ({ key: d.id, date: d.date, litres: d.litres, amount: Math.round(d.litres * d.rate), paid: 0, link: deliveryLink(d.id), note: d.rate !== c.rate ? `@ ${fmtPKR(d.rate)}` : '' })),
    ...pays.map((p) => ({ key: p.id, date: p.date, litres: 0, amount: 0, paid: p.amount, link: `/payment?id=${p.id}`, note: p.note ?? '' })),
  ].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.litres - a.litres))
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ text })
      else {
        await navigator.clipboard.writeText(text)
        toast(t('copied'))
      }
    } catch {
      /* cancelled */
    }
  }
  return (
    <Page title={c.name} action={<Link to={`/customer/${c.id}/edit`} className="icon-btn" aria-label={t('edit')}>✎</Link>}>
      <Card>
        <div className="kv"><span className="muted">{t('balance_now')}</span><b className={bal > 0 ? 'neg' : 'pos'}>{fmtPKR(bal)}</b></div>
        <div className="kv"><span className="muted">{t('rate_per_litre')}</span><span>{fmtPKR(c.rate)} · {t(`billing_${c.billing}`)}</span></div>
        {c.phone && <div className="kv"><span className="muted">{t('phone')}</span><a href={`tel:${c.phone}`}>{c.phone}</a></div>}
        <div className="row-actions">
          <Link to={`/delivery?customer=${c.id}`} className="btn btn-primary">🚚 {t('add_delivery')}</Link>
          <Link to={`/payment?customer=${c.id}`} className="btn btn-secondary">💵 {t('rec_payment')}</Link>
        </div>
      </Card>
      <RangePicker
        value={r}
        onChange={setRange}
        extra={[
          { label: t(c.billing === 'weekly' ? 'this_week' : 'this_month'), range: current },
          { label: t(c.billing === 'weekly' ? 'last_week' : 'last_month'), range: previous },
        ]}
      />
      <Card title={`${fmtDate(bill.start)} – ${fmtDate(bill.end)}`}>
        <div className="stat-grid three">
          <div className="stat"><span className="stat-label">{t('milk_given')}</span><span className="stat-value small-val">{litres(bill.litres)}</span><span className="muted small">{t('n_days', { n: new Set(bill.deliveries.map((d) => d.date)).size })}</span></div>
          <div className="stat"><span className="stat-label">{t('amount')}</span><span className="stat-value small-val">{fmtPKR(bill.amount)}</span></div>
          <div className="stat"><span className="stat-label">{t('paid')}</span><span className="stat-value small-val pos">{fmtPKR(bill.paid)}</span></div>
        </div>
        <div className="kv"><span className="muted">{t('previous_balance')}</span><span>{fmtPKR(bill.opening)}</span></div>
        <div className="kv"><b>{t('balance_due')}</b><b className={bill.closing > 0 ? 'neg' : 'pos'}>{fmtPKR(bill.closing)}</b></div>
        <div className="row-actions">
          {wa ? (
            <a className="btn btn-primary" href={`https://wa.me/${wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">💬 {t('send_whatsapp')}</a>
          ) : (
            <Btn block={false} onClick={() => void share()}>📤 {t('share_bill')}</Btn>
          )}
        </div>
      </Card>
      <Card title={t('statement')}>
        {lines.length ? (
          <>
            <p className="muted small">{t('tap_to_change')}</p>
            <table className="table statement">
              <thead><tr><th>{t('date')}</th><th className="num">{t('litres_h')}</th><th className="num">{t('amount')}</th><th className="num">{t('paid')}</th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td><Link to={l.link}>{fmtDate(l.date)}</Link>{l.note && <span className="sub">{l.note}</span>}</td>
                    <td className="num"><Link to={l.link}>{l.litres ? fmtNum(l.litres) : ''}</Link></td>
                    <td className="num">{l.amount ? fmtPKR(l.amount) : ''}</td>
                    <td className="num pos"><Link to={l.link}>{l.paid ? fmtPKR(l.paid) : ''}</Link></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th>{t('total')}</th><th className="num">{fmtNum(bill.litres)}</th><th className="num">{fmtPKR(bill.amount)}</th><th className="num">{fmtPKR(bill.paid)}</th></tr>
              </tfoot>
            </table>
          </>
        ) : <Empty />}
      </Card>
    </Page>
  )
}

/* ---------- Milk given: one customer at a time ---------- */

export function DeliveryForm() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const editing = useEditing('deliveries')
  const customerParam = useParam('customer')
  const [customerId, setCustomerId] = useState(editing?.customerId ?? customerParam)
  const [date, setDate] = useState(editing?.date ?? today())
  const c = data.customers.find((x) => x.id === customerId)
  const other = c ? data.deliveries.find((d) => d.customerId === c.id && d.date === date && d.id !== editing?.id) : undefined
  const [litresIn, setLitres] = useState<string | undefined>(editing ? String(editing.litres) : undefined)
  const [rateIn, setRate] = useState<string | undefined>(editing ? String(editing.rate) : undefined)
  // Until typed in, show what is already recorded for that day, else the customer's usual amount and rate.
  const lValue = litresIn ?? (other ? String(other.litres) : c?.usualLitres ? String(c.usualLitres) : '')
  const rValue = rateIn ?? (other ? String(other.rate) : c ? String(c.rate) : '')
  const l = toNum(lValue)
  const rate = toNum(rValue)
  const missing = [!c && t('customer'), !l && t('litres'), !rate && t('rate_per_litre')].filter((x): x is string => !!x)
  const choose = (id: string) => {
    setCustomerId(id)
    if (!editing) {
      setLitres(undefined)
      setRate(undefined)
    }
  }

  const store = async () => {
    const id = deliveryId(c!.id, date)
    await batch(async () => {
      if (editing && editing.id !== id) await remove('deliveries', editing.id)
      await upsert('deliveries', id, { customerId: c!.id, date, litres: l!, rate: rate! })
    })
    toast(t('delivery_saved', { name: c!.name, l: litres(l!) }))
  }

  return (
    <Page title={`🚚 ${t('add_delivery')}`}>
      <Field label={<Req>{t('customer')}</Req>}>
        <Choice
          value={customerId}
          onChange={choose}
          cols={2}
          options={data.customers
            .filter((x) => x.active || x.id === customerId)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((x) => {
              const done = data.deliveries.some((d) => d.customerId === x.id && d.date === date)
              return { value: x.id, label: <>{x.name}{done && !editing ? ' ✓' : ''}</> }
            })}
        />
      </Field>
      {!data.customers.length && <Link to="/customer/new" className="btn btn-secondary btn-block">＋ {t('add_customer')}</Link>}
      {!editing && <p className="muted small">{t('delivery_tick_help')}</p>}
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      {other && <div className="info-box">⚠️ {t('delivery_exists', { l: litres(other.litres) })}</div>}
      <Field label={<Req>{t('litres_h')}</Req>}><NumIn decimal value={lValue} onChange={setLitres} placeholder="L" /></Field>
      <Field label={<Req>{t('rate_per_litre')}</Req>}><NumIn value={rValue} onChange={setRate} /></Field>
      {l && rate ? <div className="info-box">🧾 {litres(l)} × {fmtPKR(rate)} = <b>{fmtPKR(Math.round(l * rate))}</b></div> : null}
      <FormActions onSave={() => void store().then(() => nav(-1))} missing={missing} editing={editing} table="deliveries" />
      {!editing && missing.length === 0 && (
        <Btn kind="secondary" onClick={() => void store().then(() => { setCustomerId(undefined); setLitres(undefined); setRate(undefined); window.scrollTo(0, 0) })}>
          ＋ {t('save_and_next')}
        </Btn>
      )}
    </Page>
  )
}

/* ---------- All milk given, newest first ---------- */

export function Deliveries() {
  const { t } = useI18n()
  const data = useFarm()
  const [range, setRange] = useState<Range>(() => presetRange('this_week', today()))
  const report = useMemo(() => milkReport(data, range.start, range.end), [data, range])
  const name = (id: string) => data.customers.find((c) => c.id === id)?.name ?? '?'
  const days = report.days.filter((d) => d.deliveries.length)
  return (
    <Page title={`🚚 ${t('deliveries')}`} action={<Link to="/delivery" className="icon-btn add" aria-label={t('add_delivery')}>＋</Link>}>
      <Link to="/delivery" className="btn btn-primary btn-block">🚚 {t('add_delivery')}</Link>
      <RangePicker value={range} onChange={setRange} />
      <div className="info-box">🚚 {t('total')}: <b>{litres(report.sold)}</b> · {fmtPKR(report.amount)}</div>
      {days.length ? (
        days.map((d) => (
          <Card key={d.date} title={<span className="day-head"><span>{fmtDate(d.date)}</span><span className="muted small">{litres(d.sold)} · {fmtPKR(d.amount)}{d.milked ? ` · 🥛 ${litres(d.milked)}` : ''}</span></span>}>
            <div className="list">
              {d.deliveries.map((x) => (
                <Link key={x.id} to={deliveryLink(x.id)} className="list-row">
                  <span className="grow"><b>{name(x.customerId)}</b></span>
                  <span>{litres(x.litres)}</span>
                  <b className="num">{fmtPKR(Math.round(x.litres * x.rate))}</b>
                </Link>
              ))}
            </div>
          </Card>
        ))
      ) : <Empty />}
    </Page>
  )
}

/* ---------- Milk totals for any dates ---------- */

export function MilkReport() {
  const { t } = useI18n()
  const data = useFarm()
  const [range, setRange] = useState<Range>(() => presetRange('this_month', today()))
  const r = useMemo(() => milkReport(data, range.start, range.end), [data, range])
  const name = (id: string) => data.customers.find((c) => c.id === id)?.name ?? '?'
  const notSold = Math.max(0, Math.round((r.milked - r.sold) * 10) / 10)
  const { isOwner } = useRole()
  const profit = useMemo(() => cowProfit(data, ledger(data), range.start, range.end), [data, range])
  return (
    <Page title={`📊 ${t('milk_report')}`}>
      <RangePicker value={range} onChange={setRange} />
      <Card title={`${fmtDate(range.start)} – ${fmtDate(range.end)}`}>
        <div className="hero">
          <span className="hero-num">{fmtNum(r.milked)}</span>
          <span className="muted">{t('litres')} {t('milked').toLowerCase()}</span>
        </div>
        <div className="stat-grid three">
          <div className="stat"><span className="stat-label">{t('morning')}</span><span className="stat-value small-val">{litres(r.morning)}</span></div>
          <div className="stat"><span className="stat-label">{t('evening')}</span><span className="stat-value small-val">{litres(r.evening)}</span></div>
          <div className="stat"><span className="stat-label">{t('avg_per_day')}</span><span className="stat-value small-val">{litres(r.perDay)}</span></div>
        </div>
        <div className="stat-grid three">
          <div className="stat"><span className="stat-label">{t('sold')}</span><span className="stat-value small-val">{litres(r.sold)}</span><span className="muted small">{fmtPKR(r.amount)}</span></div>
          <div className="stat"><span className="stat-label">{t('not_sold')}</span><span className="stat-value small-val">{litres(notSold)}</span><span className="muted small">{t('not_sold_help')}</span></div>
          <div className="stat"><span className="stat-label">{t('payments_in')}</span><span className="stat-value small-val pos">{fmtPKR(r.paid)}</span></div>
        </div>
      </Card>

      <Card title={t('by_customer')}>
        {r.byCustomer.length ? (
          <table className="table">
            <thead><tr><th>{t('customer')}</th><th className="num">{t('litres_h')}</th><th className="num">{t('amount')}</th><th className="num">{t('paid')}</th></tr></thead>
            <tbody>
              {r.byCustomer.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/customer/${c.id}`}>{name(c.id)}</Link></td>
                  <td className="num">{fmtNum(c.litres)}</td>
                  <td className="num">{fmtPKR(c.amount)}</td>
                  <td className="num pos">{c.paid ? fmtPKR(c.paid) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty />}
      </Card>

      <Card title={t('by_day')}>
        {r.days.length ? (
          <>
            <p className="muted small">{t('by_day_help')}</p>
            <table className="table">
              <thead><tr><th>{t('date')}</th><th className="num">{t('milked')}</th><th className="num">{t('sold')}</th><th className="num">{t('amount')}</th></tr></thead>
              <tbody>
                {r.days.map((d) => (
                  <DayRows key={d.date} d={d} name={name} />
                ))}
              </tbody>
            </table>
          </>
        ) : <Empty />}
      </Card>

      {isOwner && profit.rows.length > 0 && (
        <Card title={t('profit_per_cow')}>
          <p className="muted small">{t('profit_per_cow_help', { p: fmtPKR(profit.price), f: fmtPKR(profit.feedShare) })}</p>
          <table className="table">
            <thead><tr><th>{t('tag')}</th><th className="num">{t('milk_value')}</th><th className="num">{t('costs')}</th><th className="num">{t('profit')}</th></tr></thead>
            <tbody>
              {profit.rows.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/animal/${c.id}`}>{data.animalsById.get(c.id)?.tag ?? '?'}</Link></td>
                  <td className="num">{fmtPKR(c.value)}</td>
                  <td className="num">{fmtPKR(c.feed + c.own)}</td>
                  <td className={`num ${c.profit >= 0 ? 'pos' : 'neg'}`}>{c.profit < 0 ? '−' : ''}{fmtPKR(Math.abs(c.profit))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {profit.feedShare === 0 && <p className="muted small">{t('profit_no_feed')}</p>}
        </Card>
      )}

      <Card title={t('by_cow')}>
        {r.byCow.length ? (
          <table className="table">
            <thead><tr><th>{t('tag')}</th><th className="num">{t('litres_h')}</th><th className="num">{t('avg_per_day')}</th></tr></thead>
            <tbody>
              {r.byCow.map((c) => (
                <tr key={c.id}>
                  <td><Link to={`/animal/${c.id}`}>{data.animalsById.get(c.id)?.tag ?? '?'}</Link></td>
                  <td className="num">{fmtNum(c.litres)}</td>
                  <td className="num">{c.days ? fmtNum(Math.round((c.litres / c.days) * 10) / 10) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty />}
      </Card>
    </Page>
  )
}

function DayRows({ d, name }: { d: ReturnType<typeof milkReport>['days'][number]; name: (id: string) => string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <tr className={`clickable${open ? ' on' : ''}`} onClick={() => setOpen(!open)}>
        <td>{d.deliveries.length ? (open ? '▾ ' : '▸ ') : ''}{fmtDate(d.date)}</td>
        <td className="num">{d.milked ? fmtNum(d.milked) : '—'}</td>
        <td className="num">{d.sold ? fmtNum(d.sold) : '—'}</td>
        <td className="num">{d.amount ? fmtPKR(d.amount) : ''}</td>
      </tr>
      {open &&
        d.deliveries.map((x) => (
          <tr key={x.id} className="sub-row">
            <td colSpan={2}><Link to={deliveryLink(x.id)}>↳ {name(x.customerId)}</Link></td>
            <td className="num">{fmtNum(x.litres)}</td>
            <td className="num">{fmtPKR(Math.round(x.litres * x.rate))}</td>
          </tr>
        ))}
    </>
  )
}

export function PaymentForm() {
  const { t } = useI18n()
  const data = useFarm()
  const editing = useEditing('payments')
  const saved = useSaved()
  const customerParam = useParam('customer')
  const [customerId, setCustomerId] = useState(editing?.customerId ?? customerParam)
  const [amount, setAmount] = useState(editing?.amount?.toString() ?? '')
  const [date, setDate] = useState(editing?.date ?? today())
  const [note, setNote] = useState(editing?.note ?? '')
  const c = data.customers.find((x) => x.id === customerId)
  const owed = c ? balance(c.id, data) + (editing?.amount ?? 0) : undefined
  const save = () =>
    saved(async () => {
      const rec = { customerId: customerId!, amount: toNum(amount)!, date, note: note || undefined }
      if (editing) await update('payments', editing.id, rec)
      else await add('payments', rec)
    })
  return (
    <Page title={`💵 ${t('rec_payment')}`}>
      <Field label={<Req>{t('customer')}</Req>}>
        <Choice
          value={customerId}
          onChange={setCustomerId}
          cols={2}
          options={data.customers.filter((x) => x.active || x.id === customerId).map((x) => ({ value: x.id, label: x.name }))}
        />
      </Field>
      {owed !== undefined && (
        <div className="info-box">
          {t('balance_now')}: <b>{fmtPKR(owed)}</b>
          {owed > 0 && !amount && <button type="button" className="chip" onClick={() => setAmount(String(owed))}>{t('pay_all')}</button>}
        </div>
      )}
      <Field label={<Req>{t('amount')}</Req>}><NumIn value={amount} onChange={setAmount} /></Field>
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      <Field label={`${t('notes')} (${t('optional')})`}><TextIn value={note} onChange={setNote} /></Field>
      <FormActions onSave={save} missing={[!customerId && t('customer'), !toNum(amount) && t('amount')].filter((x): x is string => !!x)} editing={editing} table="payments" />
    </Page>
  )
}

/** Milk per day for one cow over the last two months (for her profile). */
export function CowMilkChart({ animalId }: { animalId: string }) {
  const { t } = useI18n()
  const data = useFarm()
  const recs = milkOf(data.milk, animalId).filter((r) => r.date >= addDays(today(), -60))
  if (!recs.length) return <Empty>{t('no_milk_records')}</Empty>
  return (
    <LineChart
      series={[{ label: t('litres'), color: SERIES[0], lines: [{ label: '', points: recs.map((r) => ({ x: daysBetween(recs[0].date, r.date), y: dayTotal(r) })) }] }]}
      fmtX={(x) => fmtDate(addDays(recs[0].date, Math.round(x))).slice(0, 5)}
      fmtY={(y) => String(Math.round(y))}
      endLabels
    />
  )
}

