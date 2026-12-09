import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Card, Choice, DateField, Empty, Field, NumIn, Page, Req, TextIn, Toggle, toast, toNum } from '../components/ui'
import { useFarm } from '../data'
import { add, update } from '../db/db'
import { FEED_CATEGORIES, FEED_UNITS, isCattle, type FeedCategory, type FeedUnit, type Section } from '../db/types'
import { useI18n, type T } from '../i18n'
import { feedStock, FEED_LOW_DAYS } from '../logic/feed'
import { addDays, fmtDate, today } from '../lib/dates'
import { fmtNum, fmtPKR } from '../lib/format'
import { FormActions, useEditing, useParam, useSaved } from './common'

export const qtyText = (t: T, n: number, unit: FeedUnit) => `${fmtNum(n)} ${t(`unit_${unit}`)}`

function StockBar({ days }: { days?: number }) {
  if (days === undefined) return null
  const pct = Math.min(100, (days / 30) * 100)
  return (
    <span className="stock-bar" aria-hidden>
      <span className={days <= 3 ? 'red' : days <= FEED_LOW_DAYS ? 'amber' : 'ok'} style={{ width: `${Math.max(4, pct)}%` }} />
    </span>
  )
}

/* ---------- list ---------- */

export function FeedStock() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const items = data.feedItems
    .map((i) => feedStock(i, data, now))
    .sort((a, b) => Number(b.item.active) - Number(a.item.active) || (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999))
  return (
    <Page title={`🌾 ${t('feed_stock')}`} action={<Link to="/feed/item/new" className="icon-btn add" aria-label={t('add_feed_item')}>＋</Link>}>
      {items.length > 0 && (
        <div className="row-actions">
          <Link to="/feed/in" className="btn btn-primary">🛒 {t('feed_bought')}</Link>
          <Link to="/feed/count" className="btn btn-secondary">🔢 {t('feed_count')}</Link>
        </div>
      )}
      <p className="muted small">{t('feed_help')}</p>
      {items.length ? (
        <div className="list">
          {items.map((f) => (
            <Link key={f.item.id} to={`/feed/item/${f.item.id}`} className={`list-row feed-row${f.item.active ? '' : ' muted'}`}>
              <span className="grow">
                <b>{f.item.name}</b>
                <span className="sub">
                  {t('in_stock')}: <b>{qtyText(t, f.stock, f.item.unit)}</b>
                  {f.daysLeft !== undefined && ` · ${t('days_left', { n: f.daysLeft })}`}
                </span>
                <StockBar days={f.daysLeft} />
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <Empty>{t('no_feed_items')}</Empty>
      )}
      <Link to="/feed/item/new" className="btn btn-secondary btn-block">＋ {t('add_feed_item')}</Link>
    </Page>
  )
}

/* ---------- one feed: stock and history ---------- */

export function FeedItemDetail() {
  const { t } = useI18n()
  const data = useFarm()
  const { id } = useParams()
  const item = data.feedItems.find((i) => i.id === id)
  if (!item) return <Page title="?"><Empty /></Page>
  const now = today()
  const f = feedStock(item, data, now)
  const history = [
    ...data.feedIn.filter((x) => x.itemId === item.id).map((x) => ({ id: x.id, date: x.date, text: `🛒 +${qtyText(t, x.qty, item.unit)}`, extra: x.cost ? fmtPKR(x.cost) : '', link: `/feed/in?id=${x.id}` })),
    ...data.feedCounts.filter((x) => x.itemId === item.id).map((x) => ({ id: x.id, date: x.date, text: `🔢 ${t('counted')}: ${qtyText(t, x.qty, item.unit)}`, extra: '', link: `/feed/count?id=${x.id}` })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1))
  return (
    <Page title={item.name} action={<Link to={`/feed/item/${item.id}/edit`} className="icon-btn" aria-label={t('edit')}>✎</Link>}>
      <Card>
        <div className="hero">
          <span className="hero-num">{fmtNum(f.stock)}</span>
          <span className="muted">{t(`unit_${item.unit}`)} {t('in_stock').toLowerCase()}</span>
        </div>
        <StockBar days={f.daysLeft} />
        {f.daysLeft !== undefined && (
          <p>
            {t('days_left', { n: f.daysLeft })} · {t('runs_out_about', { d: fmtDate(addDays(now, f.daysLeft)) })}
          </p>
        )}
        <div className="kv"><span className="muted">{t('usual_use')}</span><span>{qtyText(t, item.perDay, item.unit)} / {t('day')}</span></div>
        {f.measuredPerDay !== undefined && (
          <div className="kv"><span className="muted">{t('measured_use')}</span><span>{qtyText(t, f.measuredPerDay, item.unit)} / {t('day')}</span></div>
        )}
        {f.lastCount && <div className="kv"><span className="muted">{t('last_counted')}</span><span>{fmtDate(f.lastCount.date)}</span></div>}
        <p className="muted small">{t('feed_estimate_note')}</p>
        <div className="row-actions">
          <Link to={`/feed/in?item=${item.id}`} className="btn btn-primary">🛒 {t('feed_bought')}</Link>
          <Link to={`/feed/count?item=${item.id}`} className="btn btn-secondary">🔢 {t('feed_count')}</Link>
        </div>
      </Card>
      <Card title={t('history')}>
        {history.length ? (
          <div className="list">
            {history.map((h) => (
              <Link key={h.id} to={h.link} className="list-row">
                <span className="grow"><span className="muted small">{fmtDate(h.date)}</span><span className="sub">{h.text}</span></span>
                <b>{h.extra}</b>
              </Link>
            ))}
          </div>
        ) : <Empty />}
      </Card>
    </Page>
  )
}

/* ---------- add / edit a feed ---------- */

export function FeedItemForm() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const { id } = useParams()
  const editing = id ? data.feedItems.find((i) => i.id === id) : undefined
  const hasCattle = data.animals.some((a) => isCattle(a.species))
  const [name, setName] = useState(editing?.name ?? '')
  const [category, setCategory] = useState<FeedCategory | undefined>(editing?.category)
  const [unit, setUnit] = useState<FeedUnit | undefined>(editing?.unit)
  const [perDay, setPerDay] = useState(editing?.perDay?.toString() ?? '')
  const [section, setSection] = useState<Section | undefined>(editing?.section ?? (hasCattle ? undefined : 'small'))
  const [active, setActive] = useState(editing?.active ?? true)
  const missing = [!name.trim() && t('feed_name'), !category && t('category'), !unit && t('unit'), toNum(perDay) === undefined && t('usual_use'), !section && t('business')].filter((x): x is string => !!x)
  const save = async () => {
    const rec = { name: name.trim(), category: category!, unit: unit!, perDay: toNum(perDay)!, section: section!, active }
    if (editing) await update('feedItems', editing.id, rec)
    else await add('feedItems', rec)
    toast(t('saved'))
    nav(-1)
  }
  const suggestions = ['Silage', 'Wanda (concentrate)', 'Bhoosa (wheat straw)', 'Green fodder', 'Khal (oil cake)', 'Choker (bran)']
  return (
    <Page title={editing ? editing.name : t('add_feed_item')}>
      <Field label={<Req>{t('feed_name')}</Req>}>
        <TextIn value={name} onChange={setName} />
        {!editing && (
          <div className="chips wrap">
            {suggestions.map((s) => <button type="button" key={s} className={`chip${s === name ? ' on' : ''}`} onClick={() => setName(s)}>{s}</button>)}
          </div>
        )}
      </Field>
      <Field label={<Req>{t('category')}</Req>}>
        <Choice value={category} onChange={setCategory} cols={2} options={FEED_CATEGORIES.map((c) => ({ value: c, label: t(`cat_${c}`) }))} />
      </Field>
      <Field label={<Req>{t('unit')}</Req>}>
        <Choice value={unit} onChange={setUnit} cols={3} options={FEED_UNITS.map((u) => ({ value: u, label: t(`unit_${u}`) }))} />
      </Field>
      <Field label={<Req>{t('usual_use')}</Req>} hint={t('usual_use_help')}>
        <NumIn decimal value={perDay} onChange={setPerDay} placeholder={unit ? t(`unit_${unit}`) : ''} />
      </Field>
      {hasCattle && (
        <Field label={<Req>{t('business')}</Req>}>
          <Choice value={section} onChange={setSection} cols={3} options={(['dairy', 'small', 'shared'] as const).map((x) => ({ value: x, label: t(`sec_${x}`) }))} />
        </Field>
      )}
      {editing && <Toggle checked={active} onChange={setActive} label={t('feed_in_use')} />}
      <FormActions onSave={() => void save()} missing={missing} editing={editing} table="feedItems" />
    </Page>
  )
}

/* ---------- feed bought ---------- */

export function FeedInForm() {
  const { t } = useI18n()
  const data = useFarm()
  const editing = useEditing('feedIn')
  const saved = useSaved()
  const itemParam = useParam('item')
  const [itemId, setItemId] = useState(editing?.itemId ?? itemParam)
  const [date, setDate] = useState(editing?.date ?? today())
  const [qty, setQty] = useState(editing?.qty?.toString() ?? '')
  const [cost, setCost] = useState(editing?.cost?.toString() ?? '')
  const [note, setNote] = useState(editing?.note ?? '')
  const item = data.feedItems.find((i) => i.id === itemId)
  const save = () =>
    saved(async () => {
      const rec = { itemId: itemId!, date, qty: toNum(qty)!, cost: toNum(cost), note: note || undefined }
      if (editing) await update('feedIn', editing.id, rec)
      else await add('feedIn', rec)
    })
  return (
    <Page title={`🛒 ${t('feed_bought')}`}>
      <FeedPicker value={itemId} onChange={setItemId} />
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      <Field label={<Req>{t('quantity')}{item ? ` (${t(`unit_${item.unit}`)})` : ''}</Req>}><NumIn decimal value={qty} onChange={setQty} /></Field>
      <Field label={t('cost')} hint={t('feed_cost_help')}><NumIn value={cost} onChange={setCost} /></Field>
      <Field label={`${t('notes')} (${t('optional')})`}><TextIn value={note} onChange={setNote} /></Field>
      <FormActions onSave={save} missing={[!item && t('feed'), !toNum(qty) && t('quantity')].filter((x): x is string => !!x)} editing={editing} table="feedIn" />
    </Page>
  )
}

/* ---------- stock counted ---------- */

export function FeedCountForm() {
  const { t } = useI18n()
  const data = useFarm()
  const editing = useEditing('feedCounts')
  const saved = useSaved()
  const itemParam = useParam('item')
  const [itemId, setItemId] = useState(editing?.itemId ?? itemParam)
  const [date, setDate] = useState(editing?.date ?? today())
  const [qty, setQty] = useState(editing?.qty?.toString() ?? '')
  const item = data.feedItems.find((i) => i.id === itemId)
  const est = item ? feedStock(item, data, date) : undefined
  const save = () =>
    saved(async () => {
      const rec = { itemId: itemId!, date, qty: toNum(qty)! }
      if (editing) await update('feedCounts', editing.id, rec)
      else await add('feedCounts', rec)
    })
  return (
    <Page title={`🔢 ${t('feed_count')}`}>
      <p className="muted small">{t('feed_count_help')}</p>
      <FeedPicker value={itemId} onChange={setItemId} />
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      {est && !editing && <div className="info-box">{t('app_estimate')}: <b>{qtyText(t, est.stock, item!.unit)}</b></div>}
      <Field label={<Req>{t('in_stock')}{item ? ` (${t(`unit_${item.unit}`)})` : ''}</Req>}><NumIn decimal value={qty} onChange={setQty} /></Field>
      <FormActions onSave={save} missing={[!item && t('feed'), toNum(qty) === undefined && t('in_stock')].filter((x): x is string => !!x)} editing={editing} table="feedCounts" />
    </Page>
  )
}

function FeedPicker({ value, onChange }: { value?: string; onChange: (id: string) => void }) {
  const { t } = useI18n()
  const data = useFarm()
  const items = data.feedItems.filter((i) => i.active || i.id === value).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <Field label={<Req>{t('feed')}</Req>}>
      {items.length ? (
        <Choice value={value} onChange={onChange} cols={2} options={items.map((i) => ({ value: i.id, label: i.name }))} />
      ) : (
        <Link to="/feed/item/new" className="btn btn-secondary btn-block">＋ {t('add_feed_item')}</Link>
      )}
    </Field>
  )
}
