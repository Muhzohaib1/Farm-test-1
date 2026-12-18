import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Card, Choice, DateField, Empty, Field, NumIn, Page, Req, Toggle, toast, toNum } from '../components/ui'
import { useFarm } from '../data'
import { add, update } from '../db/db'
import { FEED_CATEGORIES, KG_PER_MAUND, QTY_UNITS, type FeedCategory, type QtyUnit } from '../db/types'
import { useI18n, type T } from '../i18n'
import { DEFAULT_BAG_KG, FEED_LOW_DAYS, allFeedStock, dailyUse, feedName, feedSettings, feedSettingsId, feedStock, herdOn, isFeedCategory, toKg } from '../logic/feed'
import { addDays, fmtDate, today } from '../lib/dates'
import { fmtNum, fmtPKR } from '../lib/format'
import { FormActions, useEditing, useParam, useSaved } from './common'

/** "1,200 kg (30 maund)" */
export function kgText(t: T, kg: number): string {
  const m = kg / KG_PER_MAUND
  return kg >= KG_PER_MAUND ? `${fmtNum(Math.round(kg))} kg (${fmtNum(Math.round(m * 10) / 10)} ${t('unit_maund')})` : `${fmtNum(Math.round(kg * 10) / 10)} kg`
}

function StockBar({ days }: { days?: number }) {
  if (days === undefined) return null
  const pct = Math.min(100, (days / 30) * 100)
  return (
    <span className="stock-bar" aria-hidden>
      <span className={days <= 3 ? 'red' : days <= FEED_LOW_DAYS ? 'amber' : 'ok'} style={{ width: `${Math.max(4, pct)}%` }} />
    </span>
  )
}

/* ---------- all feeds ---------- */

export function FeedStock() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const list = useMemo(() => allFeedStock(data, now), [data, now])
  const others = FEED_CATEGORIES.filter((c) => !list.some((f) => f.category === c))
  return (
    <Page title={`🌾 ${t('feed_stock')}`}>
      <div className="row-actions">
        <Link to="/expense?feed=1" className="btn btn-primary">🛒 {t('feed_bought')}</Link>
        <Link to="/feed/count" className="btn btn-secondary">🔢 {t('feed_count')}</Link>
      </div>
      <p className="muted small">{t('feed_help')}</p>
      {list.length ? (
        <div className="list">
          {list.map((f) => (
            <Link key={f.category} to={`/feed/${f.category}`} className="list-row feed-row">
              <span className="grow">
                <b>{feedName(f.category)}</b>
                <span className="sub">
                  {t('in_stock')}: <b className={f.stock === 0 ? 'neg' : ''}>{kgText(t, f.stock)}</b>
                  {f.stock === 0 && f.started ? ` · ${t('out_of_stock')}` : f.daysLeft !== undefined ? ` · ${t('days_left', { n: f.daysLeft })}` : ` · ${t('no_use_set')}`}
                </span>
                <StockBar days={f.daysLeft} />
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <Empty>{t('no_feed_yet')}</Empty>
      )}
      {others.length > 0 && (
        <Card title={t('other_feeds')}>
          <p className="muted small">{t('other_feeds_help')}</p>
          <div className="chips wrap">
            {others.map((c) => <Link key={c} to={`/feed/${c}/settings`} className="chip">⚙️ {feedName(c)}</Link>)}
          </div>
        </Card>
      )}
    </Page>
  )
}

/* ---------- one feed ---------- */

export function FeedDetail() {
  const { t } = useI18n()
  const data = useFarm()
  const { cat } = useParams()
  const now = today()
  if (!cat || !isFeedCategory(cat)) return <Page title="?"><Empty /></Page>
  const f = feedStock(data, cat, now)
  const s = f.settings
  const h = herdOn(data.animals, now)
  const parts = [
    { n: h.cattle, rate: s?.perCow, label: t('cows_and_buffalo') },
    { n: h.calves, rate: s?.perCalf, label: h.calves === 1 ? t('calf') : t('calves') },
    { n: h.goats, rate: s?.perGoat, label: t('goat_pl') },
    { n: h.sheep, rate: s?.perSheep, label: t('sheep_pl') },
  ].filter((p) => p.n > 0 && p.rate)
  const bagKg = s?.bagKg ?? DEFAULT_BAG_KG
  const history = [
    ...data.expenses.filter((x) => x.category === cat && x.qty).map((x) => ({
      id: x.id, date: x.date, text: `🛒 +${kgText(t, toKg(x.qty!, x.qtyUnit, bagKg))}`, extra: fmtPKR(x.amount), link: `/expense?id=${x.id}`,
    })),
    ...data.feedCounts.filter((x) => x.itemId === feedSettingsId(cat)).map((x) => ({
      id: x.id, date: x.date, text: `🔢 ${t('counted')}: ${kgText(t, x.qty)}`, extra: '', link: `/feed/count?id=${x.id}`,
    })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1))
  const noQty = data.expenses.filter((x) => x.category === cat && !x.qty).length
  return (
    <Page title={feedName(cat)} action={<Link to={`/feed/${cat}/settings`} className="icon-btn" aria-label={t('feed_settings')}>⚙️</Link>}>
      <Card>
        <div className="hero">
          <span className={`hero-num${f.stock === 0 ? ' neg' : ''}`}>{fmtNum(Math.round(f.stock))}</span>
          <span className="muted">kg {t('in_stock').toLowerCase()}</span>
        </div>
        {f.stock >= KG_PER_MAUND && <p className="muted">= {fmtNum(Math.round((f.stock / KG_PER_MAUND) * 10) / 10)} {t('unit_maund')}</p>}
        <StockBar days={f.daysLeft} />
        {f.stock === 0 && f.started && <p className="neg"><b>{f.emptySince ? t('ran_out_on', { d: fmtDate(f.emptySince) }) : t('out_of_stock')}</b></p>}
        {f.daysLeft !== undefined && f.stock > 0 && <p>{t('days_left', { n: f.daysLeft })} · {t('runs_out_about', { d: fmtDate(addDays(now, f.daysLeft)) })}</p>}
      </Card>
      <Card title={t('daily_use')}>
        {parts.length ? (
          <>
            {parts.map((p) => (
              <div key={p.label} className="kv"><span className="muted">{p.n} {p.label} × {fmtNum(p.rate!)} kg</span><span>{fmtNum(Math.round(p.n * p.rate! * 10) / 10)} kg</span></div>
            ))}
            <div className="kv"><b>{t('total_per_day')}</b><b>{kgText(t, f.perDay)}</b></div>
          </>
        ) : (
          <p className="muted">{t('no_use_set_help')}</p>
        )}
        <Link to={`/feed/${cat}/settings`} className="btn btn-secondary btn-block">⚙️ {t('set_daily_use')}</Link>
        <p className="muted small">{t('feed_auto_note')}</p>
      </Card>
      <div className="row-actions">
        <Link to={`/expense?category=${cat}`} className="btn btn-primary">🛒 {t('feed_bought')}</Link>
        <Link to={`/feed/count?cat=${cat}`} className="btn btn-secondary">🔢 {t('feed_count')}</Link>
      </div>
      <Card title={t('history')}>
        {noQty > 0 && <p className="muted small">⚠️ {t('feed_no_qty', { n: noQty })}</p>}
        {history.length ? (
          <div className="list">
            {history.map((x) => (
              <Link key={x.id} to={x.link} className="list-row">
                <span className="grow"><span className="muted small">{fmtDate(x.date)}</span><span className="sub">{x.text}</span></span>
                <b>{x.extra}</b>
              </Link>
            ))}
          </div>
        ) : <Empty />}
      </Card>
    </Page>
  )
}

/* ---------- daily use per animal ---------- */

export function FeedSettingsForm() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const { cat } = useParams()
  const c = cat && isFeedCategory(cat) ? cat : undefined
  const s = c ? feedSettings(data, c) : undefined
  const h = herdOn(data.animals, today())
  const [perCow, setPerCow] = useState(s?.perCow?.toString() ?? '')
  const [perGoat, setPerGoat] = useState(s?.perGoat?.toString() ?? '')
  const [perSheep, setPerSheep] = useState(s?.perSheep?.toString() ?? '')
  const [perCalf, setPerCalf] = useState(s?.perCalf?.toString() ?? '')
  const [bagKg, setBagKg] = useState((s?.bagKg ?? DEFAULT_BAG_KG).toString())
  const [active, setActive] = useState(s?.active ?? true)
  if (!c) return <Page title="?"><Empty /></Page>
  const draft = { perCow: toNum(perCow), perCalf: toNum(perCalf), perGoat: toNum(perGoat), perSheep: toNum(perSheep) }
  const total = dailyUse({ ...(s ?? {}), ...draft } as never, h)
  const save = async () => {
    const rec = { ...draft, bagKg: toNum(bagKg) || DEFAULT_BAG_KG, active }
    if (s) await update('feedItems', s.id, rec)
    else await add('feedItems', { id: feedSettingsId(c), name: feedName(c), unit: 'kg', category: c, perDay: 0, section: 'shared', ...rec })
    toast(t('saved'))
    nav(-1)
  }
  const row = (label: string, n: number, value: string, set: (v: string) => void) => (
    <Field label={`${label} (${t('kg_per_day')})`} hint={n ? t('on_farm_now', { n }) : t('none_on_farm')}>
      <NumIn decimal value={value} onChange={set} placeholder="kg" />
    </Field>
  )
  return (
    <Page title={`⚙️ ${feedName(c)}`}>
      <p className="muted small">{t('feed_rates_help')}</p>
      {row(t('per_cow'), h.cattle, perCow, setPerCow)}
      {row(t('per_calf'), h.calves, perCalf, setPerCalf)}
      {row(t('per_goat'), h.goats, perGoat, setPerGoat)}
      {row(t('per_sheep'), h.sheep, perSheep, setPerSheep)}
      <div className="info-box">🌾 {t('total_per_day')}: <b>{kgText(t, total)}</b></div>
      <Field label={t('bag_weight')} hint={t('bag_weight_help')}><NumIn decimal value={bagKg} onChange={setBagKg} placeholder="kg" /></Field>
      {s && <Toggle checked={active} onChange={setActive} label={t('feed_in_use')} />}
      <FormActions onSave={() => void save()} />
    </Page>
  )
}

/* ---------- stock counted ---------- */

export function FeedCountForm() {
  const { t } = useI18n()
  const data = useFarm()
  const editing = useEditing('feedCounts')
  const saved = useSaved()
  const catParam = useParam('cat')
  const initial = editing ? editing.itemId.replace(/^feed:/, '') : catParam
  const [cat, setCat] = useState<FeedCategory | undefined>(initial && isFeedCategory(initial) ? initial : undefined)
  const [date, setDate] = useState(editing?.date ?? today())
  const [qty, setQty] = useState(editing?.qty?.toString() ?? '')
  const [unit, setUnit] = useState<QtyUnit>('kg')
  const bagKg = cat ? feedSettings(data, cat)?.bagKg ?? DEFAULT_BAG_KG : DEFAULT_BAG_KG
  const est = cat ? feedStock(data, cat, date) : undefined
  const kg = toNum(qty) !== undefined ? toKg(toNum(qty)!, unit, bagKg) : undefined
  const save = () =>
    saved(async () => {
      const rec = { itemId: feedSettingsId(cat!), date, qty: kg! }
      if (editing) await update('feedCounts', editing.id, rec)
      else await add('feedCounts', rec)
    })
  return (
    <Page title={`🔢 ${t('feed_count')}`}>
      <p className="muted small">{t('feed_count_help')}</p>
      <Field label={<Req>{t('feed')}</Req>}>
        <Choice value={cat} onChange={setCat} cols={2} options={FEED_CATEGORIES.map((c) => ({ value: c, label: feedName(c) }))} />
      </Field>
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      {est?.started && !editing && <div className="info-box">{t('app_estimate')}: <b>{kgText(t, est.stock)}</b></div>}
      <Field label={<Req>{t('in_stock')}</Req>}>
        <NumIn decimal value={qty} onChange={setQty} />
        <Choice value={unit} onChange={setUnit} cols={3} options={QTY_UNITS.map((u) => ({ value: u, label: u === 'bag' ? `${t('unit_bag')} (${bagKg} kg)` : t(`unit_${u}`) }))} />
      </Field>
      {kg !== undefined && unit !== 'kg' && <p className="muted">= {kgText(t, kg)}</p>}
      <FormActions onSave={save} missing={[!cat && t('feed'), kg === undefined && t('in_stock')].filter((x): x is string => !!x)} editing={editing} table="feedCounts" />
    </Page>
  )
}
