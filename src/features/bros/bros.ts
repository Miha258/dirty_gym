import { useSyncExternalStore } from 'react'
import { BASE } from '../../base.ts'
import { api, ApiError } from '../../sync/api.ts'
import type { Post } from '../dirt/dirt.ts'
import { attempt, syncNow } from '../../sync/service.ts'

export interface Place { lat: number; lon: number }
/** avatar — версія фото для адреси; фото й опис є лише в друзів і в тих, хто надіслав заявку */
export interface Profile { avatar: string | null; bio: string | null }
export interface Bro extends Profile { id: string; name: string; gym_since: string | null; online: boolean; /** Коли востаннє відкривали додаток; null — ще не відомо або не друг */ seen_at: string | null; /** Є, лише якщо людина зараз у залі й сама це дозволила */ place?: Place | null }
export interface Bros { me: Profile & { id: string; name: string | null; code: string; gym_since: string | null; posted_at: string | null }; bros: Bro[]; incoming: Bro[]; outgoing: Bro[] }
/** weight × reps — найкращий підхід; у дописах старих версій їх немає */
export interface Lift { name: string; from: number; to: number; weight?: number | null; reps?: number | null }
export interface MonthPost { month: string; weight_from: number | null; weight_to: number | null; workouts: number | null; tonnage: number | null; sets: number | null; lifts: Lift[]; created_at: string }
export interface Person extends Bro { me: boolean; month: { workouts: number; tonnage: number; last_at: string | null }; lifts: { name: string; e1rm: number }[]; post: MonthPost | null }
export interface Row { id: string; name: string; me: boolean; workouts: number; tonnage: number }
interface FeedBase { key: string; at: string; user_id: string; name: string; avatar: string | null; me: boolean }
export type FeedItem = FeedBase & (
  | { kind: 'photo'; data: Omit<Post, 'author' | 'mine'> }
  | { kind: 'month'; data: Omit<MonthPost, 'created_at'> })
export interface Near { id: string; name: string; status: 'none' | 'sent' | 'incoming' | 'accepted' }

let state: { data: Bros | null; offline: boolean } = { data: null, offline: false }
const subs = new Set<() => void>()
const set = (s: typeof state) => { state = s; subs.forEach((f) => f()) }
export const useBros = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => state)

let turn = 0
export async function loadBros() {
  // Повільна стара відповідь не має перекрити новішу
  const mine = ++turn
  try {
    const data = await api<Bros>('GET', document.visibilityState === 'visible' ? '/bros?here=1' : '/bros')
    if (mine === turn) set({ data, offline: false })
  } catch (e) {
    if (mine !== turn) return
    if (e instanceof ApiError && e.status === 401) void syncNow()
    set({ ...state, offline: true })
  }
}
/** Оновлює, поки додаток на екрані; сповіщення від service worker оновлює одразу */
export function watchBros(open: (url: string) => void) {
  void loadBros()
  const tick = () => void (document.visibilityState === 'visible' && loadBros())
  const message = (e: MessageEvent) => { if (e.data?.type === 'push') void loadBros(); if (e.data?.type === 'open') { open(e.data.url); void loadBros() } }
  const timer = setInterval(tick, 15_000)
  document.addEventListener('visibilitychange', tick)
  navigator.serviceWorker?.addEventListener('message', message)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', tick)
    navigator.serviceWorker?.removeEventListener('message', message)
    turn++
    set({ data: null, offline: false })
  }
}

export const act = (fn: () => Promise<unknown>) => attempt(async () => { await fn(); await loadBros() })
export const avatarUrl = (id: string, version: string) => `/api/bros/people/${id}/avatar?v=${version}`
/** Чого немає, те не змінюється; avatar: null прибирає фото */
export const saveProfile = (p: { name: string; bio?: string; avatar?: string | null }) => act(() => api('PUT', '/bros/me', p))
export const requestBro = (by: { code: string } | { nearby: string }) => act(() => api('POST', '/bros/requests', by))
export const answer = (id: string, yes: boolean) => act(() => api('POST', `/bros/requests/${id}/${yes ? 'accept' : 'decline'}`, {}))
export const removeBro = (id: string) => act(() => api('DELETE', `/bros/${id}`))
// По черзі: «почав» і одразу «скасував» мають дійти саме в такому порядку
let gym: Promise<unknown> = Promise.resolve()
/** minutes = скільки тривало тренування: про це дізнається братва */
export const setGym = (here: boolean, minutes?: number) => { const p = gym.then(() => act(() => api('PUT', '/bros/gym', { here, minutes }))); gym = p; return p }
export const setPlace = (place: Place) => { const p = gym.then(() => act(() => api('PUT', '/bros/gym/place', place))); gym = p; return p }
export const postMonth = (p: Omit<MonthPost, 'month' | 'created_at'>) => act(() => api('PUT', '/bros/month', p))
export const unpostMonth = () => act(() => api('DELETE', '/bros/month/latest'))
export const invite = (code: string) => api<{ id: string; name: string; me: boolean }>('GET', `/bros/invite/${encodeURIComponent(code)}`)

// Код із посилання переживає вхід, навіть через Google
const PENDING = 'pendingBro'
export const pendingBro = () => localStorage.getItem(PENDING)
export const clearPendingBro = () => localStorage.removeItem(PENDING)
/** Код у частині після #: її браузер не надсилає серверу, тож вона не потрапляє в журнали */
export function takeBroFromLink() {
  const code = /^#add=([\da-f]{12})$/i.exec(location.hash)?.[1]
  if (!code) return
  localStorage.setItem(PENDING, code)
  history.replaceState(history.state, '', location.pathname)
}
export const broLink = (code: string) => `${location.origin}${BASE}/bros#add=${code}`
