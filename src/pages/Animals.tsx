import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AnimalBadge, Empty, Page } from '../components/ui'
import { useFarm } from '../data'
import { useI18n } from '../i18n'
import { malesToSeparate } from '../logic/alerts'
import { readyForBreeding, readyToSell } from '../logic/readiness'
import { isPresent } from '../logic/data'
import { today } from '../lib/dates'
import { fmtAge, speciesIcon } from '../lib/format'
import { compareTags } from '../lib/tags'
import { SPECIES, isCattle, type Species } from '../db/types'

type Filter = 'present' | 'gone' | 'separate' | 'breed' | 'sell'

export function Animals() {
  const { t } = useI18n()
  const data = useFarm()
  const [sp, setSp] = useSearchParams()
  const [q, setQ] = useState('')
  const filter = (sp.get('filter') as Filter) || 'present'
  const species = (sp.get('species') as Species | null) ?? undefined
  const now = today()

  const setParam = (k: string, v?: string) => {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    setSp(next, { replace: true })
  }

  const list = useMemo(() => {
    const base =
      filter === 'separate' ? malesToSeparate(data, now)
      : filter === 'breed' ? readyForBreeding(data, now)
      : filter === 'sell' ? readyToSell(data, now)
      : filter === 'gone' ? data.animals.filter((a) => !isPresent(a))
      : data.animals.filter(isPresent)
    const s = q.trim().toUpperCase()
    return base
      .filter((a) => (!species || a.species === species) && (!s || a.tag.toUpperCase().includes(s)))
      .sort((a, b) => compareTags(a.tag, b.tag))
  }, [data, filter, species, q, now])

  return (
    <Page
      title={t('nav_animals')}
      back={false}
      action={<Link to="/animal/new" className="icon-btn add" aria-label={t('add_animal')}>＋</Link>}
    >
      <input className="input search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips scroll">
        {(['present', 'breed', 'sell', 'separate', 'gone'] as Filter[]).map((f) => (
          <button key={f} className={`chip${filter === f ? ' on' : ''}`} onClick={() => setParam('filter', f === 'present' ? undefined : f)}>
            {t(`filter_${f}`)}
          </button>
        ))}
        <button className={`chip${!species ? ' on' : ''}`} onClick={() => setParam('species')}>{t('all')}</button>
        {SPECIES.filter((s) => !isCattle(s) || data.animals.some((a) => a.species === s)).map((s) => (
          <button key={s} className={`chip${species === s ? ' on' : ''}`} onClick={() => setParam('species', s)}>{speciesIcon(s)} {t(`${s}_pl`)}</button>
        ))}
      </div>
      <p className="muted small">{t('n_animals', { n: list.length })}</p>
      <div className="list">
        {list.map((a) => (
          <Link key={a.id} to={`/animal/${a.id}`} className="list-row">
            <AnimalBadge a={a} sub={`${t(`breed_${a.breed}`)} · ${fmtAge(t, a.dob, now)}`} />
            {a.status !== 'on_farm' && <span className={`pill pill-${a.status}`}>{t(`status_${a.status}`)}</span>}
          </Link>
        ))}
        {!list.length && <Empty />}
      </div>
    </Page>
  )
}
