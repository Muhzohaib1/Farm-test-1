import { Link } from 'react-router-dom'
import { Page } from '../components/ui'
import { useFarm } from '../data'
import { isCattle } from '../db/types'
import { useI18n, type Key } from '../i18n'

type Item = { to: string; icon: string; k: Key }

const DAIRY: Item[] = [
  { to: '/milk', icon: '🥛', k: 'rec_milk' },
  { to: '/delivery', icon: '🚚', k: 'add_delivery' },
  { to: '/payment', icon: '💵', k: 'rec_payment' },
  { to: '/health/heat', icon: '🔥', k: 'rec_heat' },
  { to: '/breeding/mating', icon: '💉', k: 'rec_ai' },
  { to: '/health/mastitis', icon: '🧪', k: 'rec_mastitis' },
]
const ANIMALS: Item[] = [
  { to: '/breeding/birth', icon: '🐣', k: 'rec_birth' },
  { to: '/breeding/mating', icon: '❤️', k: 'rec_mating' },
  { to: '/weight', icon: '⚖️', k: 'rec_weight' },
  { to: '/animal/new?source=bought', icon: '🛒', k: 'rec_buy' },
  { to: '/animal/new', icon: '🏷️', k: 'rec_animal' },
  { to: '/shearing', icon: '✂️', k: 'rec_shearing' },
  { to: '/death', icon: '✝', k: 'rec_death' },
]
const HEALTH: Item[] = [
  { to: '/health/deworm', icon: '💊', k: 'rec_deworm' },
  { to: '/health/famacha', icon: '👁️', k: 'rec_famacha' },
  { to: '/health/vaccinate', icon: '💉', k: 'rec_vaccine' },
  { to: '/health/treatment', icon: '🩺', k: 'rec_illness' },
  { to: '/health/ticks', icon: '🕷️', k: 'rec_ticks' },
]
const FARM: Item[] = [
  { to: '/expense?feed=1', icon: '🛒', k: 'feed_bought' },
  { to: '/feed/count', icon: '🔢', k: 'feed_count' },
  { to: '/wage', icon: '👷', k: 'pay_worker' },
]
const MONEY: Item[] = [
  { to: '/sale', icon: '💰', k: 'rec_sale' },
  { to: '/expense', icon: '🧾', k: 'rec_expense' },
  { to: '/expense?kind=capital', icon: '🏗️', k: 'kind_capital' },
]

function Group({ title, items }: { title: string; items: Item[] }) {
  const { t } = useI18n()
  return (
    <section className="add-group">
      <h2 className="sub-title">{title}</h2>
      <div className="action-grid">
        {items.map((x) => (
          <Link key={x.to + x.k} to={x.to} className="action-tile">
            <span className="action-icon">{x.icon}</span>
            {t(x.k)}
          </Link>
        ))}
      </div>
    </section>
  )
}

export function AddMenu() {
  const { t } = useI18n()
  const data = useFarm()
  const hasDairy = data.animals.some((a) => isCattle(a.species))
  return (
    <Page title={t('add_title')} back={false}>
      {hasDairy && <Group title={`🐄 ${t('dairy')}`} items={DAIRY} />}
      <Group title={`🐐 ${t('animals_breeding')}`} items={ANIMALS} />
      <Group title={`💉 ${t('health_title')}`} items={HEALTH} />
      <Group title={`🌾 ${t('feed_and_staff')}`} items={FARM} />
      <Group title={`💰 ${t('money')}`} items={MONEY} />
    </Page>
  )
}
