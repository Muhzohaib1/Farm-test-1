// Runs once a week on Netlify. Saves a full copy of the farm records (everything
// except photos) as a compressed file in Supabase Storage, in a private bucket
// called "backups". Keeps the latest 12 (about three months).
// Find them in Supabase → Storage → backups.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { gzipSync } from 'node:zlib'
import { today } from '../../src/lib/dates'

const BUCKET = 'backups'
const KEEP = 12

async function allRecords(sb: SupabaseClient) {
  const out: unknown[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('records').select('tbl,id,data,updated_at,deleted').neq('tbl', 'photos').order('seq').range(from, from + 999)
    if (error) throw error
    out.push(...data)
    if (data.length < 1000) return out
  }
}

export default async () => {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.log('weekly-backup: SUPABASE_SERVICE_ROLE_KEY not set in Netlify, skipping')
    return
  }
  const sb = createClient(url, key, { auth: { persistSession: false } })

  const { data: buckets, error: be } = await sb.storage.listBuckets()
  if (be) throw be
  if (!buckets.some((b) => b.name === BUCKET)) {
    const { error } = await sb.storage.createBucket(BUCKET, { public: false })
    if (error) throw error
    console.log('weekly-backup: created private bucket')
  }

  const records = await allRecords(sb)
  const file = gzipSync(JSON.stringify({ app: 'mir-farm', made: new Date().toISOString(), records }))
  const name = `mir-farm-${today()}.json.gz`
  const { error: ue } = await sb.storage.from(BUCKET).upload(name, file, { contentType: 'application/gzip', upsert: true })
  if (ue) throw ue
  console.log(`weekly-backup: saved ${records.length} records (${Math.round(file.length / 1024)} KB) as ${name}`)

  const { data: files, error: le } = await sb.storage.from(BUCKET).list('', { limit: 1000, sortBy: { column: 'name', order: 'desc' } })
  if (le) throw le
  const old = files.filter((f) => f.name.startsWith('mir-farm-')).slice(KEEP).map((f) => f.name)
  if (old.length) {
    await sb.storage.from(BUCKET).remove(old)
    console.log(`weekly-backup: removed ${old.length} old backups`)
  }
}

export const config = {
  schedule: '@weekly',
}
