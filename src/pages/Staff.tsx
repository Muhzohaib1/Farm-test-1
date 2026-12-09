import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useRole } from '../auth/role'
import { Card, Choice, DateField, Empty, Field, NumIn, Page, Req, TextArea, TextIn, Toggle, toast, toNum } from '../components/ui'
import { useFarm } from '../data'
import { add, update } from '../db/db'
import { isCattle, type Section, type WageKind } from '../db/types'
import { useI18n } from '../i18n'
import { wageBalance, wageMonths } from '../logic/staff'
import { fmtDate, today } from '../lib/dates'
import { fmtPKR } from '../lib/format'
import { FormActions, useEditing, useParam, useSaved } from './common'

const monthName = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`

export function Staff() {
  const { t } = useI18n()
  const data = useFarm()
  const now = today()
  const list = [...data.workers].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
  return (
    <Page title={`👷 ${t('staff')}`} action={<Link to="/worker/new" className="icon-btn add" aria-label={t('add_worker')}>＋</Link>}>
      {list.length > 0 && <Link to="/wage" className="btn btn-primary btn-block">💵 {t('pay_worker')}</Link>}
      <p className="muted small">{t('staff_help')}</p>
      {list.length ? (
        <div className="list">
          {list.map((w) => {
            const b = wageBalance(w, data, now)
            return (
              <Link key={w.id} to={`/worker/${w.id}`} className={`list-row${w.active ? '' : ' muted'}`}>
                <span className="grow">
                  <b>{w.name}</b>
                  <span className="sub">{fmtPKR(w.wage)} / {t('month')}{b.paidThisMonth ? ` · ${t('paid_this_month')}: ${fmtPKR(b.paidThisMonth)}` : ''}</span>
                </span>
                <b className={b.owed > 0 ? 'neg' : 'pos'}>{b.owed > 0 ? fmtPKR(b.owed) : b.owed < 0 ? `${t('advance')} ${fmtPKR(-b.owed)}` : '✓'}</b>
              </Link>
            )
          })}
        </div>
      ) : (
        <Empty>{t('no_workers')}</Empty>
      )}
      <Link to="/worker/new" className="btn btn-secondary btn-block">＋ {t('add_worker')}</Link>
    </Page>
  )
}

export function WorkerDetail() {
  const { t } = useI18n()
  const data = useFarm()
  const { id } = useParams()
  const w = data.workers.find((x) => x.id === id)
  if (!w) return <Page title="?"><Empty /></Page>
  const now = today()
  const b = wageBalance(w, data, now)
  const months = wageMonths(w, data, now).reverse()
  const pays = data.wagePayments.filter((p) => p.workerId === w.id).sort((a, b) => (a.date < b.date ? 1 : -1))
  return (
    <Page title={w.name} action={<Link to={`/worker/${w.id}/edit`} className="icon-btn" aria-label={t('edit')}>✎</Link>}>
      <Card>
        <div className="kv"><span className="muted">{t('monthly_wage')}</span><b>{fmtPKR(w.wage)}</b></div>
        <div className="kv"><span className="muted">{t('started')}</span><span>{fmtDate(w.start)}</span></div>
        {w.end && <div className="kv"><span className="muted">{t('left_on')}</span><span>{fmtDate(w.end)}</span></div>}
        {w.phone && <div className="kv"><span className="muted">{t('phone')}</span><a href={`tel:${w.phone}`}>{w.phone}</a></div>}
        <div className="kv">
          <b>{b.owed >= 0 ? t('owed_to_worker') : t('advance_taken')}</b>
          <b className={b.owed > 0 ? 'neg' : 'pos'}>{fmtPKR(Math.abs(b.owed))}</b>
        </div>
        <p className="muted small">{b.owed >= 0 ? t('owed_to_worker_help') : t('advance_taken_help')}</p>
        {b.thisMonthSoFar > 0 && <div className="kv"><span className="muted">{t('this_month_so_far')}</span><span>{fmtPKR(b.thisMonthSoFar)}</span></div>}
        <div className="row-actions">
          <Link to={`/wage?worker=${w.id}&kind=wage`} className="btn btn-primary">💵 {t('pay_wage')}</Link>
          <Link to={`/wage?worker=${w.id}&kind=advance`} className="btn btn-secondary">🤝 {t('give_advance')}</Link>
        </div>
      </Card>
      <Card title={t('month_by_month')}>
        <table className="table">
          <thead><tr><th>{t('month')}</th><th className="num">{t('wage_earned')}</th><th className="num">{t('paid')}</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td>{monthName(m.month)}</td>
                <td className="num">{m.earned ? fmtPKR(m.earned) : m.month === now.slice(0, 7) ? t('not_yet') : '—'}</td>
                <td className="num">{m.paid ? fmtPKR(m.paid) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={t('payments')}>
        {pays.length ? (
          <div className="list">
            {pays.map((p) => (
              <Link key={p.id} to={`/wage?id=${p.id}`} className="list-row">
                <span className="grow"><span className="muted small">{fmtDate(p.date)}</span><span className="sub">{t(p.kind === 'wage' ? 'wage' : 'advance')}{p.note ? ` · ${p.note}` : ''}</span></span>
                <b>{fmtPKR(p.amount)}</b>
              </Link>
            ))}
          </div>
        ) : <Empty />}
      </Card>
    </Page>
  )
}

export function WorkerForm() {
  const { t } = useI18n()
  const data = useFarm()
  const nav = useNavigate()
  const { id } = useParams()
  const editing = id ? data.workers.find((x) => x.id === id) : undefined
  const hasCattle = data.animals.some((a) => isCattle(a.species))
  const [name, setName] = useState(editing?.name ?? '')
  const [phone, setPhone] = useState(editing?.phone ?? '')
  const [wage, setWage] = useState(editing?.wage?.toString() ?? '')
  const [start, setStart] = useState(editing?.start ?? today())
  const [section, setSection] = useState<Section | undefined>(editing?.section ?? (hasCattle ? undefined : 'small'))
  const [active, setActive] = useState(editing?.active ?? true)
  const [end, setEnd] = useState(editing?.end ?? today())
  const [notes, setNotes] = useState(editing?.notes ?? '')
  const missing = [!name.trim() && t('worker_name'), !toNum(wage) && t('monthly_wage'), !section && t('business')].filter((x): x is string => !!x)
  const save = async () => {
    const rec = { name: name.trim(), phone: phone.trim() || undefined, wage: toNum(wage)!, start, section: section!, active, end: active ? undefined : end, notes: notes || undefined }
    if (editing) await update('workers', editing.id, rec)
    else await add('workers', rec)
    toast(t('saved'))
    nav(-1)
  }
  return (
    <Page title={editing ? editing.name : t('add_worker')}>
      <Field label={<Req>{t('worker_name')}</Req>}><TextIn value={name} onChange={setName} /></Field>
      <Field label={`${t('phone')} (${t('optional')})`}><TextIn type="tel" value={phone} onChange={setPhone} placeholder="03xx xxxxxxx" /></Field>
      <Field label={<Req>{t('monthly_wage')}</Req>}><NumIn value={wage} onChange={setWage} /></Field>
      <DateField label={<Req>{t('started')}</Req>} value={start} onChange={setStart} max={today()} />
      {hasCattle && (
        <Field label={<Req>{t('business')}</Req>}>
          <Choice value={section} onChange={setSection} cols={3} options={(['dairy', 'small', 'shared'] as const).map((x) => ({ value: x, label: t(`sec_${x}`) }))} />
        </Field>
      )}
      {editing && <Toggle checked={active} onChange={setActive} label={t('still_working')} />}
      {editing && !active && <DateField label={<Req>{t('left_on')}</Req>} value={end} onChange={setEnd} max={today()} />}
      {editing && toNum(wage) !== editing.wage && <p className="muted small">{t('wage_change_note')}</p>}
      <Field label={t('notes')}><TextArea value={notes} onChange={setNotes} /></Field>
      <FormActions onSave={() => void save()} missing={missing} editing={editing} table="workers" />
    </Page>
  )
}

export function WageForm() {
  const { t } = useI18n()
  const data = useFarm()
  const editing = useEditing('wagePayments')
  const saved = useSaved()
  const { isOwner } = useRole()
  const workerParam = useParam('worker')
  const kindParam = useParam('kind')
  const [workerId, setWorkerId] = useState(editing?.workerId ?? workerParam)
  const [kind, setKind] = useState<WageKind | undefined>(editing?.kind ?? (kindParam === 'wage' || kindParam === 'advance' ? kindParam : undefined))
  const [amount, setAmount] = useState(editing?.amount?.toString() ?? '')
  const [date, setDate] = useState(editing?.date ?? today())
  const [note, setNote] = useState(editing?.note ?? '')
  const w = data.workers.find((x) => x.id === workerId)
  const b = w ? wageBalance(w, data, today()) : undefined
  const owedBefore = b ? b.owed + (editing?.amount ?? 0) : 0
  const save = () =>
    saved(async () => {
      const rec = { workerId: workerId!, kind: kind!, amount: toNum(amount)!, date, note: note || undefined }
      if (editing) await update('wagePayments', editing.id, rec)
      else await add('wagePayments', rec)
    })
  return (
    <Page title={`💵 ${t('pay_worker')}`}>
      <Field label={<Req>{t('worker')}</Req>}>
        <Choice value={workerId} onChange={setWorkerId} cols={2} options={data.workers.filter((x) => x.active || x.id === workerId).map((x) => ({ value: x.id, label: x.name }))} />
      </Field>
      {w && b && isOwner && (
        <div className="info-box">
          {owedBefore >= 0 ? t('owed_to_worker') : t('advance_taken')}: <b>{fmtPKR(Math.abs(owedBefore))}</b>
          {owedBefore > 0 && !amount && <button type="button" className="chip" onClick={() => { setAmount(String(owedBefore)); setKind('wage') }}>{t('pay_all')}</button>}
        </div>
      )}
      <Field label={<Req>{t('payment_type')}</Req>}>
        <Choice value={kind} onChange={setKind} options={[{ value: 'wage', label: `💵 ${t('wage')}` }, { value: 'advance', label: `🤝 ${t('advance')}` }]} />
      </Field>
      <Field label={<Req>{t('amount')}</Req>}><NumIn value={amount} onChange={setAmount} /></Field>
      <DateField label={<Req>{t('date')}</Req>} value={date} onChange={setDate} max={today()} />
      <Field label={`${t('notes')} (${t('optional')})`}><TextIn value={note} onChange={setNote} /></Field>
      <p className="muted small">{t('wage_cost_note')}</p>
      <FormActions onSave={save} missing={[!w && t('worker'), !kind && t('payment_type'), !toNum(amount) && t('amount')].filter((x): x is string => !!x)} editing={editing} table="wagePayments" />
    </Page>
  )
}
