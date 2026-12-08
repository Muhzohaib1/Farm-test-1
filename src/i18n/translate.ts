import { en, type Key } from './en'

/** The app is English only. Kept as a type so older saved settings (e.g. 'ur') are simply ignored. */
export type Lang = 'en'
export type T = (key: Key, params?: Record<string, string | number>) => string

export function translate(_lang: Lang | string, key: Key, params?: Record<string, string | number>) {
  let s: string = en[key] ?? key
  if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v))
  return s
}
