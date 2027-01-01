import type { LoadType } from '../domain/types.ts'

export const num = (n: number, digits = 2) => n.toLocaleString('uk-UA', { maximumFractionDigits: digits })
export const kg = (n: number) => `${num(n)}\u00a0кг`
export function loadLabel(weight: number, loadType: LoadType): string {
  if (loadType === 'bodyweight') return weight ? `+${num(weight)}` : 'власна'
  if (loadType === 'assisted') return weight ? `−${num(weight)}` : 'без підтримки'
  return num(weight)
}
export const setLabel = (s: { weight: number; reps: number }, t: LoadType) => `${loadLabel(s.weight, t)}\u202f×\u202f${s.reps}`

/** 1 підхід, 2 підходи, 5 підходів */
export function plural(n: number, one: string, few: string, many: string): string {
  const t = Math.abs(n) % 100
  const u = t % 10
  return `${num(n)} ${t > 10 && t < 20 ? many : u === 1 ? one : u >= 2 && u <= 4 ? few : many}`
}
export const day = (iso: string, long = false) =>
  new Date(iso.length === 10 ? `${iso}T00:00` : iso).toLocaleDateString('uk-UA', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' })
export const time = (iso: string | number) => new Date(iso).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })

/** Приймає «82,5» і «82.5»; null, якщо це не число */
export function parseNum(s: string): number | null {
  const v = Number(s.trim().replace(',', '.'))
  return s.trim() && Number.isFinite(v) && v >= 0 ? v : null
}
/** «щойно», «5 хв тому», «3 год тому», далі дата */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.floor((now - new Date(iso).getTime()) / 60_000)
  return min < 1 ? 'щойно' : min < 60 ? `${min} хв тому` : min < 1440 ? `${Math.floor(min / 60)} год тому` : day(iso)
}
/** Останній захід: понад добу тому показуємо дату й годину */
export const seen = (iso: string, now = Date.now()) => now - new Date(iso).getTime() < 86_400_000 ? ago(iso, now) : `${day(iso)} о ${time(iso)}`
