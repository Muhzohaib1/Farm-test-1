import { useMemo, useState } from 'react'
import { useRole } from '../auth/role'
import { Btn, Card, Page, toast } from '../components/ui'
import { useFarm } from '../data'
import { useI18n, type T } from '../i18n'
import { presetRange } from '../logic/dairy'
import { alertText } from '../logic/alertText'
import { farmSummary, type FarmSummary } from '../logic/summary'
import { fmtDate, today } from '../lib/dates'
import { fmtNum, fmtPKR } from '../lib/format'
import { RangePicker } from './Dairy'

/** The summary as a WhatsApp message. Money lines only for admins. */
export function summaryText(t: T, s: FarmSummary, withMoney: boolean): string {
  const L = (n: number) => `${fmtNum(n)} L`
  const lines = [`🐐 *${t('app_name')} — ${t('farm_summary')}*`, `${fmtDate(s.start)} – ${fmtDate(s.end)}`, '']
  lines.push(`🐑 ${t('dash_total')}: ${s.herd}`)
  if (s.births) lines.push(`🍼 ${t('sum_births', { n: s.births, a: s.bornAlive, d: s.bornDead })}`)
  if (s.deaths) lines.push(`✝️ ${t('sum_deaths', { n: s.deaths })}`)
  if (s.sold) lines.push(`💰 ${t('sum_sold', { n: s.sold, rs: withMoney ? fmtPKR(s.soldFor) : '' })}`.replace(/ \(\)$/, ''))
  if (s.bought) lines.push(`🛒 ${t('sum_bought', { n: s.bought })}`)
  if (s.hasDairy) {
    lines.push('')
    lines.push(`🥛 ${t('milked')}: ${L(s.milk.milked)} (${L(s.milk.perDay)} / ${t('day')})`)
    lines.push(`🚚 ${t('sold')}: ${L(s.milk.sold)}${withMoney ? ` = ${fmtPKR(s.milk.amount)}` : ''}`)
    if (withMoney && s.milk.paid) lines.push(`💵 ${t('payments_in')}: ${fmtPKR(s.milk.paid)}`)
  }
  if (withMoney) {
    lines.push('')
    lines.push(`📈 ${t('income')}: ${fmtPKR(s.money.income)}`)
    lines.push(`📉 ${t('running_costs')}: ${fmtPKR(s.money.running)}`)
    lines.push(`*${s.money.profit >= 0 ? t('profit') : t('loss')}: ${fmtPKR(Math.abs(s.money.profit))}*`)
  }
  if (s.feedLow.length) lines.push('', `🌾 ${t('sum_feed_low')}: ${s.feedLow.join(', ')}`)
  const urgent = s.alerts.filter((a) => a.level === 'red')
  if (s.alerts.length) {
    lines.push('', `🔔 ${t('sum_open', { n: s.alerts.length })}`)
    for (const a of urgent.slice(0, 5)) lines.push(`• ${alertText(t, a)}`)
  }
  return lines.join('\n')
}

export function SummaryPage() {
  const { t } = useI18n()
  const data = useFarm()
  const { isOwner } = useRole()
  const now = today()
  const [range, setRange] = useState(() => presetRange(Number(new Date().getDay()) <= 1 ? 'last_week' : 'this_week', now))
  const s = useMemo(() => farmSummary(data, range.start, range.end, now), [data, range, now])
  const text = summaryText(t, s, isOwner)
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
    <Page title={`📋 ${t('farm_summary')}`}>
      <RangePicker value={range} onChange={setRange} />
      <Card>
        <pre className="summary-text">{text}</pre>
      </Card>
      <div className="row-actions">
        <a className="btn btn-primary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">💬 {t('send_whatsapp')}</a>
        <Btn kind="secondary" block={false} onClick={() => void share()}>📤 {t('share')}</Btn>
      </div>
      <p className="muted small">{t('summary_help')}</p>
    </Page>
  )
}
