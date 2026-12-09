import { useSearchParams, useNavigate } from 'react-router-dom'
import { useRole } from '../auth/role'
import { Btn, toast } from '../components/ui'
import { useFarm } from '../data'
import { remove } from '../db/db'
import type { Base, TableName } from '../db/types'
import { useI18n } from '../i18n'
import { isPresent, presentOn } from '../logic/data'

export function useParam(name: string): string | undefined {
  const [sp] = useSearchParams()
  return sp.get(name) ?? undefined
}

/** The record being edited, from ?id= in the address. */
export function useEditing<K extends Exclude<TableName, 'photos'>>(table: K) {
  const data = useFarm()
  const id = useParam('id')
  const list = data[table] as unknown as Base[]
  return id ? (list.find((r) => r.id === id) as (typeof data)[K][number] | undefined) : undefined
}

export function usePresent() {
  const data = useFarm()
  return data.animals.filter(isPresent)
}

/** Save + (when editing) Delete buttons. */
export function FormActions({
  onSave, canSave = true, missing = [], editing, table, busy, onDeleted,
}: {
  onSave: () => void
  canSave?: boolean
  /** Names of required fields that are still empty; Save stays off and they are listed. */
  missing?: string[]
  editing?: Base
  table?: TableName
  busy?: boolean
  onDeleted?: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const { canDelete } = useRole()
  const nav = useNavigate()
  return (
    <div className="form-actions">
      {missing.length > 0 && <p className="missing">✱ {t('fill_in', { list: missing.join(', ') })}</p>}
      <Btn onClick={onSave} disabled={!canSave || missing.length > 0 || busy}>
        ✓ {t('save')}
      </Btn>
      {editing && <WhoEntered r={editing} />}
      {editing && table && canDelete(editing) && (
        <Btn
          kind="danger"
          onClick={async () => {
            if (!confirm(t('confirm_delete'))) return
            await remove(table, editing.id)
            await onDeleted?.()
            toast(t('saved'))
            nav(-1)
          }}
        >
          {t('delete')}
        </Btn>
      )}
    </div>
  )
}

const when = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** "Added by … · Last changed by …" under a form that edits an existing record. */
export function WhoEntered({ r }: { r: Base }) {
  const { t } = useI18n()
  if (!r.createdAt) return null
  const changed = r.updatedAt - r.createdAt > 2000
  return (
    <p className="who muted small">
      {r.createdBy ? t('added_by', { n: r.createdBy, t: when(r.createdAt) }) : t('added_on', { t: when(r.createdAt) })}
      {changed && r.updatedBy && <><br />{t('changed_by', { n: r.updatedBy, t: when(r.updatedAt) })}</>}
    </p>
  )
}

/** Save handler wrapper: runs, shows "Saved", goes back. */
export function useSaved() {
  const nav = useNavigate()
  const { t } = useI18n()
  return async (fn: () => Promise<unknown>, message?: string) => {
    await fn()
    toast(message ?? t('saved'))
    nav(-1)
  }
}

/** Animals on the farm on a given date (today → the current herd). */
export function useHerdOn(date: string) {
  const data = useFarm()
  return data.animals.filter((a) => presentOn(a, date))
}
